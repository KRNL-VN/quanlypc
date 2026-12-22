using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using QuanLyPC.Agent.Models;

namespace QuanLyPC.Agent.Services;

public sealed class AgentWorkerService : IDisposable
{
    public const string AgentVersion = "1.0.0";

    private readonly SecureConfigStore _store;
    private readonly HardwareMonitorService _hardware;
    private readonly CommandExecutorService _executor;
    private readonly HttpClient _http;
    private readonly HashSet<string> _executedIdempotencyKeys = new();
    private readonly JsonSerializerOptions _jsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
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
            var body = await resp.Content.ReadFromJsonAsync<PairResponse>(_jsonOptions);
            if (!resp.IsSuccessStatusCode || body == null || !body.Ok || string.IsNullOrWhiteSpace(body.DeviceToken))
            {
                var err = body?.Error ?? $"Máy chủ trả về lỗi {(int)resp.StatusCode}.";
                Log($"Liên kết thất bại: {err}");
                return (false, err);
            }

            Config.ServerUrl = baseUrl;
            Config.DeviceId = body.DeviceId;
            Config.LinkedAccount = body.LinkedAccount;
            Config.DeviceName = body.DeviceName ?? inv.Hostname;
            _store.SetEncryptedToken(Config, body.DeviceToken);
            _store.Save(Config);

            _sendFullInventoryNext = false;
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
        if (session == null || !IsPaired) return;
        try
        {
            var token = _store.GetDecryptedToken(Config);
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{Config.ServerUrl}/api/agent/remote/signal");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("X-Device-Id", Config.DeviceId);
            req.Content = JsonContent.Create(new { sessionId = session.Id, status = "ended_by_pc" }, options: _jsonOptions);
            await _http.SendAsync(req);
            Log("Người dùng tại PC đã chủ động ngắt phiên điều khiển từ xa.");
        }
        catch { }
        finally
        {
            CurrentRemoteSession = null;
            OnRemoteSessionChanged?.Invoke(null);
        }
    }

    private async Task RunLoopAsync(CancellationToken ct)
    {
        Log("QuanLyPC Agent đã khởi động.");
        while (!ct.IsCancellationRequested)
        {
            if (!IsPaired || IsMonitoringPaused)
            {
                await Task.Delay(TimeSpan.FromSeconds(5), ct).ConfigureAwait(false);
                continue;
            }

            var resp = await SendHeartbeatOnceAsync(ct);
            int delaySec;
            if (resp != null)
            {
                _backoffSec = 5;
                delaySec = Math.Clamp(resp.PollIntervalSec, 5, 120);
            }
            else
            {
                delaySec = _backoffSec;
                _backoffSec = Math.Min(_backoffSec * 2, 120); // Exponential backoff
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
                LocalIp = inv?.LocalIp,
                Hardware = inv,
                Metrics = new List<TelemetrySample> { sample }
            };

            using var req = new HttpRequestMessage(HttpMethod.Post, $"{Config.ServerUrl}/api/agent/heartbeat");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.Add("X-Device-Id", Config.DeviceId);
            req.Content = JsonContent.Create(payload, options: _jsonOptions);

            using var resp = await _http.SendAsync(req, ct);
            if (resp.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                Log("Token thiết bị đã bị thu hồi từ máy chủ. Vui lòng liên kết lại.");
                Unlink();
                return null;
            }

            if (!resp.IsSuccessStatusCode)
            {
                IsConnected = false;
                OnStateChanged?.Invoke();
                return null;
            }

            var data = await resp.Content.ReadFromJsonAsync<HeartbeatResponse>(_jsonOptions, ct);
            if (data == null) return null;

            IsConnected = true;
            LastSyncAt = DateTime.Now;
            OnStateChanged?.Invoke();

            // Remote session banner visibility
            if (data.ActiveRemoteSession?.Id != CurrentRemoteSession?.Id)
            {
                CurrentRemoteSession = data.ActiveRemoteSession;
                OnRemoteSessionChanged?.Invoke(CurrentRemoteSession);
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
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{Config.ServerUrl}/api/agent/commands/{commandId}/result");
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
        _cts?.Cancel();
        _cts?.Dispose();
        _http.Dispose();
        _hardware.Dispose();
    }
}
