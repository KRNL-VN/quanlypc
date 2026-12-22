-- ============================================================================
-- QuanLyPC - Migration 0003: Rollup, Retention Cleanup & Resource Usage RPC
-- ============================================================================

-- 1. Automatic metric rollup (raw -> 5m -> 1h -> 1d)
CREATE OR REPLACE FUNCTION public.rollup_device_metrics()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 5-minute buckets for last 24 hours
  INSERT INTO public.metric_aggregates (
    device_id, bucket_size, bucket_start, sample_count,
    cpu_avg, cpu_max, cpu_temp_avg, gpu_avg, gpu_temp_avg,
    ram_avg, disk_read_avg, disk_write_avg, net_up_avg, net_down_avg
  )
  SELECT
    device_id,
    '5m',
    date_trunc('hour', recorded_at) + floor(extract(minute FROM recorded_at) / 5) * INTERVAL '5 minutes',
    COUNT(*)::INT,
    AVG(cpu_percent),
    MAX(cpu_percent),
    AVG(cpu_temp_c),
    AVG(gpu_percent),
    AVG(gpu_temp_c),
    AVG(ram_percent),
    AVG(disk_read_mbps),
    AVG(disk_write_mbps),
    AVG(net_upload_kbps),
    AVG(net_download_kbps)
  FROM public.device_metrics
  WHERE recorded_at >= NOW() - INTERVAL '2 hours'
  GROUP BY 1, 3
  ON CONFLICT (device_id, bucket_size, bucket_start) DO UPDATE SET
    sample_count = EXCLUDED.sample_count,
    cpu_avg = EXCLUDED.cpu_avg,
    cpu_max = EXCLUDED.cpu_max,
    cpu_temp_avg = EXCLUDED.cpu_temp_avg,
    gpu_avg = EXCLUDED.gpu_avg,
    gpu_temp_avg = EXCLUDED.gpu_temp_avg,
    ram_avg = EXCLUDED.ram_avg,
    disk_read_avg = EXCLUDED.disk_read_avg,
    disk_write_avg = EXCLUDED.disk_write_avg,
    net_up_avg = EXCLUDED.net_up_avg,
    net_down_avg = EXCLUDED.net_down_avg;

  -- 1-hour buckets from 5m buckets
  INSERT INTO public.metric_aggregates (
    device_id, bucket_size, bucket_start, sample_count,
    cpu_avg, cpu_max, cpu_temp_avg, gpu_avg, gpu_temp_avg,
    ram_avg, disk_read_avg, disk_write_avg, net_up_avg, net_down_avg
  )
  SELECT
    device_id,
    '1h',
    date_trunc('hour', bucket_start),
    SUM(sample_count)::INT,
    AVG(cpu_avg),
    MAX(cpu_max),
    AVG(cpu_temp_avg),
    AVG(gpu_avg),
    AVG(gpu_temp_avg),
    AVG(ram_avg),
    AVG(disk_read_avg),
    AVG(disk_write_avg),
    AVG(net_up_avg),
    AVG(net_down_avg)
  FROM public.metric_aggregates
  WHERE bucket_size = '5m' AND bucket_start >= NOW() - INTERVAL '48 hours'
  GROUP BY 1, 3
  ON CONFLICT (device_id, bucket_size, bucket_start) DO UPDATE SET
    sample_count = EXCLUDED.sample_count,
    cpu_avg = EXCLUDED.cpu_avg,
    cpu_max = EXCLUDED.cpu_max,
    cpu_temp_avg = EXCLUDED.cpu_temp_avg,
    gpu_avg = EXCLUDED.gpu_avg,
    gpu_temp_avg = EXCLUDED.gpu_temp_avg,
    ram_avg = EXCLUDED.ram_avg,
    disk_read_avg = EXCLUDED.disk_read_avg,
    disk_write_avg = EXCLUDED.disk_write_avg,
    net_up_avg = EXCLUDED.net_up_avg,
    net_down_avg = EXCLUDED.net_down_avg;
END;
$$;

-- 2. Automatic retention cleanup (keeps DB well under 500 MB Supabase Free limit)
CREATE OR REPLACE FUNCTION public.cleanup_expired_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_raw_metrics INT;
  deleted_5m_agg INT;
  deleted_1h_agg INT;
  deleted_logs INT;
  deleted_codes INT;
  deleted_login_attempts INT;
  expired_cmds INT;
  expired_sessions INT;
