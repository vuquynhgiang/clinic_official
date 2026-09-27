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
        <AntdRegistry>
          <ThemeProvider initialTheme={initialTheme}>{children}</ThemeProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
