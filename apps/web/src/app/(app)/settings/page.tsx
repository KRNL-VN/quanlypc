"use client";

import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();

  const themes = [
    { id: "light", label: "Sáng (Light Mode)", icon: Sun },
    { id: "dark", label: "Tối (Dark Mode)", icon: Moon },
    { id: "system", label: "Theo hệ thống (System)", icon: Monitor },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Cài đặt giao diện & Cá nhân
        </h1>
        <p className="text-xs text-slate-500">
          Tùy chỉnh chế độ hiển thị cho bảng điều khiển QuanLyPC.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Chế độ màu sắc (Theme)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {themes.map((t) => {
            const Icon = t.icon;
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`flex items-center gap-3 rounded-lg border p-4 text-left text-sm font-medium transition-colors ${
                  active
                    ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