BEGIN
  -- Expire stale commands
  UPDATE public.device_commands
  SET status = 'expired'
  WHERE status IN ('pending', 'dispatched') AND expires_at < NOW();
  GET DIAGNOSTICS expired_cmds = ROW_COUNT;

  -- Expire stale remote sessions
  UPDATE public.remote_sessions
  SET status = 'expired', ended_at = NOW()
  WHERE status IN ('requested', 'signaling') AND expires_at < NOW();
  GET DIAGNOSTICS expired_sessions = ROW_COUNT;

  -- Prune raw metrics older than 24 hours
  DELETE FROM public.device_metrics WHERE recorded_at < NOW() - INTERVAL '24 hours';
  GET DIAGNOSTICS deleted_raw_metrics = ROW_COUNT;

  -- Prune 5m aggregates older than 7 days
  DELETE FROM public.metric_aggregates WHERE bucket_size = '5m' AND bucket_start < NOW() - INTERVAL '7 days';
  GET DIAGNOSTICS deleted_5m_agg = ROW_COUNT;

  -- Prune 1h aggregates older than 30 days
  DELETE FROM public.metric_aggregates WHERE bucket_size = '1h' AND bucket_start < NOW() - INTERVAL '30 days';
  GET DIAGNOSTICS deleted_1h_agg = ROW_COUNT;

  -- Prune fetched event logs older than 14 days
  DELETE FROM public.system_logs WHERE fetched_at < NOW() - INTERVAL '14 days';
  GET DIAGNOSTICS deleted_logs = ROW_COUNT;

  -- Prune expired/used pairing codes older than 24 hours
  DELETE FROM public.pairing_codes WHERE expires_at < NOW() - INTERVAL '24 hours';
  GET DIAGNOSTICS deleted_codes = ROW_COUNT;

  -- Prune login attempts older than 30 days
  DELETE FROM public.login_attempts WHERE attempted_at < NOW() - INTERVAL '30 days';
  GET DIAGNOSTICS deleted_login_attempts = ROW_COUNT;

  RETURN jsonb_build_object(
    'expired_commands', expired_cmds,
    'expired_sessions', expired_sessions,
    'deleted_raw_metrics', deleted_raw_metrics,
    'deleted_5m_aggregates', deleted_5m_agg,
    'deleted_1h_aggregates', deleted_1h_agg,
    'deleted_system_logs', deleted_logs,
    'deleted_pairing_codes', deleted_codes,
    'deleted_login_attempts', deleted_login_attempts,
    'ran_at', NOW()
  );
END;
$$;

-- 3. Resource usage summary for Admin Free-Tier Monitor
CREATE OR REPLACE FUNCTION public.get_system_resource_usage()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  db_bytes BIGINT;
  device_count INT;
  online_count INT;
  metrics_count BIGINT;
  agg_count BIGINT;
  commands_count BIGINT;
  logs_count BIGINT;
  audit_count BIGINT;
BEGIN
  SELECT pg_database_size(current_database()) INTO db_bytes;
  SELECT COUNT(*) INTO device_count FROM public.devices WHERE is_archived = FALSE;
  SELECT COUNT(*) INTO online_count FROM public.device_status WHERE last_seen_at >= NOW() - INTERVAL '150 seconds';
  SELECT COUNT(*) INTO metrics_count FROM public.device_metrics;
  SELECT COUNT(*) INTO agg_count FROM public.metric_aggregates;
  SELECT COUNT(*) INTO commands_count FROM public.device_commands;
  SELECT COUNT(*) INTO logs_count FROM public.system_logs;
  SELECT COUNT(*) INTO audit_count FROM public.audit_logs;

  RETURN jsonb_build_object(
    'database_size_bytes', db_bytes,
    'database_size_mb', ROUND((db_bytes::NUMERIC / 1048576.0), 2),
    'database_limit_mb', 500,
    'device_count', device_count,
    'online_device_count', online_count,
    'raw_metrics_rows', metrics_count,
    'aggregate_metrics_rows', agg_count,
    'commands_rows', commands_count,
    'system_logs_rows', logs_count,
    'audit_logs_rows', audit_count,
    'measured_at', NOW()
  );
END;
$$;
