import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useColorScheme } from "react-native";

export type ThemeMode = "light" | "dark";
export const themes = {
  light: { background: "#FDFAF5", surface: "#FFFFFF", text: "#102B32", muted: "#6B7C85", border: "#D9E3E8", inputBorder: "#D9E3E8", primary: "#159B72", dangerSurface: "#FEE2E2", danger: "#DC2626", successSurface: "#E7FBF4", success: "#159B72", code: "#6B7C85", buttonText: "#FFFFFF", warning: "#D97706", chip: "#EEF3F5", placeholder: "#94A3B8", purple: "#7C5CBF", teal: "#126D82" },
  dark: { background: "#0B0F19", surface: "#1E293B", text: "#D9E0E8", muted: "#94A3B8", border: "#334155", inputBorder: "#334155", primary: "#75C6C0", dangerSurface: "#DC262633", danger: "#F87171", successSurface: "#10302A", success: "#68C7A9", code: "#94A3B8", buttonText: "#0B0F19", warning: "#F59E0B", chip: "#2A3650", placeholder: "#64748B", purple: "#A78BFA", teal: "#75C6C0" },
} as const;
type ThemeTokens = (typeof themes)[ThemeMode];
export type ThemePreference = "system" | "light" | "dark";
const PREFERENCE_KEY = "thclinic.mobile.theme-preference";
const ThemeContext = createContext<{ mode: ThemeMode; tokens: ThemeTokens; preference: ThemePreference; setPreference: (next: ThemePreference) => void }>({ mode: "light", tokens: themes.light, preference: "system", setPreference: () => {} });
export function ThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  useEffect(() => {
    AsyncStorage.getItem(PREFERENCE_KEY).then((saved) => { if (saved === "light" || saved === "dark") setPreferenceState(saved); }).catch(() => {});
  }, []);
  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    AsyncStorage.setItem(PREFERENCE_KEY, next).catch(() => {});
  }, []);
  const mode: ThemeMode = preference === "system" ? (system === "dark" ? "dark" : "light") : preference;
  const value = useMemo(() => ({ mode, tokens: themes[mode], preference, setPreference }), [mode, preference, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme() { return useContext(ThemeContext); }
