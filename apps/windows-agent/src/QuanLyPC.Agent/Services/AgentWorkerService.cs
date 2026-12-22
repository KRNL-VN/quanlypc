using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using QuanLyPC.Agent.Models;

namespace QuanLyPC.Agent.Services;

public sealed class AgentWorkerService : IDisposable
{
    public const string AgentVersion = "1.0.1";

    private readonly SecureConfigStore _store;
    private readonly HardwareMonitorService _hardware;
    private readonly CommandExecutorService _executor;
    private readonly WebRtcRemoteService _remote;
    private readonly HttpClient _http;
    private readonly HashSet<string> _executedIdempotencyKeys = new();
    private readonly JsonSerializerOptions _jsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private CancellationTokenSource? _cts;
    private bool _sendFullInventoryNext = true;
    private int _backoffSec = 5;

    public AgentConfig Config { get; private set; }
    public bool IsMonitoringPaused { get; private set; }
    public bool IsConnected { get; private set; }
    public DateTime? LastSyncAt { get; private set; }
    public ActiveRemoteSession? CurrentRemoteSession { get; private set; }

    public event Action<string>? OnLog;
    public event Action? OnStateChanged;
    public event Action<ActiveRemoteSession?>? OnRemoteSessionChanged;

    public AgentWorkerService()
    {
        _store = new SecureConfigStore();
        _hardware = new HardwareMonitorService();
        _executor = new CommandExecutorService();
        _http = new HttpClient { Timeout = TimeSpan.FromSeconds(25) };
        Config = _store.Load();
        _remote = new WebRtcRemoteService(SendRemoteSignalAsync, Log);
    }

    public bool IsPaired =>
        !string.IsNullOrWhiteSpace(Config.DeviceId) &&
        !string.IsNullOrWhiteSpace(_store.GetDecryptedToken(Config));

    public void Start()
    {
        _cts?.Cancel();
        _cts = new CancellationTokenSource();
        _ = RunLoopAsync(_cts.Token);
    }

    public void TogglePause()
    {
        IsMonitoringPaused = !IsMonitoringPaused;
        Log(IsMonitoringPaused ? "Đã tạm dừng giám sát." : "Đã tiếp tục giám sát.");
        OnStateChanged?.Invoke();
    }

