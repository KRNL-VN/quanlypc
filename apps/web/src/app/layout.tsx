import type { Metadata } from "next";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuanLyPC – Quản lý & Điều khiển máy tính Windows từ xa",
  description:
    "Hệ thống giám sát hiệu năng, quản lý nguồn điện, tiến trình, Event Log và điều khiển máy tính Windows từ xa an toàn.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
