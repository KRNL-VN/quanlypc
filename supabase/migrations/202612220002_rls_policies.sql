-- ============================================================================
-- QuanLyPC - Migration 0002: Row Level Security (RLS) Policies
-- ============================================================================

-- Helper functions (SECURITY DEFINER to avoid recursive RLS lookups)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_view_device(target_device_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.devices d
      WHERE d.id = target_device_id AND d.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.device_permissions dp
      WHERE dp.device_id = target_device_id AND dp.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.can_operate_device(target_device_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.devices d
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE d.id = target_device_id AND d.owner_id = auth.uid() AND p.role IN ('admin', 'operator')
    )
    OR EXISTS (
      SELECT 1 FROM public.device_permissions dp
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE dp.device_id = target_device_id
        AND dp.user_id = auth.uid()
        AND dp.access_level = 'operator'
        AND p.role IN ('admin', 'operator')
    );
$$;

-- Enable RLS on ALL tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pairing_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.metric_aggregates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.command_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;

-- 1. profiles
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin());

CREATE POLICY "profiles_update_self_limited" ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- 2. user_settings
CREATE POLICY "user_settings_self_all" ON public.user_settings
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 3. devices
CREATE POLICY "devices_select_authorized" ON public.devices
  FOR SELECT USING (public.can_view_device(id));

CREATE POLICY "devices_update_operator" ON public.devices
  FOR UPDATE USING (public.can_operate_device(id))
  WITH CHECK (public.can_operate_device(id));

CREATE POLICY "devices_delete_admin_or_owner" ON public.devices
  FOR DELETE USING (public.is_admin() OR owner_id = auth.uid());

-- 4. device_credentials (users can inspect metadata & revoke for devices they operate; hashes never exposed to browser via API)
CREATE POLICY "device_credentials_select_operator" ON public.device_credentials
  FOR SELECT USING (public.can_operate_device(device_id));

CREATE POLICY "device_credentials_update_operator" ON public.device_credentials
  FOR UPDATE USING (public.can_operate_device(device_id));

-- 5. pairing_codes
CREATE POLICY "pairing_codes_own_or_admin" ON public.pairing_codes
  FOR SELECT USING (created_by = auth.uid() OR public.is_admin());

-- 6. device_permissions
CREATE POLICY "device_permissions_select" ON public.device_permissions
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "device_permissions_admin_write" ON public.device_permissions
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 7. device_status
CREATE POLICY "device_status_select" ON public.device_status
  FOR SELECT USING (public.can_view_device(device_id));

CREATE POLICY "device_status_update_high_freq" ON public.device_status
  FOR UPDATE USING (public.can_view_device(device_id));

-- 8. device_metrics
CREATE POLICY "device_metrics_select" ON public.device_metrics
  FOR SELECT USING (public.can_view_device(device_id));

-- 9. metric_aggregates
CREATE POLICY "metric_aggregates_select" ON public.metric_aggregates
  FOR SELECT USING (public.can_view_device(device_id));

-- 10. device_commands
CREATE POLICY "device_commands_select" ON public.device_commands
  FOR SELECT USING (public.can_view_device(device_id));

CREATE POLICY "device_commands_insert_operator" ON public.device_commands
  FOR INSERT WITH CHECK (public.can_operate_device(device_id) AND requested_by = auth.uid());

-- 11. command_results
CREATE POLICY "command_results_select" ON public.command_results
  FOR SELECT USING (public.can_view_device(device_id));

-- 12. system_logs
CREATE POLICY "system_logs_select" ON public.system_logs
  FOR SELECT USING (public.can_view_device(device_id));

-- 13. alert_rules
CREATE POLICY "alert_rules_select" ON public.alert_rules
  FOR SELECT USING (public.can_view_device(device_id));

CREATE POLICY "alert_rules_write_operator" ON public.alert_rules
  FOR ALL USING (public.can_operate_device(device_id))
  WITH CHECK (public.can_operate_device(device_id));

-- 14. alerts
CREATE POLICY "alerts_select" ON public.alerts
  FOR SELECT USING (public.can_view_device(device_id));

CREATE POLICY "alerts_ack_operator" ON public.alerts
  FOR UPDATE USING (public.can_operate_device(device_id));

-- 15. audit_logs (admin sees all; others see own actions or authorized devices)
CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT USING (
    public.is_admin()
    OR actor_id = auth.uid()
    OR (device_id IS NOT NULL AND public.can_view_device(device_id))
  );

-- 16. remote_sessions
CREATE POLICY "remote_sessions_select" ON public.remote_sessions
  FOR SELECT USING (public.can_view_device(device_id));

CREATE POLICY "remote_sessions_write_operator" ON public.remote_sessions
  FOR ALL USING (public.can_operate_device(device_id))
  WITH CHECK (public.can_operate_device(device_id));

-- login_attempts: server-only (service_role bypasses RLS; no browser policies)
