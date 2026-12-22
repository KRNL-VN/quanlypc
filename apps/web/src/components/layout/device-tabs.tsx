"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Cpu,
  FileText,
  Info,
  MonitorPlay,
  Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";

export function DeviceTabs({ deviceId }: { deviceId: string }) {
  const pathname = usePathname();
  const tabs = [
    { href: `/devices/${deviceId}/overview`, label: "Tổng quan", icon: Info },
    {
      href: `/devices/${deviceId}/performance`,
      label: "Hiệu năng",
      icon: Activity,
    },
    {
      href: `/devices/${deviceId}/processes`,
      label: "Tiến trình",
      icon: Cpu,
    },
    {
      href: `/devices/${deviceId}/logs`,
      label: "Event Log",
      icon: FileText,
    },
    {
      href: `/devices/${deviceId}/remote`,
      label: "Điều khiển màn hình",
      icon: MonitorPlay,
    },
    {
      href: `/devices/${deviceId}/settings`,
      label: "Cài đặt & WoL",
      icon: Settings,
    },
  ];

  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
                : "border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            <Icon className="h-4 w-4" />
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
