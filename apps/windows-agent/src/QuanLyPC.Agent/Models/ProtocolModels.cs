using System.Text.Json.Serialization;

namespace QuanLyPC.Agent.Models;

public sealed class HardwareInventory
{
    public string Hostname { get; set; } = Environment.MachineName;
    public string? OsName { get; set; }
    public string? OsVersion { get; set; }
    public string? OsBuild { get; set; }
    public string? CpuName { get; set; }
    public int CpuCores { get; set; }
    public int CpuThreads { get; set; }
    public string? GpuName { get; set; }
    public int? GpuVramTotalMb { get; set; }
    public int RamTotalMb { get; set; }
    public string? Motherboard { get; set; }
    public string? BiosVersion { get; set; }
    public List<DiskInfo> Disks { get; set; } = new();
    public List<NetworkAdapterInfo> NetworkAdapters { get; set; } = new();
    public string? MacAddress { get; set; }
    public string? LocalIp { get; set; }
    public string? BootTimeIso { get; set; }
    public bool HasBattery { get; set; }
}

public sealed class DiskInfo
{
    public string Name { get; set; } = "";
    public string MountPoint { get; set; } = "";
    public double TotalGb { get; set; }
    public string? MediaType { get; set; }
}

public sealed class NetworkAdapterInfo
{
    public string Name { get; set; } = "";
    public string MacAddress { get; set; } = "";
    public string? Ipv4 { get; set; }
    public bool? WolSupported { get; set; }
}

public sealed class TelemetrySample
{
    public string RecordedAt { get; set; } = DateTime.UtcNow.ToString("O");
    public double? CpuPercent { get; set; }
    public double? CpuTempC { get; set; }
    public double? CpuClockMhz { get; set; }
    public double? GpuPercent { get; set; }
    public double? GpuTempC { get; set; }
    public double? GpuVramUsedMb { get; set; }
    public double? GpuVramTotalMb { get; set; }
    public double? GpuClockMhz { get; set; }
    public double? RamUsedMb { get; set; }
    public double? RamAvailableMb { get; set; }
    public double? RamTotalMb { get; set; }
    public double? RamPercent { get; set; }
    public double? DiskUsedGb { get; set; }
    public double? DiskFreeGb { get; set; }
    public double? DiskReadMbps { get; set; }
    public double? DiskWriteMbps { get; set; }
    public double? NetUploadKbps { get; set; }
    public double? NetDownloadKbps { get; set; }
    public double? NetTotalSentMb { get; set; }
    public double? NetTotalRecvMb { get; set; }
    public double? BatteryPercent { get; set; }
    public bool? BatteryCharging { get; set; }
    public double? BatteryDesignMwh { get; set; }
    public double? BatteryFullChargeMwh { get; set; }
    public double? BatteryWearPercent { get; set; }
}

public sealed class PairRequest
{
    public string Code { get; set; } = "";
    public string AgentVersion { get; set; } = "1.0.0";
    public HardwareInventory Hardware { get; set; } = new();
}

public sealed class PairResponse
{
    public bool Ok { get; set; }
    public string? DeviceId { get; set; }
    public string? DeviceToken { get; set; }
    public string? LinkedAccount { get; set; }
    public string? DeviceName { get; set; }
    public string? Error { get; set; }
}

public sealed class HeartbeatRequest
{
    public string AgentVersion { get; set; } = "1.0.0";
    public long UptimeSeconds { get; set; }
    public string? LocalIp { get; set; }
    public HardwareInventory? Hardware { get; set; }
    public List<TelemetrySample> Metrics { get; set; } = new();
}

public sealed class PendingCommand
{
    public string Id { get; set; } = "";
    public string CommandType { get; set; } = "";
    public Dictionary<string, object?> Payload { get; set; } = new();
    public string IdempotencyKey { get; set; } = "";
    public string ExpiresAt { get; set; } = "";
}

public sealed class ActiveRemoteSession
{
    public string Id { get; set; } = "";
    public bool ViewOnly { get; set; }
    public int MonitorIndex { get; set; }
    public string Quality { get; set; } = "medium";
    public string? OfferSdp { get; set; }
    public List<System.Text.Json.JsonElement>? CallerIceCandidates { get; set; }
    public string Status { get; set; } = "";
}

public sealed class HeartbeatResponse
{
    public bool Ok { get; set; }
    public string ServerTime { get; set; } = "";
    public int PollIntervalSec { get; set; } = 60;
    public bool HighFrequencyMode { get; set; }
    public List<PendingCommand> PendingCommands { get; set; } = new();
    public ActiveRemoteSession? ActiveRemoteSession { get; set; }
}

public sealed class CommandResultPayload
{
    public bool Success { get; set; }
    public int? ExitCode { get; set; }
    public string? Message { get; set; }
    public object? Output { get; set; }
}

public sealed class ProcessEntry
{
    public int Pid { get; set; }
    public string Name { get; set; } = "";
    public double? CpuPercent { get; set; }
    public double RamMb { get; set; }
    public string Status { get; set; } = "Running";
    public double? DiskMbps { get; set; }
    public bool IsProtected { get; set; }
}

public sealed class EventLogEntryDto
{
    public string LogName { get; set; } = "System";
    public string Level { get; set; } = "Information";
    public int EventId { get; set; }
    public string Source { get; set; } = "";
    public string Message { get; set; } = "";
    public string OccurredAt { get; set; } = "";
}
