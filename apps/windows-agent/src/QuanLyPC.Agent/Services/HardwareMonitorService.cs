using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using LibreHardwareMonitor.Hardware;
using QuanLyPC.Agent.Models;

namespace QuanLyPC.Agent.Services;

/// <summary>
/// Reads real hardware inventory & live performance metrics via WMI, Performance Counters, and LibreHardwareMonitor.
/// Never fabricates values: returns null when a hardware sensor is unavailable.
/// </summary>
public sealed class HardwareMonitorService : IDisposable
{
    private readonly Computer _computer;
    private readonly PerformanceCounter? _cpuCounter;
    private readonly PerformanceCounter? _diskReadCounter;
    private readonly PerformanceCounter? _diskWriteCounter;
    private long _prevNetSentBytes;
    private long _prevNetRecvBytes;
    private DateTime _prevNetTime = DateTime.UtcNow;
    private double _ramTotalMb;

    public HardwareMonitorService()
    {
        _computer = new Computer
        {
            IsCpuEnabled = true,
            IsGpuEnabled = true,
            IsMemoryEnabled = true,
            IsBatteryEnabled = true,
            IsMotherboardEnabled = true,
        };
        try { _computer.Open(); } catch { /* fallback gracefully if sensor driver unavailable */ }

        try
        {
            _cpuCounter = new PerformanceCounter("Processor", "% Processor Time", "_Total");
            _ = _cpuCounter.NextValue();
        }
        catch { }

        try
        {
            _diskReadCounter = new PerformanceCounter("PhysicalDisk", "Disk Read Bytes/sec", "_Total");
            _diskWriteCounter = new PerformanceCounter("PhysicalDisk", "Disk Write Bytes/sec", "_Total");
            _ = _diskReadCounter.NextValue();
            _ = _diskWriteCounter.NextValue();
        }
        catch { }

        (_prevNetSentBytes, _prevNetRecvBytes) = ReadTotalNetworkBytes();
        _prevNetTime = DateTime.UtcNow;
    }

    public HardwareInventory CollectInventory()
    {
        var inv = new HardwareInventory
        {
            Hostname = Environment.MachineName,
            CpuThreads = Environment.ProcessorCount,
            BootTimeIso = DateTime.UtcNow.AddMilliseconds(-Environment.TickCount64).ToString("O"),
        };

        // OS
        QueryWmi("SELECT Caption, Version, BuildNumber FROM Win32_OperatingSystem", obj =>
        {
            inv.OsName = obj["Caption"]?.ToString()?.Trim();
            inv.OsVersion = obj["Version"]?.ToString()?.Trim();
            inv.OsBuild = obj["BuildNumber"]?.ToString()?.Trim();
        });

        // CPU
        QueryWmi("SELECT Name, NumberOfCores, NumberOfLogicalProcessors FROM Win32_Processor", obj =>
        {
            inv.CpuName ??= obj["Name"]?.ToString()?.Trim();
            if (int.TryParse(obj["NumberOfCores"]?.ToString(), out var cores)) inv.CpuCores = cores;
            if (int.TryParse(obj["NumberOfLogicalProcessors"]?.ToString(), out var threads)) inv.CpuThreads = threads;
        });

        // GPU
        QueryWmi("SELECT Name, AdapterRAM FROM Win32_VideoController", obj =>
        {
            var name = obj["Name"]?.ToString()?.Trim();
            if (!string.IsNullOrWhiteSpace(name) && string.IsNullOrWhiteSpace(inv.GpuName))
            {
                inv.GpuName = name;
                if (ulong.TryParse(obj["AdapterRAM"]?.ToString(), out var ramBytes) && ramBytes > 0)
                {
                    inv.GpuVramTotalMb = (int)(ramBytes / (1024 * 1024));
                }
            }
        });

        // RAM total
        QueryWmi("SELECT TotalPhysicalMemory FROM Win32_ComputerSystem", obj =>
        {
            if (ulong.TryParse(obj["TotalPhysicalMemory"]?.ToString(), out var bytes))
            {
                inv.RamTotalMb = (int)(bytes / (1024 * 1024));
                _ramTotalMb = inv.RamTotalMb;
            }
        });

        // Mainboard & BIOS
        QueryWmi("SELECT Manufacturer, Product FROM Win32_BaseBoard", obj =>
        {
            inv.Motherboard = $"{obj["Manufacturer"]} {obj["Product"]}".Trim();
        });
        QueryWmi("SELECT SMBIOSBIOSVersion FROM Win32_BIOS", obj =>
        {
            inv.BiosVersion = obj["SMBIOSBIOSVersion"]?.ToString()?.Trim();
        });

        // Disks
        foreach (var drive in DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady))
        {
            inv.Disks.Add(new DiskInfo
            {
                Name = drive.VolumeLabel,
                MountPoint = drive.Name,
                TotalGb = Math.Round(drive.TotalSize / 1_073_741_824.0, 1),
            });
        }

