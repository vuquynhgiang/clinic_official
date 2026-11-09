"use client";

import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { App as AntdApp, ConfigProvider, theme as antdTheme } from "antd";
import viVN from "antd/locale/vi_VN";
import dayjs from "dayjs";
import "dayjs/locale/vi";

dayjs.locale("vi");

type Theme = "light" | "dark";
const themeStorageKey = "thclinic.theme";
type ThemeContextValue = { theme: Theme; toggleTheme: () => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);

function getTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return window.localStorage.getItem(themeStorageKey) === "dark" ? "dark" : "light";
}

export function ThemeProvider({ children, initialTheme = "light" }: { children: ReactNode; initialTheme?: Theme }) {
  const [currentTheme, setCurrentTheme] = useState<Theme>(initialTheme);
  // Tăng khi lúc tải trang theme thật (localStorage) khác theme server đã render theo cookie: antd dựng lại style từ đầu, không giữ
  // style của theme sai (bảng, phân trang bị dính màu tối trên nền sáng).
  const [resetEpoch, setResetEpoch] = useState(0);
  useEffect(() => {
    const syncTheme = (initial: boolean) => {
      const next = getTheme();
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.remove("theme-pending");
      // Cookie chỉ để server render đúng theme ngay từ đầu: lệch với lựa chọn thật thì sửa lại cho lần tải sau.
      if (!document.cookie.split("; ").includes(`thclinic.theme=${next}`)) document.cookie = `thclinic.theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
      if (initial && next !== initialTheme) setResetEpoch((epoch) => epoch + 1);
      setCurrentTheme(next);
    };
    const onThemeChange = () => syncTheme(false);
    syncTheme(true);
    window.addEventListener("thclinic-theme-change", onThemeChange);
    return () => window.removeEventListener("thclinic-theme-change", onThemeChange);
  }, [initialTheme]);
  const isDark = currentTheme === "dark";
  function toggleTheme() {
    const next: Theme = currentTheme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem(themeStorageKey, next);
    document.cookie = `thclinic.theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setCurrentTheme(next);
    window.dispatchEvent(new Event("thclinic-theme-change"));
  }

  return (
    <ConfigProvider
      key={resetEpoch}
      locale={viVN}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          // antd cần giá trị màu thật để tính bảng màu; giữ khớp với --primary / --primary-dark trong globals.css.
          colorPrimary: "#0e8a7b",
          colorLink: "#0b6b78",
          borderRadius: 8,
          fontFamily: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif',
        },
      }}
    >
      <AntdApp><ThemeContext.Provider value={{ theme: currentTheme, toggleTheme }}>{children}</ThemeContext.Provider></AntdApp>
    </ConfigProvider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
