import "./globals.css";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider, App as AntdApp } from "antd";
import viVN from "antd/locale/vi_VN";

const themeConfig = {
  token: {
    colorPrimary: "#b65947",
    colorLink: "#315B8C",
    borderRadius: 8,
    fontFamily: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body>
        <AntdRegistry>
          <ConfigProvider locale={viVN} theme={themeConfig}>
            <AntdApp>
              {children}
            </AntdApp>
          </ConfigProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
