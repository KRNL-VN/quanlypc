using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using QuanLyPC.Agent.Models;
using SIPSorcery.Net;
using Forms = System.Windows.Forms;

namespace QuanLyPC.Agent.Services;

/// <summary>
/// Manages WebRTC P2P Remote Desktop streaming over RTCDataChannel (zero frames ever touch Supabase DB).
/// Always pairs with RemoteBannerWindow on screen; never operates silently.
/// </summary>
public sealed class WebRtcRemoteService : IDisposable
{
    private readonly Func<string, object, Task> _sendSignalAsync;
    private readonly Action<string> _log;
    private readonly HashSet<string> _addedCallerCandidates = new();
    private readonly SemaphoreSlim _signalLock = new(1, 1);

    private RTCPeerConnection? _pc;
    private RTCDataChannel? _screenDc;
    private RTCDataChannel? _controlDc;
    private CancellationTokenSource? _captureCts;

    private string? _sessionId;
    private bool _viewOnly = false;
    private int _monitorIndex = 0;
    private string _quality = "medium";
    private uint _frameCounter = 0;
    private bool _captureStarted = false;

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint KEYEVENTF_KEYUP = 0x0002;

    public string? ActiveSessionId => _sessionId;

    public WebRtcRemoteService(Func<string, object, Task> sendSignalAsync, Action<string> log)
    {
        _sendSignalAsync = sendSignalAsync;
        _log = log;
    }

    public async Task HandleSessionUpdateAsync(ActiveRemoteSession session)
    {
        _viewOnly = session.ViewOnly;
        _monitorIndex = session.MonitorIndex;
        _quality = session.Quality;

        if (_sessionId != session.Id)
        {
            Stop();
            if (string.IsNullOrWhiteSpace(session.OfferSdp)) return;

            _sessionId = session.Id;
            await StartPeerAsync(session);
        }
        else if (_pc != null && session.CallerIceCandidates != null)
        {
            AddCallerCandidates(session.CallerIceCandidates);
        }
    }

    private async Task SendSignalSerializedAsync(string sessionId, object payload)
    {
        await _signalLock.WaitAsync();
        try
        {
            await _sendSignalAsync(sessionId, payload);
        }
        finally
        {
            _signalLock.Release();
        }
    }

    private async Task StartPeerAsync(ActiveRemoteSession session)
    {
        try
        {
            _log($"Khởi tạo phiên WebRTC P2P ({session.Id[..8]})...");
            var config = new RTCConfiguration
            {
                iceServers = new List<RTCIceServer>
                {
                    new() { urls = "stun:stun.l.google.com:19302" },
                    new() { urls = "stun:stun1.l.google.com:19302" }
                }
            };

            var pc = new RTCPeerConnection(config);
            _pc = pc;

            pc.onicecandidate += cand =>
            {
                if (cand == null || _sessionId == null) return;
                _ = SendSignalSerializedAsync(_sessionId, new
                {
                    sessionId = _sessionId,
                    iceCandidate = new
                    {
                        candidate = cand.candidate,
                        sdpMid = cand.sdpMid,
                        sdpMLineIndex = cand.sdpMLineIndex
                    }
                });
            };

            pc.onconnectionstatechange += state =>
            {
                _log($"WebRTC P2P state: {state}");
                if (state == RTCPeerConnectionState.connected && _sessionId != null)
                {
                    _ = SendSignalSerializedAsync(_sessionId, new { sessionId = _sessionId, status = "connected" });
                    TryStartScreenCapture();
                }
                else if (state is RTCPeerConnectionState.failed or RTCPeerConnectionState.closed)
                {
                    Stop();
                }
            };

            pc.ondatachannel += dc =>
            {
                _log($"DataChannel nhận được: {dc.label} (state={dc.readyState})");
                if (dc.label == "quanlypc-screen")
                {
                    _screenDc = dc;
                    // CRITICAL FIX: In SIPSorcery, dc.readyState may ALREADY be open when ondatachannel fires!
                    if (dc.readyState == RTCDataChannelState.open)
                    {
                        TryStartScreenCapture();
                    }
                    else
                    {
                        dc.onopen += () => TryStartScreenCapture();
                    }
                }
                else if (dc.label == "quanlypc-control")
                {
                    _controlDc = dc;
                    dc.onmessage += (_, _, data) => HandleControlMessage(Encoding.UTF8.GetString(data));
                }
            };

            var offerResult = pc.setRemoteDescription(new RTCSessionDescriptionInit
            {
                type = RTCSdpType.offer,
                sdp = session.OfferSdp
            });

            if (offerResult != SetDescriptionResultEnum.OK)
            {
                _log($"Lỗi SDP offer: {offerResult}");
                await SendSignalSerializedAsync(session.Id, new { sessionId = session.Id, status = "failed" });
                Stop();
                return;
            }

            if (session.CallerIceCandidates != null)
            {
                AddCallerCandidates(session.CallerIceCandidates);
            }

            var answer = pc.createAnswer(null);
            await pc.setLocalDescription(answer);

            await SendSignalSerializedAsync(session.Id, new
            {
                sessionId = session.Id,
                status = "signaling",
                answerSdp = answer.sdp
            });

            _log("Đã gửi WebRTC Answer SDP về trình duyệt.");
        }
        catch (Exception ex)
        {
            _log($"Lỗi khởi tạo WebRTC: {ex.Message}");
            if (_sessionId != null)
                await SendSignalSerializedAsync(_sessionId, new { sessionId = _sessionId, status = "failed" });
            Stop();
        }
    }

