import "./globals.css";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ThemeProvider } from "./theme-provider";
import type { Metadata } from "next";
import { cookies } from "next/headers";

export const metadata: Metadata = {
  title: {
    default: "TH Clinic",
    template: "%s | TH Clinic",
  },
  description: "Nền tảng vận hành phòng khám TH Clinic",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const initialTheme = (await cookies()).get("thclinic.theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="vi" data-theme={initialTheme} className="theme-pending" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <div id="theme-pending-skeleton" aria-hidden="true">
          <div className="theme-pending-sidebar" />
          <div className="theme-pending-main">
            <div className="theme-pending-topbar" />
            <div className="theme-pending-card">
              <div className="theme-pending-line" style={{ width: "40%" }} />
              <div className="theme-pending-line" style={{ width: "90%" }} />
              <div className="theme-pending-line" style={{ width: "75%" }} />
              <div className="theme-pending-line" style={{ width: "85%" }} />
            </div>
          </div>
        </div>
        <AntdRegistry>
          <ThemeProvider initialTheme={initialTheme}>{children}</ThemeProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
