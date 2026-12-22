#!/usr/bin/env node
/**
 * QuanLyPC - Secure Server-Side Bootstrap Script
 * Creates the initial admin account WITHOUT hardcoding credentials in application source code.
 *
 * Usage:
 *   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   BOOTSTRAP_ADMIN_USERNAME=admin_quanlypc BOOTSTRAP_ADMIN_PASSWORD=admin_quanlypc \
 *   node scripts/bootstrap-admin.mjs
 */

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const username = (process.env.BOOTSTRAP_ADMIN_USERNAME || "").trim().toLowerCase();
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";

if (!supabaseUrl || !serviceRoleKey) {
  console.error("ERROR: NEXT_PUBLIC_SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY là bắt buộc.");
  process.exit(1);
}

if (!username || !password) {
  console.error(
    "ERROR: Vui lòng cung cấp BOOTSTRAP_ADMIN_USERNAME và BOOTSTRAP_ADMIN_PASSWORD qua biến môi trường."
  );
  process.exit(1);
}

const internalEmail = `${username}@quanlypc.local`;
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  console.log(`[Bootstrap] Kiểm tra tài khoản quản trị '${username}'...`);

  const { data: existingProfile, error: profileErr } = await supabase
    .from("profiles")
    .select("id, username, role")
    .eq("username", username)
    .maybeSingle();

  if (profileErr) {
    console.error("ERROR: Không thể truy vấn bảng profiles. Bạn đã chạy migrations chưa?", profileErr.message);
    process.exit(1);
  }

  if (existingProfile) {
    console.log(`[Bootstrap] Tài khoản '${username}' đã tồn tại (id=${existingProfile.id}). Bỏ qua.`);
    process.exit(0);
  }

  const { data: authData, error: createErr } = await supabase.auth.admin.createUser({
    email: internalEmail,
    password,
    email_confirm: true,
    user_metadata: { username, role: "admin" },
  });

  if (createErr || !authData?.user) {
    console.error("ERROR: Không thể tạo auth user:", createErr?.message);
    process.exit(1);
  }

  const userId = authData.user.id;
  const { error: insertProfileErr } = await supabase.from("profiles").insert({
    id: userId,
    username,
    display_name: "Quản trị viên Hệ thống",
    role: "admin",
    is_active: true,
    must_change_password: true,
    is_default_password: true,
    password_changed_at: null,
  });

  if (insertProfileErr) {
    console.error("ERROR: Không thể chèn profile:", insertProfileErr.message);
    process.exit(1);
  }

  await supabase.from("user_settings").upsert({
    user_id: userId,
    theme: "system",
    dashboard_view: "grid",
    default_timeframe: "1h",
  });

  await supabase.from("audit_logs").insert({
    actor_id: userId,
    actor_username: username,
    action: "bootstrap_admin_created",
    category: "security",
    status: "success",
    details: { must_change_password: true },
  });

  console.log(`[Bootstrap] Đã khởi tạo tài khoản '${username}' thành công.`);
  console.log("[Bootstrap] LƯU Ý BẢO MẬT: Bắt buộc đăng nhập và đổi mật khẩu trước khi triển khai công khai.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
