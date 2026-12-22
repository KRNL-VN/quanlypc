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
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const pcRef = React.useRef<RTCPeerConnection | null>(null);
  const dcRef = React.useRef<RTCDataChannel | null>(null);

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
  const [statusNote, setStatusNote] = React.useState<string | null>(null);

  const cleanupPeer = React.useCallback(() => {
    dcRef.current?.close();
    dcRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
  }, []);

  React.useEffect(() => {
    return () => cleanupPeer();
  }, [cleanupPeer]);

  async function startSession() {
    if (!canOperate) return;
    setStatus("signaling");
    setStatusNote("Đang khởi tạo WebRTC P2P offer và gửi tín hiệu tới Windows Agent...");

    try {
      const iceServers = process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS
        ? JSON.parse(process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS)
        : [{ urls: "stun:stun.l.google.com:19302" }];

      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      pc.addTransceiver("video", { direction: "recvonly" });
      const dc = pc.createDataChannel("quanlypc-control", { ordered: true });
      dcRef.current = dc;

      pc.ontrack = (event) => {
        if (videoRef.current && event.streams[0]) {
          videoRef.current.srcObject = event.streams[0];
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setStatus("connected");
          setStatusNote("Đã kết nối WebRTC P2P.");
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          setStatus("error");
          setStatusNote(
            "Không thể thiết lập kết nối P2P trực tiếp. Mạng có thể yêu cầu máy chủ TURN relay riêng."
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const res = await fetch(`/api/devices/${deviceId}/remote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          viewOnly,
          monitorIndex,
          quality,
          offerSdp: offer.sdp,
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

      // Listen for Answer SDP & ICE candidates from Windows Agent via Supabase Realtime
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
              setStatusNote("Người dùng tại máy tính Windows đã ngắt phiên điều khiển.");
              cleanupPeer();
              return;
            }
            if (row.answer_sdp && !pc.currentRemoteDescription) {
              await pc.setRemoteDescription({
                type: "answer",
                sdp: row.answer_sdp,
              });
            }
            if (Array.isArray(row.callee_ice_candidates)) {
              for (const cand of row.callee_ice_candidates) {
                try {
                  await pc.addIceCandidate(cand);
                } catch {
                  // ignore duplicate candidates
                }
              }
            }
          }
        )
        .subscribe();

      // Store cleanup reference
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
    if (viewOnly || dcRef.current?.readyState !== "open") return;
    dcRef.current.send(JSON.stringify(event));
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
              onChange={(e) => setMonitorIndex(Number(e.target.value))}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value={0}>Màn hình chính (#1)</option>
              <option value={1}>Màn hình phụ (#2)</option>
              <option value={2}>Màn hình phụ (#3)</option>
            </select>

            <select
              value={quality}
              onChange={(e) =>
                setQuality(e.target.value as "low" | "medium" | "high")
              }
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

          {/* Video viewport */}
          <div
            className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-400 dark:border-slate-800"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              sendInput({
                type: "mouse_click",
                x: (e.clientX - rect.left) / rect.width,
                y: (e.clientY - rect.top) / rect.height,
                button: "left",
              });
            }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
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
                  qua WebRTC, KHÔNG truyền qua Supabase Database.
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
                <strong>Lưu ý NAT / TURN:</strong> Phiên bản mặc định dùng STUN
                miễn phí cho kết nối P2P. Nếu PC nằm sau Symmetric NAT / tường
                lửa nghiêm ngặt chặn UDP, cần cấu hình thêm máy chủ TURN riêng
                (có chi phí băng thông).
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