    private void AddCallerCandidates(List<JsonElement> candidates)
    {
        if (_pc == null) return;
        foreach (var el in candidates)
        {
            var raw = el.GetRawText();
            if (!_addedCallerCandidates.Add(raw)) continue;
            try
            {
                var candStr = el.TryGetProperty("candidate", out var c) ? c.GetString() : null;
                var sdpMid = el.TryGetProperty("sdpMid", out var m) ? m.GetString() : "0";
                ushort sdpMLineIndex = el.TryGetProperty("sdpMLineIndex", out var idx) && idx.TryGetUInt16(out var v) ? v : (ushort)0;
                if (!string.IsNullOrWhiteSpace(candStr))
                {
                    _pc.addIceCandidate(new RTCIceCandidateInit
                    {
                        candidate = candStr,
                        sdpMid = sdpMid,
                        sdpMLineIndex = sdpMLineIndex
                    });
                }
            }
            catch { }
        }
    }

    private void TryStartScreenCapture()
    {
        if (_captureStarted || _screenDc == null) return;
        if (_screenDc.readyState != RTCDataChannelState.open) return;
        _captureStarted = true;
        _log("Kênh hình ảnh P2P đã mở — bắt đầu phát màn hình.");
        StartScreenCaptureLoop();
    }

    private void StartScreenCaptureLoop()
    {
        _captureCts?.Cancel();
        _captureCts = new CancellationTokenSource();
        var ct = _captureCts.Token;

        Task.Run(async () =>
        {
            var jpegEncoder = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
            bool loggedFirstFrame = false;

            while (!ct.IsCancellationRequested && _screenDc?.readyState == RTCDataChannelState.open)
            {
                try
                {
                    var screens = Forms.Screen.AllScreens;
                    var screen = screens[Math.Clamp(_monitorIndex, 0, Math.Max(0, screens.Length - 1))];
                    var bounds = screen.Bounds;

                    (int targetW, long jpegQ, int delayMs) = _quality switch
                    {
                        "low" => (960, 45L, 140),
                        "high" => (1600, 75L, 85),
                        _ => (1280, 60L, 100)
                    };

                    var scale = Math.Min(1.0, (double)targetW / Math.Max(1, bounds.Width));
                    int outW = Math.Max(320, (int)(bounds.Width * scale));
                    int outH = Math.Max(180, (int)(bounds.Height * scale));

                    using var fullBmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
                    using (var g = Graphics.FromImage(fullBmp))
                    {
                        g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                    }

                    using var resized = new Bitmap(outW, outH, PixelFormat.Format24bppRgb);
                    using (var g2 = Graphics.FromImage(resized))
                    {
                        g2.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.Bilinear;
                        g2.DrawImage(fullBmp, 0, 0, outW, outH);
                    }

                    using var ms = new MemoryStream();
                    using var ep = new EncoderParameters(1);
                    ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, jpegQ);
                    resized.Save(ms, jpegEncoder, ep);
                    var jpegBytes = ms.ToArray();

                    SendChunkedFrame(jpegBytes);
                    if (!loggedFirstFrame)
                    {
                        loggedFirstFrame = true;
                        _log($"Đã phát khung hình đầu tiên ({outW}x{outH}, {jpegBytes.Length / 1024} KB).");
                    }
                    await Task.Delay(delayMs, ct);
                }
                catch (OperationCanceledException) { break; }
                catch (Exception ex)
                {
                    _log($"Lỗi chụp/gửi khung hình: {ex.Message}");
                    await Task.Delay(400, ct);
                }
            }
            _captureStarted = false;
        }, ct);
    }

    private void SendChunkedFrame(byte[] jpegBytes)
    {
        if (_screenDc?.readyState != RTCDataChannelState.open) return;
        const int maxChunk = 12_000;
        ushort totalChunks = (ushort)Math.Max(1, (jpegBytes.Length + maxChunk - 1) / maxChunk);
        uint frameId = ++_frameCounter;

        for (ushort i = 0; i < totalChunks; i++)
        {
            int offset = i * maxChunk;
            int len = Math.Min(maxChunk, jpegBytes.Length - offset);
            var packet = new byte[8 + len];
            BitConverter.TryWriteBytes(packet.AsSpan(0, 4), frameId);
            BitConverter.TryWriteBytes(packet.AsSpan(4, 2), i);
            BitConverter.TryWriteBytes(packet.AsSpan(6, 2), totalChunks);
            Buffer.BlockCopy(jpegBytes, offset, packet, 8, len);
            _screenDc.send(packet);
        }
    }

    private void HandleControlMessage(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            var type = root.GetProperty("type").GetString();

            if (type == "ping" && root.TryGetProperty("ts", out var tsEl))
            {
                _controlDc?.send(JsonSerializer.Serialize(new { type = "pong", ts = tsEl.GetInt64() }));
                return;
            }

            if (type == "config")
            {
                if (root.TryGetProperty("viewOnly", out var vo)) _viewOnly = vo.GetBoolean();
                if (root.TryGetProperty("monitorIndex", out var mi)) _monitorIndex = mi.GetInt32();
                if (root.TryGetProperty("quality", out var q) && q.GetString() is string qs) _quality = qs;
                return;
            }

            if (_viewOnly) return;

            var screens = Forms.Screen.AllScreens;
            var screen = screens[Math.Clamp(_monitorIndex, 0, Math.Max(0, screens.Length - 1))];
            var bounds = screen.Bounds;

            if (type == "mouse_move")
            {
                int x = bounds.Left + (int)(root.GetProperty("x").GetDouble() * bounds.Width);
                int y = bounds.Top + (int)(root.GetProperty("y").GetDouble() * bounds.Height);
                SetCursorPos(x, y);
            }
            else if (type == "mouse_down")
            {
                int x = bounds.Left + (int)(root.GetProperty("x").GetDouble() * bounds.Width);
                int y = bounds.Top + (int)(root.GetProperty("y").GetDouble() * bounds.Height);
                var btn = root.TryGetProperty("button", out var b) ? b.GetString() : "left";
                SetCursorPos(x, y);
                uint flag = btn switch
                {
                    "right" => MOUSEEVENTF_RIGHTDOWN,
                    "middle" => MOUSEEVENTF_MIDDLEDOWN,
                    _ => MOUSEEVENTF_LEFTDOWN
                };
                mouse_event(flag, 0, 0, 0, UIntPtr.Zero);
            }
            else if (type == "mouse_up")
            {
                int x = bounds.Left + (int)(root.GetProperty("x").GetDouble() * bounds.Width);
                int y = bounds.Top + (int)(root.GetProperty("y").GetDouble() * bounds.Height);
                var btn = root.TryGetProperty("button", out var b) ? b.GetString() : "left";
                SetCursorPos(x, y);
                uint flag = btn switch
                {
                    "right" => MOUSEEVENTF_RIGHTUP,
                    "middle" => MOUSEEVENTF_MIDDLEUP,
                    _ => MOUSEEVENTF_LEFTUP
                };
                mouse_event(flag, 0, 0, 0, UIntPtr.Zero);
            }
            else if (type == "mouse_wheel")
            {
                var dy = root.GetProperty("deltaY").GetDouble();
                uint wheelDelta = unchecked((uint)(dy > 0 ? -120 : 120));
                mouse_event(MOUSEEVENTF_WHEEL, 0, 0, wheelDelta, UIntPtr.Zero);
            }
            else if (type == "key_down" && root.TryGetProperty("keyCode", out var kd))
            {
                keybd_event((byte)kd.GetInt32(), 0, 0, UIntPtr.Zero);
            }
            else if (type == "key_up" && root.TryGetProperty("keyCode", out var ku))
            {
                keybd_event((byte)ku.GetInt32(), 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            }
        }
        catch { }
    }

    public void Stop()
    {
        _captureStarted = false;
        _captureCts?.Cancel();
        _captureCts?.Dispose();
        _captureCts = null;
        try { _screenDc?.close(); } catch { }
        try { _controlDc?.close(); } catch { }
        try { _pc?.close(); } catch { }
        _screenDc = null;
        _controlDc = null;
        _pc = null;
        _sessionId = null;
        _addedCallerCandidates.Clear();
    }

    public void Dispose()
    {
        Stop();
        _signalLock.Dispose();
    }
}
