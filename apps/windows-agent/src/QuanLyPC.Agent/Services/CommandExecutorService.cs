using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using QuanLyPC.Agent.Models;

namespace QuanLyPC.Agent.Services;

/// <summary>
/// Strictly whitelisted command executor.
/// NEVER executes arbitrary PowerShell, CMD, or user-supplied scripts.
/// </summary>
public sealed class CommandExecutorService
{
    private static readonly HashSet<string> ProtectedProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "system", "idle", "registry", "smss", "csrss", "wininit", "winlogon",
        "services", "lsass", "lsaiso", "svchost", "dwm", "explorer",
        "fontdrvhost", "memory compression", "quanlypc.agent", "quanlypc.service"
    };

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool LockWorkStation();

    [DllImport("powrprof.dll", SetLastError = true)]
    private static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);

    public CommandResultPayload Execute(PendingCommand cmd, Action onSyncRequested, Action onRestartAgentRequested)
    {
        try
        {
            if (DateTime.TryParse(cmd.ExpiresAt, out var exp) && exp.ToUniversalTime() < DateTime.UtcNow)
            {
                return new CommandResultPayload { Success = false, ExitCode = -1, Message = "Lệnh đã hết hạn trước khi thực thi." };
            }

            return cmd.CommandType switch
            {
                "ping" => new CommandResultPayload
                {
                    Success = true,
                    ExitCode = 0,
                    Message = $"Pong từ {Environment.MachineName} lúc {DateTime.Now:HH:mm:ss}."
                },
                "sync_now" => RunSync(onSyncRequested),
                "lock_screen" => RunLockScreen(),
                "shutdown" => RunShutdown(cmd.Payload, restart: false),
                "restart" => RunShutdown(cmd.Payload, restart: true),
                "cancel_shutdown" => RunCancelShutdown(),
                "sleep" => RunSuspend(hibernate: false),
                "hibernate" => RunSuspend(hibernate: true),
                "restart_agent" => RunRestartAgent(onRestartAgentRequested),
                "list_processes" => ListProcesses(),
                "kill_process" => KillProcess(cmd.Payload),
                "fetch_event_logs" => FetchEventLogs(cmd.Payload),
                "wol_relay" => SendWakeOnLan(cmd.Payload),
                _ => new CommandResultPayload
                {
                    Success = false,
                    ExitCode = 403,
                    Message = $"Lệnh '{cmd.CommandType}' không nằm trong danh sách cho phép."
                }
            };
        }
        catch (Exception ex)
        {
            return new CommandResultPayload
            {
                Success = false,
                ExitCode = 1,
                Message = $"Lỗi thực thi lệnh: {ex.Message}"
            };
        }
    }

    private static CommandResultPayload RunSync(Action onSyncRequested)
    {
        onSyncRequested();
        return new CommandResultPayload { Success = true, ExitCode = 0, Message = "Đã kích hoạt đồng bộ dữ liệu ngay." };
    }

    private static CommandResultPayload RunLockScreen()
    {
        var ok = LockWorkStation();
        return new CommandResultPayload
        {
            Success = ok,
            ExitCode = ok ? 0 : Marshal.GetLastWin32Error(),
            Message = ok ? "Đã khóa màn hình Windows." : "Không thể khóa màn hình."
        };
    }

    private static CommandResultPayload RunShutdown(Dictionary<string, object?> payload, bool restart)
    {
        var delay = 15;
        if (payload.TryGetValue("delaySeconds", out var raw) && raw is JsonElement el && el.TryGetInt32(out var d))
        {
            delay = Math.Clamp(d, 5, 300);
        }
        var flag = restart ? "/r" : "/s";
        var shutdownExe = System.IO.Path.Combine(Environment.SystemDirectory, "shutdown.exe");
        var psi = new ProcessStartInfo(shutdownExe, $"{flag} /t {delay} /c \"QuanLyPC: Lenh quan tri tu xa\"")
        {
            CreateNoWindow = true,
            UseShellExecute = false
        };
        using var proc = Process.Start(psi);
        proc?.WaitForExit(5000);
        var code = proc?.ExitCode ?? 1;
        return new CommandResultPayload
        {
            Success = code == 0,
            ExitCode = code,
            Message = code == 0
                ? $"Đã lên lịch {(restart ? "khởi động lại" : "tắt máy")} sau {delay} giây."
                : $"shutdown.exe trả về mã lỗi {code}."
        };
    }

    private static CommandResultPayload RunCancelShutdown()
    {
        var shutdownExe = System.IO.Path.Combine(Environment.SystemDirectory, "shutdown.exe");
        var psi = new ProcessStartInfo(shutdownExe, "/a")
        {
            CreateNoWindow = true,
            UseShellExecute = false
        };
        using var proc = Process.Start(psi);
        proc?.WaitForExit(5000);
        var code = proc?.ExitCode ?? 1;
        return new CommandResultPayload
        {
            Success = code == 0,
            ExitCode = code,
            Message = code == 0 ? "Đã hủy lệnh tắt máy đang chờ." : "Không có lệnh tắt máy nào đang chờ."
        };
    }

    private static CommandResultPayload RunSuspend(bool hibernate)
    {
        // Delay slightly so HTTP command result reaches the server before the PC enters Sleep/Hibernate
        Task.Run(async () =>
        {
            await Task.Delay(1200);
            try
            {
                System.Windows.Forms.Application.SetSuspendState(
                    hibernate ? System.Windows.Forms.PowerState.Hibernate : System.Windows.Forms.PowerState.Suspend,
                    force: false,
                    disableWakeEvent: false);
            }
            catch
            {
                SetSuspendState(hibernate, forceCritical: false, disableWakeEvent: false);
            }
        });
        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = hibernate ? "Đang đưa máy vào chế độ Hibernate..." : "Đang đưa máy vào chế độ Sleep..."
        };
    }

    private static CommandResultPayload RunRestartAgent(Action onRestartAgentRequested)
    {
        Task.Run(async () =>
        {
            await Task.Delay(1500);
            onRestartAgentRequested();
        });
        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = "QuanLyPC Agent sẽ khởi động lại an toàn sau 1.5 giây."
        };
    }

    private static CommandResultPayload ListProcesses()
    {
        var myPid = Environment.ProcessId;
        var list = new List<ProcessEntry>();
        foreach (var p in Process.GetProcesses())
        {
            try
            {
                var name = p.ProcessName;
                var isProtected = p.Id <= 4 || p.Id == myPid || ProtectedProcesses.Contains(name);
                list.Add(new ProcessEntry
                {
                    Pid = p.Id,
                    Name = name,
                    CpuPercent = null,
                    RamMb = Math.Round(p.WorkingSet64 / 1_048_576.0, 1),
                    Status = p.Responding ? "Running" : "Not Responding",
                    DiskMbps = null,
                    IsProtected = isProtected
                });
            }
            catch { }
            finally { p.Dispose(); }
        }

        var ordered = list.OrderByDescending(x => x.RamMb).Take(200).ToList();
        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = $"Đã đọc {ordered.Count} tiến trình đang chạy.",
            Output = new { processes = ordered }
        };
    }

    private static CommandResultPayload KillProcess(Dictionary<string, object?> payload)
    {
        if (!payload.TryGetValue("pid", out var rawPid) || rawPid is not JsonElement el || !el.TryGetInt32(out var pid))
        {
            return new CommandResultPayload { Success = false, ExitCode = 400, Message = "Thiếu PID hợp lệ." };
        }

        if (pid <= 4 || pid == Environment.ProcessId)
        {
            return new CommandResultPayload { Success = false, ExitCode = 403, Message = "Không thể kết thúc tiến trình hệ thống hoặc QuanLyPC Agent." };
        }

        using var proc = Process.GetProcessById(pid);
        if (ProtectedProcesses.Contains(proc.ProcessName))
        {
            return new CommandResultPayload { Success = false, ExitCode = 403, Message = $"Tiến trình '{proc.ProcessName}' được bảo vệ." };
        }

        proc.Kill(entireProcessTree: false);
        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = $"Đã kết thúc tiến trình {proc.ProcessName} (PID {pid})."
        };
    }

    private static CommandResultPayload FetchEventLogs(Dictionary<string, object?> payload)
    {
        var requestedGroup = "System";
        var maxEvents = 50;

        if (payload.TryGetValue("logName", out var ln) && ln is JsonElement lnEl && lnEl.ValueKind == JsonValueKind.String)
            requestedGroup = lnEl.GetString() ?? "System";

        if (payload.TryGetValue("maxEvents", out var me) && me is JsonElement meEl && meEl.TryGetInt32(out var cnt))
            maxEvents = Math.Clamp(cnt, 10, 150);

        var winLogName = requestedGroup switch
        {
            "System" => "System",
            "Application" => "Application",
            "Windows Update" => "System",
            _ => "Application"
        };

        var results = new List<EventLogEntryDto>();
        using var eventLog = new EventLog(winLogName);
        var entries = eventLog.Entries;
        for (int i = entries.Count - 1; i >= 0 && results.Count < maxEvents; i--)
        {
            var e = entries[i];
            if (requestedGroup == "Windows Update" &&
                !e.Source.Contains("WindowsUpdate", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            if (requestedGroup == "QuanLyPC Agent" &&
                !e.Source.Contains("QuanLyPC", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var level = e.EntryType switch
            {
                EventLogEntryType.Error => "Error",
                EventLogEntryType.Warning => "Warning",
                EventLogEntryType.FailureAudit => "Critical",
                _ => "Information"
            };

            // Sanitize potentially long or sensitive text
            var msg = (e.Message ?? "").Trim();
            if (msg.Length > 600) msg = msg[..600] + "...";

            results.Add(new EventLogEntryDto
            {
                LogName = requestedGroup,
                Level = level,
                EventId = (int)(e.InstanceId & 0xFFFF),
                Source = e.Source,
                Message = msg,
                OccurredAt = e.TimeGenerated.ToUniversalTime().ToString("O")
            });
        }

        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = $"Đã tải {results.Count} sự kiện từ nhóm {requestedGroup}.",
            Output = new { logs = results }
        };
    }

    private static CommandResultPayload SendWakeOnLan(Dictionary<string, object?> payload)
    {
        if (!payload.TryGetValue("macAddress", out var rawMac) || rawMac is not JsonElement el || el.ValueKind != JsonValueKind.String)
        {
            return new CommandResultPayload { Success = false, ExitCode = 400, Message = "Thiếu địa chỉ MAC đích." };
        }

        var cleanMac = Regex.Replace(el.GetString() ?? "", "[^0-9A-Fa-f]", "");
        if (cleanMac.Length != 12)
        {
            return new CommandResultPayload { Success = false, ExitCode = 400, Message = "Địa chỉ MAC không hợp lệ." };
        }

        var macBytes = Enumerable.Range(0, 6)
            .Select(i => Convert.ToByte(cleanMac.Substring(i * 2, 2), 16))
            .ToArray();

        // Standard Magic Packet: 6x 0xFF followed by 16x MAC address (102 bytes)
        var packet = new byte[102];
        for (int i = 0; i < 6; i++) packet[i] = 0xFF;
        for (int i = 1; i <= 16; i++)
        {
            Buffer.BlockCopy(macBytes, 0, packet, i * 6, 6);
        }

        using var udp = new UdpClient { EnableBroadcast = true };
        udp.Send(packet, packet.Length, new IPEndPoint(IPAddress.Broadcast, 9));

        return new CommandResultPayload
        {
            Success = true,
            ExitCode = 0,
            Message = $"Đã phát Magic Packet (UDP:9) tới MAC {el.GetString()} trên mạng LAN."
        };
    }
}
