-- ============================================================================
-- QuanLyPC - Migration 0001: Core Schema
-- 16 required tables + login_attempts security table
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9._-]{3,32}$'),
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'operator', 'viewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  is_default_password BOOLEAN NOT NULL DEFAULT FALSE,
  password_changed_at TIMESTAMPTZ,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. user_settings
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  dashboard_view TEXT NOT NULL DEFAULT 'grid' CHECK (dashboard_view IN ('grid', 'table')),
  default_timeframe TEXT NOT NULL DEFAULT '1h' CHECK (default_timeframe IN ('5m', '1h', '24h', '7d', '30d')),
  notify_critical_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  notify_offline_devices BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. devices
CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  hostname TEXT NOT NULL,
  custom_name TEXT,
  group_name TEXT NOT NULL DEFAULT 'Mặc định',
  os_name TEXT,
  os_version TEXT,
  os_build TEXT,
  cpu_name TEXT,
  cpu_cores INT,
  cpu_threads INT,
  gpu_name TEXT,
  gpu_vram_total_mb INT,
  ram_total_mb INT,
  motherboard TEXT,
  bios_version TEXT,
  disks JSONB NOT NULL DEFAULT '[]'::jsonb,
  network_adapters JSONB NOT NULL DEFAULT '[]'::jsonb,
  mac_address TEXT,
  network_adapter_primary TEXT,
  local_ip TEXT,
  wol_supported BOOLEAN,
  wol_relay_device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  has_battery BOOLEAN NOT NULL DEFAULT FALSE,
  agent_version TEXT,
  boot_time TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  paired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. device_credentials (stores SHA-256 hash ONLY, never plaintext token)
CREATE TABLE IF NOT EXISTS public.device_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. pairing_codes (stores SHA-256 hash ONLY, 5-minute TTL, single-use)
CREATE TABLE IF NOT EXISTS public.pairing_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  code_hint TEXT NOT NULL,
  target_group TEXT NOT NULL DEFAULT 'Mặc định',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  used_by_device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. device_permissions
CREATE TABLE IF NOT EXISTS public.device_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL CHECK (access_level IN ('operator', 'viewer')),
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id, user_id)
);

-- 7. device_status (latest snapshot for fast dashboard & Realtime)
CREATE TABLE IF NOT EXISTS public.device_status (
  device_id UUID PRIMARY KEY REFERENCES public.devices(id) ON DELETE CASCADE,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ,
  uptime_seconds BIGINT,
  high_freq_until TIMESTAMPTZ,
  cpu_percent REAL,
  cpu_temp_c REAL,
  cpu_clock_mhz REAL,
  gpu_percent REAL,
  gpu_temp_c REAL,
  gpu_vram_used_mb REAL,
  gpu_clock_mhz REAL,
  ram_used_mb REAL,
  ram_available_mb REAL,
  ram_percent REAL,
  disk_used_gb REAL,
  disk_free_gb REAL,
  disk_read_mbps REAL,
  disk_write_mbps REAL,
  net_upload_kbps REAL,
  net_download_kbps REAL,
  net_total_sent_mb REAL,
  net_total_recv_mb REAL,
  battery_percent REAL,
  battery_charging BOOLEAN,
  battery_design_mwh REAL,
  battery_full_charge_mwh REAL,
  battery_wear_percent REAL,
  latest_processes JSONB,
  latest_processes_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. device_metrics (raw time-series, auto-pruned after 24h)
CREATE TABLE IF NOT EXISTS public.device_metrics (
  id BIGSERIAL PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cpu_percent REAL,
  cpu_temp_c REAL,
  cpu_clock_mhz REAL,
  gpu_percent REAL,
  gpu_temp_c REAL,
  gpu_vram_used_mb REAL,
  ram_used_mb REAL,
  ram_percent REAL,
  disk_read_mbps REAL,
  disk_write_mbps REAL,
  net_upload_kbps REAL,
  net_download_kbps REAL,
  battery_percent REAL
);

-- 9. metric_aggregates (5m / 1h / 1d rollups for 7d and 30d views)
CREATE TABLE IF NOT EXISTS public.metric_aggregates (
  id BIGSERIAL PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  bucket_size TEXT NOT NULL CHECK (bucket_size IN ('5m', '1h', '1d')),
  bucket_start TIMESTAMPTZ NOT NULL,
  sample_count INT NOT NULL DEFAULT 1,
  cpu_avg REAL,
  cpu_max REAL,
  cpu_temp_avg REAL,
  gpu_avg REAL,
  gpu_temp_avg REAL,
  ram_avg REAL,
  disk_read_avg REAL,
  disk_write_avg REAL,
  net_up_avg REAL,
  net_down_avg REAL,
  UNIQUE (device_id, bucket_size, bucket_start)
);

-- 10. device_commands (strictly whitelisted remote command queue)
CREATE TABLE IF NOT EXISTS public.device_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  command_type TEXT NOT NULL CHECK (
    command_type IN (
      'shutdown', 'restart', 'sleep', 'hibernate', 'lock_screen',
      'cancel_shutdown', 'ping', 'sync_now', 'restart_agent',
      'list_processes', 'kill_process', 'fetch_event_logs', 'wol_relay'
    )
  ),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'dispatched', 'running', 'completed', 'failed', 'expired', 'cancelled')
  ),
  expires_at TIMESTAMPTZ NOT NULL,
  dispatched_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. command_results
