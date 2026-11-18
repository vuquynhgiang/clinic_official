import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { useColorScheme } from "react-native";
import { deviceStore } from "./storage";

/** Cùng bảng màu với TH Clinic (src/app/globals.css): nền trắng, xanh ngọc làm tông chủ đạo; đổi theo chế độ sáng/tối của thiết bị. Giữ khớp khi đổi tông. */
export const themes = {
  light: { background: "#FFFFFF", surface: "#FFFFFF", text: "#1F1F1F", muted: "#737373", border: "#D9D9D9", primary: "#0E8A7B", primaryDark: "#0B6B78", primaryTint: "#E8F6F3", primarySoft: "#E2F1EF", onPrimary: "#FFFFFF", danger: "#D9363E", dangerTint: "#FFF1F0", warning: "#B26A00", warningTint: "#FFF7E6", chip: "#F5F5F5", purple: "#7C5CBF" },
  dark: { background: "#08090B", surface: "#151719", text: "#F4F7FB", muted: "#98A2B3", border: "#30343B", primary: "#1FAE9B", primaryDark: "#7FC8D1", primaryTint: "#134E48", primarySoft: "#145A52", onPrimary: "#06201C", danger: "#FF7875", dangerTint: "#3A1F1F", warning: "#F0B45A", warningTint: "#3A2D12", chip: "#1B1E23", purple: "#A78BFA" },
} as const;
export type Tokens = (typeof themes)[keyof typeof themes];
export type ThemePreference = "system" | "light" | "dark";
const PREFERENCE_KEY = "thhealth.theme-preference";
const ThemeContext = createContext<{ dark: boolean; colors: Tokens; preference: ThemePreference; setPreference: (next: ThemePreference) => void }>({ dark: false, colors: themes.light, preference: "system", setPreference: () => undefined });

export function ThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme() === "dark";
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  useEffect(() => { deviceStore.get(PREFERENCE_KEY).then((saved) => { if (saved === "light" || saved === "dark") setPreferenceState(saved); }).catch(() => undefined); }, []);
  const setPreference = useCallback((next: ThemePreference) => { setPreferenceState(next); deviceStore.set(PREFERENCE_KEY, next).catch(() => undefined); }, []);
  const dark = preference === "system" ? system : preference === "dark";
  const value = useMemo(() => ({ dark, colors: dark ? themes.dark : themes.light, preference, setPreference }), [dark, preference, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export const useTheme = () => useContext(ThemeContext);
