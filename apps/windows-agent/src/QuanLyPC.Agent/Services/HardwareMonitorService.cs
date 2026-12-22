using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using LibreHardwareMonitor.Hardware;
using Microsoft.Win32;
using QuanLyPC.Agent.Models;

namespace QuanLyPC.Agent.Services;

/// <summary>
/// Reads real hardware inventory & live performance metrics via Win32 APIs, Registry, WMI,
/// Performance Counters, nvidia-smi (when present), and LibreHardwareMonitor.
/// Never fabricates values: returns null when a hardware sensor is unavailable.
/// </summary>
public sealed class HardwareMonitorService : IDisposable
{
    private readonly Computer _computer;
    private readonly PerformanceCounter? _diskReadCounter;
    private readonly PerformanceCounter? _diskWriteCounter;
    private long _prevNetSentBytes;
    private long _prevNetRecvBytes;
    private DateTime _prevNetTime = DateTime.UtcNow;

    private ulong _prevIdleTime;
    private ulong _prevKernelTime;
    private ulong _prevUserTime;
    private bool _hasPrevCpuTimes;
    private string? _cachedLocalIp;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetSystemTimes(out long lpIdleTime, out long lpKernelTime, out long lpUserTime);

    public HardwareMonitorService()
    {
        _computer = new Computer
        {
            IsCpuEnabled = true,
            IsGpuEnabled = true,
            IsMemoryEnabled = true,
            IsBatteryEnabled = true,
            IsMotherboardEnabled = true,
            IsStorageEnabled = true,
        };
        try { _computer.Open(); } catch { }

        try
        {
            _diskReadCounter = new PerformanceCounter("PhysicalDisk", "Disk Read Bytes/sec", "_Total");
            _diskWriteCounter = new PerformanceCounter("PhysicalDisk", "Disk Write Bytes/sec", "_Total");
            _ = _diskReadCounter.NextValue();
            _ = _diskWriteCounter.NextValue();
        }
        catch { }

        if (GetSystemTimes(out var idle, out var kernel, out var user))
        {
            _prevIdleTime = (ulong)idle;
            _prevKernelTime = (ulong)kernel;
            _prevUserTime = (ulong)user;
            _hasPrevCpuTimes = true;
        }

        (_prevNetSentBytes, _prevNetRecvBytes) = ReadTotalNetworkBytes();
        _prevNetTime = DateTime.UtcNow;
    }

