/**
 * QuanLyPC Agent <-> Server Protocol Definitions
 * Strictly whitelisted commands — NO arbitrary shell/PowerShell execution.
 */

export const ALLOWED_COMMANDS = [
  "shutdown",
  "restart",
  "sleep",
  "hibernate",
  "lock_screen",
  "cancel_shutdown",
  "ping",
  "sync_now",
  "restart_agent",
  "list_processes",
  "kill_process",
  "fetch_event_logs",
  "wol_relay",
] as const;

export type CommandType = (typeof ALLOWED_COMMANDS)[number];

export const POWER_COMMANDS: readonly CommandType[] = [
  "shutdown",
  "restart",
  "sleep",
  "hibernate",
  "lock_screen",
  "cancel_shutdown",
];

export const PROTECTED_PROCESS_NAMES = [
  "system",
  "idle",
  "registry",
  "smss",
  "csrss",
  "wininit",
  "winlogon",
  "services",
  "lsass",
  "lsaiso",
  "svchost",
  "dwm",
  "explorer",
  "fontdrvhost",
  "memory compression",
  "quanlypc.agent",
  "quanlypc.service",
] as const;

export type CommandStatus =
  | "pending"
  | "dispatched"
  | "running"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled";

export type UserRole = "admin" | "operator" | "viewer";

export type AlertSeverity = "info" | "warning" | "critical";

export interface HardwareInventory {
  hostname: string;
  osName: string;
  osVersion: string;
  osBuild?: string;
  cpuName: string;
  cpuCores: number;
  cpuThreads: number;
  gpuName?: string | null;
  gpuVramTotalMb?: number | null;
  ramTotalMb: number;
  motherboard?: string | null;
  biosVersion?: string | null;
  disks: Array<{
    name: string;
    mountPoint: string;
    totalGb: number;
    mediaType?: string | null;
  }>;
  networkAdapters: Array<{
    name: string;
    macAddress: string;
    ipv4?: string | null;
    wolSupported?: boolean | null;
  }>;
  macAddress?: string | null;
  localIp?: string | null;
  bootTimeIso?: string | null;
  hasBattery: boolean;
}

export interface TelemetrySample {
  recordedAt: string;
  cpuPercent: number | null;
  cpuTempC: number | null;
  cpuClockMhz: number | null;
  gpuPercent: number | null;
  gpuTempC: number | null;
  gpuVramUsedMb: number | null;
  gpuVramTotalMb: number | null;
  gpuClockMhz: number | null;
  ramUsedMb: number | null;
  ramAvailableMb: number | null;
  ramTotalMb: number | null;
  ramPercent: number | null;
  diskUsedGb: number | null;
  diskFreeGb: number | null;
  diskReadMbps: number | null;
  diskWriteMbps: number | null;
  netUploadKbps: number | null;
  netDownloadKbps: number | null;
  netTotalSentMb: number | null;
  netTotalRecvMb: number | null;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  batteryDesignMwh: number | null;
  batteryFullChargeMwh: number | null;
  batteryWearPercent: number | null;
}

export interface HeartbeatRequest {
  agentVersion: string;
  uptimeSeconds: number;
  localIp?: string | null;
  hardware?: HardwareInventory;
  metrics?: TelemetrySample[];
}

export interface HeartbeatResponse {
  ok: boolean;
  serverTime: string;
  pollIntervalSec: number;
  highFrequencyMode: boolean;
  pendingCommands: Array<{
    id: string;
    commandType: CommandType;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    expiresAt: string;
  }>;
  activeRemoteSession?: {
    id: string;
    sessionToken: string;
    viewOnly: boolean;
    offerSdp?: string | null;
    iceCandidates?: unknown[];
  } | null;
}

export interface ProcessEntry {
  pid: number;
  name: string;
  cpuPercent: number | null;
  ramMb: number;
  status: string;
  diskMbps: number | null;
  isProtected: boolean;
}

export interface EventLogEntry {
  logName: "System" | "Application" | "Windows Update" | "QuanLyPC Agent";
  level: "Critical" | "Error" | "Warning" | "Information";
  eventId: number;
  source: string;
  message: string;
  occurredAt: string;
}
