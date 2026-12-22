"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Activity,
  Bell,
  Download,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  UserCog,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { UserRole } from "@quanlypc/protocol";

interface AppShellProps {
  username: string;
  displayName: string;
  role: UserRole;
  unreadAlerts?: number;
  passwordWarningDays?: number | null;
  children: React.ReactNode;
}

export function AppShell({
  username,
  displayName,
  role,
  unreadAlerts = 0,
  passwordWarningDays = null,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const navItems = [
    { href: "/dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { href: "/devices", label: "Thiết bị PC", icon: Monitor },
    { href: "/alerts", label: "Cảnh báo", icon: Bell, badge: unreadAlerts },
    { href: "/activity", label: "Nhật ký hoạt động", icon: Activity },
    { href: "/download", label: "Tải Windows Agent", icon: Download },
    { href: "/settings", label: "Cài đặt", icon: Settings },
    { href: "/settings/security", label: "Bảo mật & MFA", icon: Shield },
    ...(role === "admin"
      ? [{ href: "/admin", label: "Quản trị hệ thống", icon: UserCog }]
      : []),
  ];

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "local" }),
    });
    router.push("/login");
    router.refresh();
  }

  function cycleTheme() {
    if (theme === "light") setTheme("dark");
    else if (theme === "dark") setTheme("system");
    else setTheme("light");
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4 dark:border-slate-800">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 text-white">
          <Laptop className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">
            QuanLyPC
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            Quản trị Windows từ xa
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== "/settings" &&
              item.href !== "/dashboard" &&
              pathname.startsWith(item.href + "/"));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80"
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              {item.badge && item.badge > 0 ? (
                <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between px-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {displayName || username}
            </div>
            <div className="truncate text-[11px] uppercase tracking-wider text-slate-500">
              {username} · {role}
            </div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400"
        >
          <LogOut className="h-3.5 w-3.5" />
          Đăng xuất
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64 bg-white dark:bg-slate-900">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 lg:hidden">
              QuanLyPC
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={cycleTheme}
              title="Chuyển đổi giao diện (Sáng / Tối / Hệ thống)"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {theme === "dark" ? (
                <Moon className="h-3.5 w-3.5" />
              ) : theme === "light" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Monitor className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {theme === "dark"
                  ? "Tối"
                  : theme === "light"
                  ? "Sáng"
                  : "Hệ thống"}
              </span>
            </button>

            <Link
              href="/alerts"
              className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              title="Trung tâm thông báo"
            >
              <Bell className="h-4 w-4" />
              {unreadAlerts > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadAlerts > 9 ? "9+" : unreadAlerts}
                </span>
              )}
            </Link>
          </div>
        </header>

        {passwordWarningDays !== null && passwordWarningDays <= 15 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Mật khẩu của bạn sẽ hết hạn sau{" "}
                <strong>{passwordWarningDays} ngày</strong> (chính sách định kỳ
                180 ngày). Vui lòng đổi mật khẩu sớm để tránh gián đoạn.
              </span>
            </div>
            <Link
              href="/change-password"
              className="font-semibold underline hover:no-underline"
            >
              Đổi mật khẩu ngay
            </Link>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