    public string? GetPrimaryLocalIp()
    {
        if (!string.IsNullOrWhiteSpace(_cachedLocalIp)) return _cachedLocalIp;
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up
                     && n.NetworkInterfaceType != NetworkInterfaceType.Loopback
                     && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel))
        {
            var ip = nic.GetIPProperties().UnicastAddresses
                .FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString();
            if (!string.IsNullOrWhiteSpace(ip))
            {
                _cachedLocalIp = ip;
                return ip;
            }
        }
        return null;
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

        // GPU (prefer discrete GPU and read 64-bit VRAM from Registry to avoid 4GB WMI overflow)
        var registryGpuVramMb = ReadRegistryGpuVramMap();
        QueryWmi("SELECT Name, AdapterRAM FROM Win32_VideoController", obj =>
        {
            var name = obj["Name"]?.ToString()?.Trim();
            if (string.IsNullOrWhiteSpace(name)) return;
            var isDiscrete = name.Contains("NVIDIA", StringComparison.OrdinalIgnoreCase)
                          || name.Contains("Radeon", StringComparison.OrdinalIgnoreCase)
                          || name.Contains("Arc", StringComparison.OrdinalIgnoreCase);

            if (string.IsNullOrWhiteSpace(inv.GpuName) || isDiscrete)
            {
                inv.GpuName = name;
                if (registryGpuVramMb.TryGetValue(name, out var realVramMb) && realVramMb > 0)
                {
                    inv.GpuVramTotalMb = realVramMb;
                }
                else if (ulong.TryParse(obj["AdapterRAM"]?.ToString(), out var ramBytes) && ramBytes > 0)
                {
                    inv.GpuVramTotalMb = (int)(ramBytes / (1024 * 1024));
                }
            }
        });

        // If nvidia-smi is available, get exact GPU total VRAM
        var nv = TryReadNvidiaSmi();
        if (nv?.VramTotalMb is > 0)
        {
            inv.GpuVramTotalMb = (int)Math.Round(nv.Value.VramTotalMb.Value);
        }

        // RAM total via Win32 GlobalMemoryStatusEx (instant & 100% accurate)
        var mem = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        if (GlobalMemoryStatusEx(ref mem))
        {
            inv.RamTotalMb = (int)Math.Round(mem.ullTotalPhys / 1_048_576.0);
        }

        // Mainboard & BIOS
        QueryWmi("SELECT Manufacturer, Product FROM Win32_BaseBoard", obj =>
        {
            inv.Motherboard = $"{obj["Manufacturer"]} {obj["Product"]}".Trim();
        });
        QueryWmi("SELECT SMBIOSBIOSVersion, Manufacturer FROM Win32_BIOS", obj =>
        {
            var ver = obj["SMBIOSBIOSVersion"]?.ToString()?.Trim();
            var mfg = obj["Manufacturer"]?.ToString()?.Trim();
            inv.BiosVersion = string.IsNullOrWhiteSpace(mfg) ? ver : $"{mfg} {ver}".Trim();
        });

        // Physical Disk media types (SSD / HDD / NVMe)
        var mediaTypes = new List<string>();
        QueryWmiNamespace(@"root\Microsoft\Windows\Storage", "SELECT FriendlyName, MediaType, BusType FROM MSFT_PhysicalDisk", obj =>
        {
            var fn = obj["FriendlyName"]?.ToString()?.Trim();
            var mt = obj["MediaType"]?.ToString() switch
            {
                "3" => "HDD",
                "4" => "SSD",
                "5" => "SCM",
                _ => null
            };
            var bt = obj["BusType"]?.ToString() == "17" ? "NVMe" : null;
            var label = string.Join(" ", new[] { bt, mt, fn }.Where(s => !string.IsNullOrWhiteSpace(s)));
            if (!string.IsNullOrWhiteSpace(label)) mediaTypes.Add(label);
        });

        // Logical Disks
        int diskIdx = 0;
        foreach (var drive in DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady))
        {
            inv.Disks.Add(new DiskInfo
            {
                Name = string.IsNullOrWhiteSpace(drive.VolumeLabel) ? drive.Name : $"{drive.VolumeLabel} ({drive.Name})",
                MountPoint = drive.Name,
                TotalGb = Math.Round(drive.TotalSize / 1_073_741_824.0, 1),
                MediaType = diskIdx < mediaTypes.Count ? mediaTypes[diskIdx] : (mediaTypes.FirstOrDefault() ?? "Fixed"),
            });
            diskIdx++;
        }

        // Network Adapters
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up
                     && n.NetworkInterfaceType != NetworkInterfaceType.Loopback
                     && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel))
        {
            var macBytes = nic.GetPhysicalAddress().GetAddressBytes();
            if (macBytes.Length != 6) continue;
            var mac = string.Join(":", macBytes.Select(b => b.ToString("X2")));
            var ip = nic.GetIPProperties().UnicastAddresses
                .FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString();

            inv.NetworkAdapters.Add(new NetworkAdapterInfo
            {
                Name = nic.Name,
                MacAddress = mac,
                Ipv4 = ip,
                WolSupported = null,
            });
            inv.MacAddress ??= mac;
            if (!string.IsNullOrWhiteSpace(ip))
            {
                inv.LocalIp ??= ip;
                _cachedLocalIp = inv.LocalIp;
            }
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

        // 1. CPU % via Win32 GetSystemTimes (works on 100% of Windows machines)
        if (GetSystemTimes(out var idle, out var kernel, out var user))
        {
            var uIdle = (ulong)idle;
            var uKernel = (ulong)kernel;
            var uUser = (ulong)user;
            if (_hasPrevCpuTimes)
            {
                var idleDiff = uIdle - _prevIdleTime;
                var totalDiff = (uKernel - _prevKernelTime) + (uUser - _prevUserTime);
                if (totalDiff > 0)
                {
                    var usage = (1.0 - (double)idleDiff / totalDiff) * 100.0;
                    sample.CpuPercent = Math.Round(Math.Clamp(usage, 0, 100), 1);
                }
            }
            _prevIdleTime = uIdle;
            _prevKernelTime = uKernel;
            _prevUserTime = uUser;
            _hasPrevCpuTimes = true;
        }

        // 2. Sensors via LibreHardwareMonitor (including recursive SubHardware)
        try
        {
            foreach (var hw in _computer.Hardware)
            {
                UpdateHardwareRecursive(hw, sample);
            }
        }
        catch { }

        // 3. NVIDIA GPU live telemetry via nvidia-smi (works WITHOUT Admin!)
        var nv = TryReadNvidiaSmi();
        if (nv.HasValue)
        {
            sample.GpuPercent ??= nv.Value.GpuPercent;
            sample.GpuTempC ??= nv.Value.GpuTempC;
            sample.GpuVramUsedMb ??= nv.Value.VramUsedMb;
            sample.GpuVramTotalMb ??= nv.Value.VramTotalMb;
            sample.GpuClockMhz ??= nv.Value.ClockMhz;
        }

        // 4. CPU Clock fallback via WMI Win32_Processor
        if (sample.CpuClockMhz == null)
        {
            QueryWmi("SELECT CurrentClockSpeed FROM Win32_Processor", obj =>
            {
                if (sample.CpuClockMhz == null && double.TryParse(obj["CurrentClockSpeed"]?.ToString(), out var mhz) && mhz > 0)
                    sample.CpuClockMhz = Math.Round(mhz, 0);
            });
        }

        // 5. CPU Temp fallback via ACPI ThermalZone WMI
        if (sample.CpuTempC == null)
        {
            QueryWmiNamespace(@"root\WMI", "SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature", obj =>
            {
                if (sample.CpuTempC == null && double.TryParse(obj["CurrentTemperature"]?.ToString(), out var deciK) && deciK > 2732)
                {
                    var c = (deciK / 10.0) - 273.15;
                    if (c is > 10 and < 120) sample.CpuTempC = Math.Round(c, 1);
                }
            });
        }

        // 6. RAM via Win32 GlobalMemoryStatusEx
        var mem = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        if (GlobalMemoryStatusEx(ref mem) && mem.ullTotalPhys > 0)
        {
            var totalMb = mem.ullTotalPhys / 1_048_576.0;
            var availMb = mem.ullAvailPhys / 1_048_576.0;
            var usedMb = Math.Max(0, totalMb - availMb);
            sample.RamTotalMb = Math.Round(totalMb, 0);
            sample.RamAvailableMb = Math.Round(availMb, 0);
            sample.RamUsedMb = Math.Round(usedMb, 0);
            sample.RamPercent = Math.Round((usedMb / totalMb) * 100.0, 1);
        }

        // 7. Disk capacity & I/O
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

        // 8. Network throughput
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

        // 9. Battery status & wear via WMI
        QueryWmi("SELECT EstimatedChargeRemaining, BatteryStatus FROM Win32_Battery", obj =>
        {
            if (sample.BatteryPercent == null && double.TryParse(obj["EstimatedChargeRemaining"]?.ToString(), out var pct))
                sample.BatteryPercent = pct;
            if (int.TryParse(obj["BatteryStatus"]?.ToString(), out var st))
                sample.BatteryCharging = st is 2 or 6 or 7 or 8 or 9;
        });

        if (sample.BatteryPercent != null)
        {
            double? design = null, full = null;
            QueryWmiNamespace(@"root\WMI", "SELECT DesignedCapacity FROM BatteryStaticData", obj =>
            {
                if (double.TryParse(obj["DesignedCapacity"]?.ToString(), out var v) && v > 0) design = v;
            });
            QueryWmiNamespace(@"root\WMI", "SELECT FullChargedCapacity FROM BatteryFullChargedCapacity", obj =>
            {
                if (double.TryParse(obj["FullChargedCapacity"]?.ToString(), out var v) && v > 0) full = v;
            });
            if (design is > 0 && full is > 0)
            {
                sample.BatteryDesignMwh = design;
                sample.BatteryFullChargeMwh = full;
                sample.BatteryWearPercent ??= Math.Round(Math.Clamp((1.0 - (full.Value / design.Value)) * 100.0, 0, 100), 1);
            }
        }

        return sample;
    }

    private static void UpdateHardwareRecursive(IHardware hw, TelemetrySample sample)
    {
        hw.Update();
        foreach (var s in hw.Sensors)
        {
            if (!s.Value.HasValue || float.IsNaN(s.Value.Value)) continue;

            if (hw.HardwareType == HardwareType.Cpu)
            {
                if (s.SensorType == SensorType.Temperature && s.Value.Value > 10 && sample.CpuTempC == null)
                    sample.CpuTempC = Math.Round(s.Value.Value, 1);
                if (s.SensorType == SensorType.Clock && s.Value.Value > 200 && sample.CpuClockMhz == null)
                    sample.CpuClockMhz = Math.Round(s.Value.Value, 0);
            }
            else if (hw.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel)
            {
                if (s.SensorType == SensorType.Load && s.Name.Contains("Core", StringComparison.OrdinalIgnoreCase))
                    sample.GpuPercent = Math.Round(s.Value.Value, 1);
                if (s.SensorType == SensorType.Temperature && s.Value.Value > 10 && sample.GpuTempC == null)
                    sample.GpuTempC = Math.Round(s.Value.Value, 1);
                if (s.SensorType == SensorType.SmallData && s.Name.Contains("Memory Used", StringComparison.OrdinalIgnoreCase))
                    sample.GpuVramUsedMb = Math.Round(s.Value.Value, 0);
                if (s.SensorType == SensorType.Clock && s.Name.Contains("Core", StringComparison.OrdinalIgnoreCase))
                    sample.GpuClockMhz = Math.Round(s.Value.Value, 0);
            }
            else if (hw.HardwareType == HardwareType.Battery)
            {
                if (s.SensorType == SensorType.Level && s.Name.Contains("Charge", StringComparison.OrdinalIgnoreCase))
                    sample.BatteryPercent = Math.Round(s.Value.Value, 0);
                if (s.SensorType == SensorType.Level && s.Name.Contains("Degradation", StringComparison.OrdinalIgnoreCase))
                    sample.BatteryWearPercent = Math.Round(s.Value.Value, 1);
            }
        }

        foreach (var sub in hw.SubHardware)
        {
            UpdateHardwareRecursive(sub, sample);
        }
    }

    private static Dictionary<string, int> ReadRegistryGpuVramMap()
    {
        var map = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var baseKey = Registry.LocalMachine.OpenSubKey(@"SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
            if (baseKey == null) return map;
            foreach (var subName in baseKey.GetSubKeyNames())
            {
                using var sub = baseKey.OpenSubKey(subName);
                var desc = sub?.GetValue("DriverDesc")?.ToString()?.Trim();
                var qwMem = sub?.GetValue("HardwareInformation.qwMemorySize");
                if (string.IsNullOrWhiteSpace(desc) || qwMem == null) continue;
                long bytes = qwMem switch
                {
                    long l => l,
                    byte[] b when b.Length >= 8 => BitConverter.ToInt64(b, 0),
                    int i => i,
                    _ => 0
                };
                if (bytes > 0)
                {
                    map[desc] = (int)(bytes / 1_048_576L);
                }
            }
        }
        catch { }
        return map;
    }

    private static (double? GpuPercent, double? GpuTempC, double? VramUsedMb, double? VramTotalMb, double? ClockMhz)? TryReadNvidiaSmi()
    {
        try
        {
            var psi = new ProcessStartInfo("nvidia-smi", "--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total,clocks.gr --format=csv,noheader,nounits")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using var p = Process.Start(psi);
            if (p == null) return null;
            var output = p.StandardOutput.ReadToEnd().Trim();
            p.WaitForExit(1500);
            if (p.ExitCode != 0 || string.IsNullOrWhiteSpace(output)) return null;

            var firstLine = output.Split('\n')[0];
            var parts = firstLine.Split(',').Select(x => x.Trim()).ToArray();
            if (parts.Length < 5) return null;

            static double? ParseD(string s) => double.TryParse(s, System.Globalization.CultureInfo.InvariantCulture, out var v) ? v : null;
            return (ParseD(parts[0]), ParseD(parts[1]), ParseD(parts[2]), ParseD(parts[3]), ParseD(parts[4]));
        }
        catch
        {
            return null;
        }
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
            foreach (var obj in searcher.Get()) handler(obj);
        }
        catch { }
    }

    private static void QueryWmiNamespace(string ns, string query, Action<ManagementBaseObject> handler)
    {
        try
        {
            using var searcher = new ManagementObjectSearcher(ns, query);
            foreach (var obj in searcher.Get()) handler(obj);
        }
        catch { }
    }

    public void Dispose()
    {
        _diskReadCounter?.Dispose();
        _diskWriteCounter?.Dispose();
        try { _computer.Close(); } catch { }
    }
}