        // Network Adapters
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up
                     && n.NetworkInterfaceType != NetworkInterfaceType.Loopback
                     && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel))
        {
            var mac = string.Join(":", nic.GetPhysicalAddress().GetAddressBytes().Select(b => b.ToString("X2")));
            var ip = nic.GetIPProperties().UnicastAddresses
                .FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString();
            if (string.IsNullOrWhiteSpace(mac)) continue;

            inv.NetworkAdapters.Add(new NetworkAdapterInfo
            {
                Name = nic.Name,
                MacAddress = mac,
                Ipv4 = ip,
                WolSupported = null,
            });
            inv.MacAddress ??= mac;
            inv.LocalIp ??= ip;
        }

        // Battery presence
        QueryWmi("SELECT EstimatedChargeRemaining FROM Win32_Battery", _ => inv.HasBattery = true);

        return inv;
    }

    public TelemetrySample CollectSample()
    {
        var sample = new TelemetrySample
        {
            RecordedAt = DateTime.UtcNow.ToString("O"),
        };

        // CPU %
        try
        {
            if (_cpuCounter != null)
            {
                sample.CpuPercent = Math.Round(Math.Clamp(_cpuCounter.NextValue(), 0, 100), 1);
            }
        }
        catch { }

        // Sensors via LibreHardwareMonitor (CPU temp/clock, GPU load/temp/VRAM/clock, Battery)
        try
        {
            foreach (var hw in _computer.Hardware)
            {
                hw.Update();
                if (hw.HardwareType == HardwareType.Cpu)
                {
                    foreach (var s in hw.Sensors)
                    {
                        if (s.SensorType == SensorType.Temperature && s.Value.HasValue && sample.CpuTempC == null)
                            sample.CpuTempC = Math.Round(s.Value.Value, 1);
                        if (s.SensorType == SensorType.Clock && s.Value.HasValue && s.Value.Value > 100 && sample.CpuClockMhz == null)
                            sample.CpuClockMhz = Math.Round(s.Value.Value, 0);
                    }
                }
                else if (hw.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel)
                {
                    foreach (var s in hw.Sensors)
                    {
                        if (s.SensorType == SensorType.Load && s.Name.Contains("Core", StringComparison.OrdinalIgnoreCase) && s.Value.HasValue)
                            sample.GpuPercent = Math.Round(s.Value.Value, 1);
                        if (s.SensorType == SensorType.Temperature && s.Value.HasValue && sample.GpuTempC == null)
                            sample.GpuTempC = Math.Round(s.Value.Value, 1);
                        if (s.SensorType == SensorType.SmallData && s.Name.Contains("Memory Used", StringComparison.OrdinalIgnoreCase) && s.Value.HasValue)
                            sample.GpuVramUsedMb = Math.Round(s.Value.Value, 0);
                        if (s.SensorType == SensorType.Clock && s.Name.Contains("Core", StringComparison.OrdinalIgnoreCase) && s.Value.HasValue)
                            sample.GpuClockMhz = Math.Round(s.Value.Value, 0);
                    }
                }
                else if (hw.HardwareType == HardwareType.Battery)
                {
                    foreach (var s in hw.Sensors)
                    {
                        if (s.SensorType == SensorType.Level && s.Name.Contains("Charge", StringComparison.OrdinalIgnoreCase) && s.Value.HasValue)
                            sample.BatteryPercent = Math.Round(s.Value.Value, 0);
                        if (s.SensorType == SensorType.Level && s.Name.Contains("Degradation", StringComparison.OrdinalIgnoreCase) && s.Value.HasValue)
                            sample.BatteryWearPercent = Math.Round(s.Value.Value, 1);
                    }
                }
            }
        }
        catch { }

        // RAM via WMI
        QueryWmi("SELECT TotalVisibleMemorySize, FreePhysicalMemory FROM Win32_OperatingSystem", obj =>
        {
            if (double.TryParse(obj["TotalVisibleMemorySize"]?.ToString(), out var totalKb) &&
                double.TryParse(obj["FreePhysicalMemory"]?.ToString(), out var freeKb))
            {
                var totalMb = totalKb / 1024.0;
                var freeMb = freeKb / 1024.0;
                var usedMb = Math.Max(0, totalMb - freeMb);
                sample.RamTotalMb = Math.Round(totalMb, 0);
                sample.RamAvailableMb = Math.Round(freeMb, 0);
                sample.RamUsedMb = Math.Round(usedMb, 0);
                sample.RamPercent = totalMb > 0 ? Math.Round((usedMb / totalMb) * 100.0, 1) : null;
            }
        });

        // Disk capacity & I/O
        try
        {
            double usedGb = 0, freeGb = 0;
            foreach (var d in DriveInfo.GetDrives().Where(x => x.DriveType == DriveType.Fixed && x.IsReady))
            {
                freeGb += d.TotalFreeSpace / 1_073_741_824.0;
                usedGb += (d.TotalSize - d.TotalFreeSpace) / 1_073_741_824.0;
            }
            sample.DiskUsedGb = Math.Round(usedGb, 1);
            sample.DiskFreeGb = Math.Round(freeGb, 1);

            if (_diskReadCounter != null && _diskWriteCounter != null)
            {
                sample.DiskReadMbps = Math.Round(_diskReadCounter.NextValue() / 1_048_576.0, 2);
                sample.DiskWriteMbps = Math.Round(_diskWriteCounter.NextValue() / 1_048_576.0, 2);
            }
        }
        catch { }

        // Network throughput
        var now = DateTime.UtcNow;
        var (sentBytes, recvBytes) = ReadTotalNetworkBytes();
        var elapsedSec = Math.Max(0.5, (now - _prevNetTime).TotalSeconds);
        sample.NetUploadKbps = Math.Round(Math.Max(0, sentBytes - _prevNetSentBytes) / 1024.0 / elapsedSec, 1);
        sample.NetDownloadKbps = Math.Round(Math.Max(0, recvBytes - _prevNetRecvBytes) / 1024.0 / elapsedSec, 1);
        sample.NetTotalSentMb = Math.Round(sentBytes / 1_048_576.0, 1);
        sample.NetTotalRecvMb = Math.Round(recvBytes / 1_048_576.0, 1);
        _prevNetSentBytes = sentBytes;
        _prevNetRecvBytes = recvBytes;
        _prevNetTime = now;

        // Battery fallback via WMI if needed
        QueryWmi("SELECT EstimatedChargeRemaining, BatteryStatus FROM Win32_Battery", obj =>
        {
            if (sample.BatteryPercent == null && double.TryParse(obj["EstimatedChargeRemaining"]?.ToString(), out var pct))
                sample.BatteryPercent = pct;
            if (int.TryParse(obj["BatteryStatus"]?.ToString(), out var st))
                sample.BatteryCharging = st is 2 or 6 or 7 or 8 or 9;
        });

        return sample;
    }

    private static (long Sent, long Recv) ReadTotalNetworkBytes()
    {
        long sent = 0, recv = 0;
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up
                         && n.NetworkInterfaceType != NetworkInterfaceType.Loopback))
            {
                var stats = nic.GetIPStatistics();
                sent += stats.BytesSent;
                recv += stats.BytesReceived;
            }
        }
        catch { }
        return (sent, recv);
    }

    private static void QueryWmi(string query, Action<ManagementBaseObject> handler)
    {
        try
        {
            using var searcher = new ManagementObjectSearcher(query);
            foreach (var obj in searcher.Get())
            {
                handler(obj);
            }
        }
        catch { }
    }

    public void Dispose()
    {
        _cpuCounter?.Dispose();
        _diskReadCounter?.Dispose();
        _diskWriteCounter?.Dispose();
        try { _computer.Close(); } catch { }
    }
}
