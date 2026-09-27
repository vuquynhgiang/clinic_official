import { createContext, useContext, useMemo, useState, type PropsWithChildren } from "react";
import { useColorScheme } from "react-native";

export type ThemeMode = "light" | "dark";
export const themes = {
  light: { background: "#f7f8fa", surface: "#ffffff", text: "#101828", muted: "#667085", border: "#eaecf0", inputBorder: "#d0d5dd", primary: "#b65947", dangerSurface: "#fef3f2", danger: "#b42318", successSurface: "#ecfdf3", success: "#027a48", code: "#315B8C", buttonText: "#ffffff" },
  dark: { background: "#101214", surface: "#1b1f24", text: "#f2f4f7", muted: "#98a2b3", border: "#344054", inputBorder: "#475467", primary: "#b65947", dangerSurface: "#3a1d20", danger: "#f97066", successSurface: "#123524", success: "#6ce9a6", code: "#9ab6d6", buttonText: "#ffffff" },
} as const;
type ThemeTokens = (typeof themes)[ThemeMode];
const ThemeContext = createContext<{ mode: ThemeMode; tokens: ThemeTokens; toggleMode: () => void }>({ mode: "light", tokens: themes.light, toggleMode: () => {} });
export function ThemeProvider({ children }: PropsWithChildren) { const system = useColorScheme(); const [override, setOverride] = useState<ThemeMode | null>(null); const mode = override ?? (system === "dark" ? "dark" : "light"); const value = useMemo(() => ({ mode, tokens: themes[mode], toggleMode: () => setOverride((current) => (current ?? mode) === "dark" ? "light" : "dark") }), [mode]); return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>; }
export function useTheme() { return useContext(ThemeContext); }