CREATE TABLE IF NOT EXISTS public.command_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id UUID NOT NULL UNIQUE REFERENCES public.device_commands(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  success BOOLEAN NOT NULL,
  exit_code INT,
  message TEXT,
  output JSONB,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. system_logs (on-demand fetched Windows Event Logs, bounded & sanitized)
CREATE TABLE IF NOT EXISTS public.system_logs (
  id BIGSERIAL PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  log_name TEXT NOT NULL CHECK (log_name IN ('System', 'Application', 'Windows Update', 'QuanLyPC Agent')),
  level TEXT NOT NULL CHECK (level IN ('Critical', 'Error', 'Warning', 'Information')),
  event_id INT NOT NULL,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. alert_rules
CREATE TABLE IF NOT EXISTS public.alert_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  cpu_threshold_percent REAL NOT NULL DEFAULT 90,
  cpu_duration_seconds INT NOT NULL DEFAULT 180,
  gpu_temp_threshold_c REAL NOT NULL DEFAULT 85,
  cpu_temp_threshold_c REAL NOT NULL DEFAULT 90,
  ram_threshold_percent REAL NOT NULL DEFAULT 90,
  disk_threshold_percent REAL NOT NULL DEFAULT 90,
  offline_alert_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  critical_event_alert_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id)
);

-- 14. alerts
CREATE TABLE IF NOT EXISTS public.alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (
    rule_type IN ('cpu_high', 'cpu_temp', 'gpu_temp', 'ram_high', 'disk_high', 'device_offline', 'agent_stopped', 'critical_event')
  ),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metric_value REAL,
  threshold_value REAL,
  is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_username TEXT,
  device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'system' CHECK (category IN ('auth', 'device', 'command', 'remote', 'admin', 'security', 'system')),
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failure', 'blocked')),
  ip_address TEXT,
  user_agent TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. remote_sessions (WebRTC signaling & session governance ONLY; NO media frames)
CREATE TABLE IF NOT EXISTS public.remote_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  initiated_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  session_token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'signaling', 'connected', 'ended_by_user', 'ended_by_pc', 'expired', 'failed')
  ),
  view_only BOOLEAN NOT NULL DEFAULT TRUE,
  monitor_index INT NOT NULL DEFAULT 0,
  quality TEXT NOT NULL DEFAULT 'medium' CHECK (quality IN ('low', 'medium', 'high')),
  offer_sdp TEXT,
  answer_sdp TEXT,
  caller_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  callee_ice_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  latency_ms INT,
  expires_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Auxiliary security table: login_attempts (brute-force rate limiting)
CREATE TABLE IF NOT EXISTS public.login_attempts (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  success BOOLEAN NOT NULL DEFAULT FALSE,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Indexes for query performance & Free-tier efficiency
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_devices_owner ON public.devices(owner_id);
CREATE INDEX IF NOT EXISTS idx_devices_group ON public.devices(group_name);
CREATE INDEX IF NOT EXISTS idx_device_credentials_device ON public.device_credentials(device_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pairing_codes_expires ON public.pairing_codes(expires_at) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_device_permissions_user ON public.device_permissions(user_id);
CREATE INDEX IF NOT EXISTS idx_device_metrics_device_time ON public.device_metrics(device_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_metric_aggregates_lookup ON public.metric_aggregates(device_id, bucket_size, bucket_start DESC);
CREATE INDEX IF NOT EXISTS idx_device_commands_pending ON public.device_commands(device_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_system_logs_device_time ON public.system_logs(device_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_unresolved ON public.alerts(device_id, is_acknowledged, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_remote_sessions_device_active ON public.remote_sessions(device_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_lookup ON public.login_attempts(username, ip_address, attempted_at DESC);

-- Enable Realtime on selected live tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.device_status;
ALTER PUBLICATION supabase_realtime ADD TABLE public.device_commands;
ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts;
ALTER PUBLICATION supabase_realtime ADD TABLE public.remote_sessions;
