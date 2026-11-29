"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ConfigProvider } from "antd";
import { useTheme } from "@/app/theme-provider";
import { brandPalette } from "@/shared/brand-palette";

/** Logo mặc định của TH Clinic khi phòng khám chưa tải logo riêng. */
export const DEFAULT_BRAND_LOGO = "/th-clinic-logo.png";

const BrandContext = createContext<{ logoUrl: string }>({ logoUrl: DEFAULT_BRAND_LOGO });

/**
 * Nhận diện thương hiệu của phòng khám đang đăng nhập: logo cho thanh bên, avatar Trợ lý; màu chủ đạo cho antd (token CSS --primary...
 * được layout ghi đè bằng `brandCss`). Không có màu riêng thì giữ theme mặc định của ThemeProvider.
 */
export function BrandProvider({ color, logoUrl, children }: { color: string | null; logoUrl: string | null; children: ReactNode }) {
  const { theme } = useTheme();
  const tokens = color ? brandPalette(color)[theme === "dark" ? "dark" : "light"] : null;
  const content = tokens ? <ConfigProvider theme={{ token: { colorPrimary: tokens.primary, colorLink: tokens.primaryDark } }}>{children}</ConfigProvider> : children;
  return <BrandContext.Provider value={{ logoUrl: logoUrl ?? DEFAULT_BRAND_LOGO }}>{content}</BrandContext.Provider>;
}

export const useBrandLogo = () => useContext(BrandContext).logoUrl;
