"use client";

import * as React from "react";
import {
  Eye,
  Info,
  Maximize2,
  Minimize2,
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
  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const pcRef = React.useRef<RTCPeerConnection | null>(null);
  const controlDcRef = React.useRef<RTCDataChannel | null>(null);
  const screenDcRef = React.useRef<RTCDataChannel | null>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const addedCalleeCandidatesRef = React.useRef<Set<string>>(new Set());
  const frameChunksRef = React.useRef<
    Map<number, { total: number; parts: Uint8Array[] }>
  >(new Map());
  const lastMoveSentRef = React.useRef<number>(0);
  const lastRenderedFrameIdRef = React.useRef<number>(0);
  const decodingRef = React.useRef<boolean>(false);
  const pendingBytesRef = React.useRef<Uint8Array | null>(null);

  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<
    "idle" | "signaling" | "connected" | "ended" | "error"
  >("idle");
  const [viewOnly, setViewOnly] = React.useState(false);
  const [monitorIndex, setMonitorIndex] = React.useState(0);
  const [quality, setQuality] = React.useState<"low" | "medium" | "high">(
    "medium"
  );
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [latencyMs, setLatencyMs] = React.useState<number | null>(null);
  const [fps, setFps] = React.useState<number | null>(null);
  const [hasFrames, setHasFrames] = React.useState(false);
  const [statusNote, setStatusNote] = React.useState<string | null>(null);
  const frameCountRef = React.useRef(0);

  const viewOnlyRef = React.useRef(viewOnly);
  const monitorIndexRef = React.useRef(monitorIndex);
  const qualityRef = React.useRef(quality);

  React.useEffect(() => {
    viewOnlyRef.current = viewOnly;
  }, [viewOnly]);
  React.useEffect(() => {
    monitorIndexRef.current = monitorIndex;
  }, [monitorIndex]);
  React.useEffect(() => {
    qualityRef.current = quality;
  }, [quality]);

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
    lastRenderedFrameIdRef.current = 0;
    pendingBytesRef.current = null;
    decodingRef.current = false;
    setHasFrames(false);
  }, []);

  React.useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    const fpsTimer = setInterval(() => {
      setFps(frameCountRef.current);
      frameCountRef.current = 0;
    }, 1000);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      clearInterval(fpsTimer);
      cleanupPeer();
    };
  }, [cleanupPeer]);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      viewportRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function pumpFrameDecode() {
    if (decodingRef.current || !pendingBytesRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bytes = pendingBytesRef.current;
    pendingBytesRef.current = null;
    decodingRef.current = true;

    const blob = new Blob([bytes as unknown as BlobPart], {
      type: "image/jpeg",
    });
    createImageBitmap(blob)
      .then((bmp) => {
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
        }
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx?.drawImage(bmp, 0, 0);
        bmp.close();
        frameCountRef.current += 1;
        setHasFrames(true);
      })
      .catch(() => {})
      .finally(() => {
        decodingRef.current = false;
        if (pendingBytesRef.current) {
          pumpFrameDecode();
        }
      });
  }

  function renderJpegBytes(frameId: number, bytes: Uint8Array) {
    if (frameId < lastRenderedFrameIdRef.current) return;
    lastRenderedFrameIdRef.current = frameId;
    pendingBytesRef.current = bytes;
    pumpFrameDecode();
  }

  function handleScreenPacket(data: ArrayBuffer | Blob | string) {
    if (typeof data === "string") return;
    if (data instanceof Blob) {
      data.arrayBuffer().then(handleScreenPacket).catch(() => {});
      return;
    }
    const view = new DataView(data);
    if (view.byteLength < 8) return;
    const frameId = view.getUint32(0, true);
    if (frameId < lastRenderedFrameIdRef.current) return;
    const chunkIdx = view.getUint16(4, true);
    const totalChunks = view.getUint16(6, true);
    const payload = new Uint8Array(data, 8);

    if (totalChunks === 1) {
      renderJpegBytes(frameId, payload);
      return;
    }

    let entry = frameChunksRef.current.get(frameId);
    if (!entry) {
      if (frameChunksRef.current.size > 3) frameChunksRef.current.clear();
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
      renderJpegBytes(frameId, merged);
    }
  }

  function syncConfigToAgent(next: {
    viewOnly?: boolean;
    monitorIndex?: number;
    quality?: "low" | "medium" | "high";
  }) {
    if (controlDcRef.current?.readyState === "open") {
      controlDcRef.current.send(JSON.stringify({ type: "config", ...next }));
    }
    if (sessionId) {
      fetch(`/api/devices/${deviceId}/remote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signal",
          sessionId,
          ...next,
        }),
      }).catch(() => {});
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
        // Immediately sync viewOnly, monitorIndex, quality to Windows Agent
        controlDc.send(
          JSON.stringify({
            type: "config",
            viewOnly: viewOnlyRef.current,
            monitorIndex: monitorIndexRef.current,
            quality: qualityRef.current,
          })
        );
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

      timeoutRef.current = setTimeout(() => {
        if (pcRef.current && pcRef.current.connectionState !== "connected") {
          setStatus("error");
          setStatusNote(
            "Hết thời gian chờ kết nối (25s). Kiểm tra Windows Agent đã cập nhật v1.0.2+, đang trực tuyến và không bị tường lửa chặn UDP."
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
              setStatusNote(
                "Đã nhận phản hồi từ PC, đang thiết lập kết nối P2P..."
              );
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
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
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

  function getNormCoords(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  function handleToggleViewOnly() {
    const next = !viewOnly;
    setViewOnly(next);
    syncConfigToAgent({ viewOnly: next });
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
          <div className="flex flex-wrap items-center gap-2.5">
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
              variant={viewOnly ? "secondary" : "primary"}
              onClick={handleToggleViewOnly}
            >
              {viewOnly ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Chế độ Chỉ xem
                </>
              ) : (
                <>
                  <MousePointerClick className="h-3.5 w-3.5" />
                  Đang bật Chuột & Phím
                </>
              )}
            </Button>

            <select
              value={monitorIndex}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setMonitorIndex(idx);
                syncConfigToAgent({ monitorIndex: idx });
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
                syncConfigToAgent({ quality: q });
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="low">Chất lượng: Tiết kiệm</option>
              <option value="medium">Chất lượng: Cân bằng</option>
              <option value="high">Chất lượng: Cao</option>
            </select>

            <Button
              size="sm"
              variant="outline"
              onClick={toggleFullscreen}
              title="Toàn màn hình"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Thoát toàn màn hình
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Toàn màn hình
                </>
              )}
            </Button>
          </div>

          {statusNote && (
            <div className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {statusNote}
            </div>
          )}

          {/* Interactive P2P Canvas Viewport (supports Full Screen!) */}
          <div
            ref={viewportRef}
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
            className={`relative flex w-full items-center justify-center overflow-hidden bg-slate-950 text-slate-400 outline-none focus:ring-2 focus:ring-blue-500 ${
              isFullscreen
                ? "h-screen w-screen"
                : "aspect-video rounded-lg border border-slate-200 dark:border-slate-800"
            }`}
          >
            {/* Floating toolbar in Fullscreen mode */}
            {isFullscreen && (
              <div className="absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 shadow-lg backdrop-blur-xs">
                <span className="tabular-nums font-medium">
                  {fps ?? 0} FPS · {latencyMs ?? "--"} ms
                </span>
                <button
                  onClick={handleToggleViewOnly}
                  className="rounded px-2 py-0.5 hover:bg-slate-800"
                >
                  {viewOnly ? "Chỉ xem" : "Chuột & Phím: Bật"}
                </button>
                <button
                  onClick={toggleFullscreen}
                  className="rounded px-2 py-0.5 hover:bg-slate-800"
                >
                  Thu nhỏ
                </button>
                <button
                  onClick={endSession}
                  className="rounded bg-rose-600 px-2 py-0.5 font-medium text-white hover:bg-rose-500"
                >
                  Ngắt phiên
                </button>
              </div>
            )}

            <canvas
              ref={canvasRef}
              onMouseMove={(e) => {
                if (viewOnly || status !== "connected") return;
                const now = performance.now();
                if (now - lastMoveSentRef.current < 16) return;
                lastMoveSentRef.current = now;
                const { x, y } = getNormCoords(e);
                sendInput({ type: "mouse_move", x, y });
              }}
              onMouseDown={(e) => {
                viewportRef.current?.focus();
                if (viewOnly || status !== "connected") return;
                e.preventDefault();
                const { x, y } = getNormCoords(e);
                const button =
                  e.button === 2 ? "right" : e.button === 1 ? "middle" : "left";
                sendInput({ type: "mouse_down", x, y, button });
              }}
              onMouseUp={(e) => {
                if (viewOnly || status !== "connected") return;
                e.preventDefault();
                const { x, y } = getNormCoords(e);
                const button =
                  e.button === 2 ? "right" : e.button === 1 ? "middle" : "left";
                sendInput({ type: "mouse_up", x, y, button });
              }}
              onContextMenu={(e) => e.preventDefault()}
              onWheel={(e) => {
                if (viewOnly || status !== "connected") return;
                sendInput({ type: "mouse_wheel", deltaY: e.deltaY });
              }}
              className={`h-full w-full object-contain ${
                !viewOnly && status === "connected" ? "cursor-crosshair" : ""
              }`}
            />

            {(!hasFrames || status !== "connected") && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                <MonitorPlay className="mb-2 h-10 w-10 opacity-40" />
                <p className="text-sm font-medium text-slate-300">
                  {status === "connected"
                    ? "Đã kết nối P2P — đang chờ khung hình đầu tiên từ Windows Agent..."
                    : "Khung hiển thị màn hình WebRTC P2P"}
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
