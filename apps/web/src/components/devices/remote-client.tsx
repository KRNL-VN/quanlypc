"use client";

import * as React from "react";
import {
  Eye,
  Info,
  MonitorPlay,
  MousePointerClick,
  ShieldCheck,
  Square,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";

export function RemoteClient({
  deviceId,
  canOperate,
}: {
  deviceId: string;
  canOperate: boolean;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const pcRef = React.useRef<RTCPeerConnection | null>(null);
  const controlDcRef = React.useRef<RTCDataChannel | null>(null);
  const screenDcRef = React.useRef<RTCDataChannel | null>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const addedCalleeCandidatesRef = React.useRef<Set<string>>(new Set());
  const frameChunksRef = React.useRef<Map<number, { total: number; parts: Uint8Array[] }>>(new Map());

  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<
    "idle" | "signaling" | "connected" | "ended" | "error"
  >("idle");
  const [viewOnly, setViewOnly] = React.useState(true);
  const [monitorIndex, setMonitorIndex] = React.useState(0);
  const [quality, setQuality] = React.useState<"low" | "medium" | "high">(
    "medium"
  );
  const [latencyMs, setLatencyMs] = React.useState<number | null>(null);
  const [fps, setFps] = React.useState<number | null>(null);
  const [statusNote, setStatusNote] = React.useState<string | null>(null);
  const frameCountRef = React.useRef(0);

  const cleanupPeer = React.useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
    timeoutRef.current = null;
    pingIntervalRef.current = null;
    screenDcRef.current?.close();
    screenDcRef.current = null;
    controlDcRef.current?.close();
    controlDcRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    addedCalleeCandidatesRef.current.clear();
    frameChunksRef.current.clear();
  }, []);

  React.useEffect(() => {
    const fpsTimer = setInterval(() => {
      if (frameCountRef.current > 0) {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
      }
    }, 1000);
    return () => {
      clearInterval(fpsTimer);
      cleanupPeer();
    };
  }, [cleanupPeer]);

  function renderJpegBytes(bytes: Uint8Array) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = new Blob([bytes as unknown as BlobPart], { type: "image/jpeg" });
    createImageBitmap(blob)
      .then((bmp) => {
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
        }
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(bmp, 0, 0);
        bmp.close();
        frameCountRef.current += 1;
      })
      .catch(() => {});
  }

  function handleScreenPacket(data: ArrayBuffer | string) {
    if (typeof data === "string") return;
    const view = new DataView(data);
    if (view.byteLength < 8) return;
    // Header: [uint32 frameId][uint16 chunkIdx][uint16 totalChunks][payload...]
    const frameId = view.getUint32(0, true);
    const chunkIdx = view.getUint16(4, true);
    const totalChunks = view.getUint16(6, true);
    const payload = new Uint8Array(data, 8);

    if (totalChunks === 1) {
      renderJpegBytes(payload);
      return;
    }

    let entry = frameChunksRef.current.get(frameId);
    if (!entry) {
      if (frameChunksRef.current.size > 4) frameChunksRef.current.clear();
      entry = { total: totalChunks, parts: new Array(totalChunks) };
      frameChunksRef.current.set(frameId, entry);
    }
    entry.parts[chunkIdx] = payload;

    let complete = true;
    let totalLen = 0;
    for (let i = 0; i < entry.total; i++) {
      if (!entry.parts[i]) {
        complete = false;
        break;
      }
      totalLen += entry.parts[i].byteLength;
    }

    if (complete) {
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      for (let i = 0; i < entry.total; i++) {
        merged.set(entry.parts[i], offset);
        offset += entry.parts[i].byteLength;
      }
      frameChunksRef.current.delete(frameId);
      renderJpegBytes(merged);
    }
  }

  async function startSession() {
    if (!canOperate) return;
    cleanupPeer();
    setStatus("signaling");
    setLatencyMs(null);
    setFps(null);
    setStatusNote(
      "Đang khởi tạo WebRTC P2P offer và chờ Windows Agent phản hồi (tối đa 25 giây)..."
    );

    try {
      const iceServers = process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS
        ? JSON.parse(process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS)
        : [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
          ];

      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      const screenDc = pc.createDataChannel("quanlypc-screen", {
        ordered: false,
        maxRetransmits: 0,
      });
      screenDc.binaryType = "arraybuffer";
      screenDc.onmessage = (ev) => handleScreenPacket(ev.data);
      screenDc.onopen = () => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        setStatus("connected");
        setStatusNote("Đã kết nối WebRTC P2P trực tiếp.");
      };
      screenDcRef.current = screenDc;

      const controlDc = pc.createDataChannel("quanlypc-control", {
        ordered: true,
      });
      controlDc.onopen = () => {
        pingIntervalRef.current = setInterval(() => {
          if (controlDc.readyState === "open") {
            controlDc.send(JSON.stringify({ type: "ping", ts: Date.now() }));
          }
        }, 3000);
      };
      controlDc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === "pong" && typeof msg.ts === "number") {
            setLatencyMs(Math.max(1, Date.now() - msg.ts));
          }
        } catch {}
      };
      controlDcRef.current = controlDc;

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          setStatus("connected");
          setStatusNote("Đã kết nối WebRTC P2P.");
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          setStatus("error");
          setStatusNote(
            "Không thể thiết lập kết nối P2P trực tiếp. Mạng có thể bị Symmetric NAT / tường lửa chặn UDP (cần máy chủ TURN riêng)."
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Brief wait for initial ICE gathering so offer SDP includes host/srflx candidates
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === "complete") return resolve();
        const done = () => {
          pc.removeEventListener("icegatheringstatechange", onState);
          resolve();
        };
        const onState = () => {
          if (pc.iceGatheringState === "complete") done();
        };
        pc.addEventListener("icegatheringstatechange", onState);
        setTimeout(done, 1500);
      });

      const res = await fetch(`/api/devices/${deviceId}/remote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          viewOnly,
          monitorIndex,
          quality,
          offerSdp: pc.localDescription?.sdp || offer.sdp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus("error");
        setStatusNote(data.error || "Không thể khởi tạo phiên.");
        cleanupPeer();
        return;
      }

      const sid = data.sessionId as string;
      setSessionId(sid);

      // Connection timeout guard (25s) so UI never spins forever
      timeoutRef.current = setTimeout(() => {
        if (pcRef.current && pcRef.current.connectionState !== "connected") {
          setStatus("error");
          setStatusNote(
            "Hết thời gian chờ kết nối (25s). Kiểm tra Windows Agent đã cập nhật v1.0.1+, đang trực tuyến và không bị tường lửa chặn UDP."
          );
        }
      }, 25_000);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          fetch(`/api/devices/${deviceId}/remote`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "signal",
              sessionId: sid,
              iceCandidate: e.candidate.toJSON(),
            }),
          }).catch(() => {});
        }
      };

      const supabase = createClient();
      const channel = supabase
        .channel(`remote-${sid}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "remote_sessions",
            filter: `id=eq.${sid}`,
          },
          async (payload) => {
            const row = payload.new as {
              status: string;
              answer_sdp?: string;
              callee_ice_candidates?: RTCIceCandidateInit[];
              latency_ms?: number;
            };
            if (row.latency_ms !== undefined) setLatencyMs(row.latency_ms);
            if (row.status === "ended_by_pc") {
              setStatus("ended");
              setStatusNote(
                "Người dùng tại máy tính Windows đã ngắt phiên điều khiển."
              );
              cleanupPeer();
              return;
            }
            if (row.status === "failed") {
              setStatus("error");
              setStatusNote("Windows Agent báo lỗi khởi tạo phiên WebRTC.");
              cleanupPeer();
              return;
            }
            if (row.answer_sdp && !pc.currentRemoteDescription) {
              setStatusNote("Đã nhận phản hồi từ PC, đang thiết lập kết nối P2P...");
              await pc.setRemoteDescription({
                type: "answer",
                sdp: row.answer_sdp,
              });
            }
            if (Array.isArray(row.callee_ice_candidates)) {
              for (const cand of row.callee_ice_candidates) {
                const key = JSON.stringify(cand);
                if (addedCalleeCandidatesRef.current.has(key)) continue;
                addedCalleeCandidatesRef.current.add(key);
                try {
                  await pc.addIceCandidate(cand);
                } catch {}
              }
            }
          }
        )
        .subscribe();

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "closed") {
          supabase.removeChannel(channel);
        }
      };
    } catch {
      setStatus("error");
      setStatusNote("Lỗi khởi tạo WebRTC trên trình duyệt.");
      cleanupPeer();
    }
  }

  async function endSession() {
    if (sessionId) {
      await fetch(`/api/devices/${deviceId}/remote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end", sessionId }),
      }).catch(() => {});
    }
    cleanupPeer();
    setSessionId(null);
    setStatus("ended");
    setStatusNote("Đã kết thúc phiên điều khiển.");
  }

  function sendInput(event: Record<string, unknown>) {
    if (viewOnly || controlDcRef.current?.readyState !== "open") return;
    controlDcRef.current.send(JSON.stringify(event));
  }

  function updateConfigOnAgent(next: {
    monitorIndex?: number;
    quality?: "low" | "medium" | "high";
  }) {
    if (controlDcRef.current?.readyState === "open") {
      controlDcRef.current.send(JSON.stringify({ type: "config", ...next }));
    }
  }

  function getNormCoords(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MonitorPlay className="h-4 w-4 text-blue-600" />
            Điều khiển màn hình từ xa (WebRTC P2P)
          </CardTitle>
          <div className="flex items-center gap-2">
            {fps !== null && status === "connected" && (
              <Badge tone="neutral" className="tabular-nums">
                {fps} FPS
              </Badge>
            )}
            {latencyMs !== null && (
              <Badge tone="info" className="tabular-nums">
                Độ trễ: {latencyMs} ms
              </Badge>
            )}
            <Badge
              tone={
                status === "connected"
                  ? "success"
                  : status === "signaling"
                  ? "warning"
                  : status === "error"
                  ? "danger"
                  : "neutral"
              }
            >
              {status === "idle"
                ? "Sẵn sàng"
                : status === "signaling"
                ? "Đang kết nối..."
                : status === "connected"
                ? "Đang kết nối P2P"
                : status === "ended"
                ? "Đã ngắt"
                : "Lỗi kết nối"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {status === "idle" || status === "ended" || status === "error" ? (
              <Button onClick={startSession} disabled={!canOperate}>
                <MonitorPlay className="h-4 w-4" />
                Bắt đầu phiên WebRTC
              </Button>
            ) : (
              <Button variant="danger" onClick={endSession}>
                <Square className="h-4 w-4" />
                Ngắt phiên
              </Button>
            )}

            <Button
              size="sm"
              variant={viewOnly ? "secondary" : "outline"}
              onClick={() => setViewOnly((v) => !v)}
            >
              {viewOnly ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Chế độ Chỉ xem (Bật)
                </>
              ) : (
                <>
                  <MousePointerClick className="h-3.5 w-3.5" />
                  Cho phép Chuột & Phím
                </>
              )}
            </Button>

            <select
              value={monitorIndex}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setMonitorIndex(idx);
                updateConfigOnAgent({ monitorIndex: idx });
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value={0}>Màn hình chính (#1)</option>
              <option value={1}>Màn hình phụ (#2)</option>
              <option value={2}>Màn hình phụ (#3)</option>
            </select>

            <select
              value={quality}
              onChange={(e) => {
                const q = e.target.value as "low" | "medium" | "high";
                setQuality(q);
                updateConfigOnAgent({ quality: q });
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="low">Chất lượng: Tiết kiệm</option>
              <option value="medium">Chất lượng: Cân bằng</option>
              <option value="high">Chất lượng: Cao</option>
            </select>
          </div>

          {statusNote && (
            <div className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {statusNote}
            </div>
          )}

          {/* Interactive P2P Canvas Viewport */}
          <div
            tabIndex={0}
            onKeyDown={(e) => {
              if (viewOnly || status !== "connected") return;
              e.preventDefault();
              sendInput({ type: "key_down", keyCode: e.keyCode });
            }}
            onKeyUp={(e) => {
              if (viewOnly || status !== "connected") return;
              e.preventDefault();
              sendInput({ type: "key_up", keyCode: e.keyCode });
            }}
            className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-400 outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-800"
          >
            <canvas
              ref={canvasRef}
              onClick={(e) => {
                const { x, y } = getNormCoords(e);
                sendInput({ type: "mouse_click", x, y, button: "left" });
              }}
              onDoubleClick={(e) => {
                const { x, y } = getNormCoords(e);
                sendInput({ type: "mouse_dblclick", x, y, button: "left" });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                const { x, y } = getNormCoords(e);
                sendInput({ type: "mouse_click", x, y, button: "right" });
              }}
              onWheel={(e) => {
                sendInput({ type: "mouse_wheel", deltaY: e.deltaY });
              }}
              className="h-full w-full object-contain"
            />
            {status !== "connected" && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                <MonitorPlay className="mb-2 h-10 w-10 opacity-40" />
                <p className="text-sm font-medium text-slate-300">
                  Khung hiển thị màn hình WebRTC P2P
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Hình ảnh truyền trực tiếp giữa Windows Agent và trình duyệt
                  qua WebRTC P2P, KHÔNG truyền qua Supabase Database.
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex gap-2 rounded-md border border-emerald-200 bg-emerald-50/50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <strong>Cam kết minh bạch & bảo mật:</strong> Windows Agent luôn
                hiển thị thanh trạng thái đang bị điều khiển kèm nút ngắt phiên
                tại chỗ. Không hỗ trợ chế độ ẩn, không ghi lại phím bấm.
              </div>
            </div>

            <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50/50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              <Info className="h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Lưu ý NAT / TURN:</strong> Mặc định dùng STUN miễn phí
                cho kết nối P2P. Nếu PC nằm sau Symmetric NAT / tường lửa chặn
                UDP, cần cấu hình thêm máy chủ TURN riêng.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