    public async Task<(bool Ok, string Message)> PairAsync(string serverUrl, string code)
    {
        var baseUrl = serverUrl.Trim().TrimEnd('/');
        if (!baseUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !baseUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            baseUrl = "https://" + baseUrl;
        }
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out _))
            return (false, "URL máy chủ không hợp lệ.");

        Log($"Đang thu thập thông tin phần cứng và liên kết với {baseUrl}...");
        var inv = _hardware.CollectInventory();

        var req = new PairRequest
        {
            Code = code.Trim(),
            AgentVersion = AgentVersion,
            Hardware = inv
        };

        try
        {
            using var resp = await _http.PostAsJsonAsync($"{baseUrl}/api/agent/pair", req, _jsonOptions);
            var rawBody = await resp.Content.ReadAsStringAsync();
            PairResponse? body = null;
            try { body = JsonSerializer.Deserialize<PairResponse>(rawBody, _jsonOptions); } catch { }

            if (!resp.IsSuccessStatusCode || body == null || !body.Ok || string.IsNullOrWhiteSpace(body.DeviceToken))
            {
                var err = body?.Error ?? $"HTTP {(int)resp.StatusCode}: {rawBody[..Math.Min(160, rawBody.Length)]}";
                Log($"Liên kết thất bại: {err}");
                return (false, err);
            }

            Config.ServerUrl = baseUrl;
            Config.DeviceId = body.DeviceId;
            Config.LinkedAccount = body.LinkedAccount;
            Config.DeviceName = body.DeviceName ?? inv.Hostname;
            _store.SetEncryptedToken(Config, body.DeviceToken);
            _store.Save(Config);

            _sendFullInventoryNext = true;
            IsConnected = true;
            LastSyncAt = DateTime.Now;
            Log($"Liên kết thành công! Device ID: {body.DeviceId} (Token đã mã hóa DPAPI).");
            OnStateChanged?.Invoke();
            return (true, "Liên kết máy tính thành công.");
        }
        catch (Exception ex)
        {
            Log($"Lỗi kết nối khi liên kết: {ex.Message}");
            return (false, $"Lỗi kết nối: {ex.Message}");
        }
    }

    public void Unlink()
    {
        _remote.Stop();
        _store.ClearPairing(Config);
        IsConnected = false;
        CurrentRemoteSession = null;
        Log("Đã ngắt liên kết và xóa token khỏi thiết bị.");
        OnStateChanged?.Invoke();
        OnRemoteSessionChanged?.Invoke(null);
    }

    public async Task<bool> TestConnectionAsync()
    {
        if (!IsPaired)
        {
            Log("Thiết bị chưa được liên kết.");
            return false;
        }
        return await SendHeartbeatOnceAsync(CancellationToken.None) != null;
    }

    public async Task EndRemoteSessionFromPcAsync()
    {
        var session = CurrentRemoteSession;
        _remote.Stop();
        if (session == null || !IsPaired) return;
        try
        {
            await SendRemoteSignalAsync(session.Id, new { sessionId = session.Id, status = "ended_by_pc" });
            Log("Người dùng tại PC đã chủ động ngắt phiên điều khiển từ xa.");
        }
        catch { }
        finally
        {
            CurrentRemoteSession = null;
            OnRemoteSessionChanged?.Invoke(null);
        }
    }

    private async Task SendRemoteSignalAsync(string sessionId, object body)
    {
        var token = _store.GetDecryptedToken(Config);
        if (string.IsNullOrWhiteSpace(Config.DeviceId) || string.IsNullOrWhiteSpace(token)) return;
        try
        {
            var baseUrl = Config.ServerUrl.TrimEnd('/');
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/api/agent/remote/signal");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("X-Device-Id", Config.DeviceId);
            req.Content = JsonContent.Create(body, options: _jsonOptions);
            await _http.SendAsync(req);
        }
        catch { }
    }

    private async Task RunLoopAsync(CancellationToken ct)
    {
        Log($"QuanLyPC Agent v{AgentVersion} đã khởi động.");
        while (!ct.IsCancellationRequested)
        {
            if (!IsPaired || IsMonitoringPaused)
            {
                await Task.Delay(TimeSpan.FromSeconds(4), ct).ConfigureAwait(false);
                continue;
            }

            var resp = await SendHeartbeatOnceAsync(ct);
            int delaySec;
            if (resp != null)
            {
                _backoffSec = 5;
                delaySec = resp.ActiveRemoteSession != null
                    ? 2
                    : Math.Clamp(resp.PollIntervalSec, 3, 60);
            }
            else
            {
                delaySec = _backoffSec;
                _backoffSec = Math.Min(_backoffSec * 2, 60);
                Log($"Mất kết nối, thử lại sau {delaySec} giây...");
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(delaySec), ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { break; }
        }
    }

    private async Task<HeartbeatResponse?> SendHeartbeatOnceAsync(CancellationToken ct)
    {
        var token = _store.GetDecryptedToken(Config);
        if (string.IsNullOrWhiteSpace(Config.DeviceId) || string.IsNullOrWhiteSpace(token))
            return null;

        try
        {
            var sample = _hardware.CollectSample();
            HardwareInventory? inv = null;
            if (_sendFullInventoryNext)
            {
                inv = _hardware.CollectInventory();
                _sendFullInventoryNext = false;
            }

            var payload = new HeartbeatRequest
            {
                AgentVersion = AgentVersion,
                UptimeSeconds = Environment.TickCount64 / 1000,
                LocalIp = inv?.LocalIp ?? _hardware.GetPrimaryLocalIp(),
                Hardware = inv,
                Metrics = new List<TelemetrySample> { sample }
            };

            var baseUrl = Config.ServerUrl.TrimEnd('/');
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/api/agent/heartbeat");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("X-Device-Id", Config.DeviceId);
            req.Content = JsonContent.Create(payload, options: _jsonOptions);

            using var resp = await _http.SendAsync(req, ct);
            if (resp.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                Log("Token thiết bị đã bị thu hồi hoặc không hợp lệ (HTTP 401). Vui lòng liên kết lại.");
                Unlink();
                return null;
            }

            if (!resp.IsSuccessStatusCode)
            {
                var errBody = await resp.Content.ReadAsStringAsync(ct);
                Log($"Máy chủ trả về HTTP {(int)resp.StatusCode}: {errBody[..Math.Min(180, errBody.Length)]}");
                IsConnected = false;
                OnStateChanged?.Invoke();
                return null;
            }

            var data = await resp.Content.ReadFromJsonAsync<HeartbeatResponse>(_jsonOptions, ct);
            if (data == null) return null;

            IsConnected = true;
            LastSyncAt = DateTime.Now;
            OnStateChanged?.Invoke();

            // Remote session handling & always-visible banner
            if (data.ActiveRemoteSession != null)
            {
                if (CurrentRemoteSession?.Id != data.ActiveRemoteSession.Id)
                {
                    CurrentRemoteSession = data.ActiveRemoteSession;
                    OnRemoteSessionChanged?.Invoke(CurrentRemoteSession);
                }
                _ = _remote.HandleSessionUpdateAsync(data.ActiveRemoteSession);
            }
            else if (CurrentRemoteSession != null)
            {
                _remote.Stop();
                CurrentRemoteSession = null;
                OnRemoteSessionChanged?.Invoke(null);
            }

            // Execute pending whitelisted commands
            foreach (var cmd in data.PendingCommands)
            {
                if (_executedIdempotencyKeys.Contains(cmd.IdempotencyKey))
                {
                    Log($"Bỏ qua lệnh trùng lặp ({cmd.CommandType}).");
                    continue;
                }
                _executedIdempotencyKeys.Add(cmd.IdempotencyKey);
                Log($"Nhận lệnh: {cmd.CommandType}");

                var result = _executor.Execute(
                    cmd,
                    onSyncRequested: () => _sendFullInventoryNext = true,
                    onRestartAgentRequested: () =>
                    {
                        var exe = Environment.ProcessPath;
                        if (!string.IsNullOrWhiteSpace(exe))
                            System.Diagnostics.Process.Start(exe, "--minimized");
                        Environment.Exit(0);
                    });

                await ReportCommandResultAsync(cmd.Id, token, result, ct);
                Log($"Hoàn tất lệnh {cmd.CommandType}: {result.Message}");
            }

            return data;
        }
        catch (Exception ex)
        {
            IsConnected = false;
            OnStateChanged?.Invoke();
            Log($"Lỗi đồng bộ: {ex.Message}");
            return null;
        }
    }

    private async Task ReportCommandResultAsync(string commandId, string token, CommandResultPayload result, CancellationToken ct)
    {
        try
        {
            var baseUrl = Config.ServerUrl.TrimEnd('/');
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/api/agent/commands/{commandId}/result");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("X-Device-Id", Config.DeviceId);
            req.Content = JsonContent.Create(result, options: _jsonOptions);
            await _http.SendAsync(req, ct);
        }
        catch { }
    }

    private void Log(string message)
    {
        OnLog?.Invoke($"[{DateTime.Now:HH:mm:ss}] {message}");
    }

    public void Dispose()
    {
        _remote.Dispose();
        _cts?.Cancel();
        _cts?.Dispose();
        _http.Dispose();
        _hardware.Dispose();
    }
}
