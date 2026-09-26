"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { App as AntdApp, ConfigProvider, theme as antdTheme } from "antd";
import viVN from "antd/locale/vi_VN";

type Theme = "light" | "dark";
const themeStorageKey = "thclinic.theme";

function getTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return window.localStorage.getItem(themeStorageKey) === "dark" ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [currentTheme, setCurrentTheme] = useState<Theme>("light");
  useEffect(() => {
    const syncTheme = () => setCurrentTheme(getTheme());
    syncTheme();
    window.addEventListener("thclinic-theme-change", syncTheme);
    return () => window.removeEventListener("thclinic-theme-change", syncTheme);
  }, []);
  const isDark = currentTheme === "dark";

  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: "#b65947",
          colorLink: "#315B8C",
          borderRadius: 8,
          fontFamily: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif',
        },
      }}
    >
      <AntdApp>{children}</AntdApp>
    </ConfigProvider>
  );
}
