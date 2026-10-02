import { createContext, useContext, useMemo, type PropsWithChildren } from "react";
import { useColorScheme } from "react-native";

export type ThemeMode = "light" | "dark";
export const themes = {
  light: { background: "#F4F8F5", surface: "#FFFFFF", text: "#1B3A3F", muted: "#5B7C77", border: "#CDE0C9", inputBorder: "#A9C7BC", primary: "#0D9488", dangerSurface: "#FDECEC", danger: "#B42318", successSurface: "#E7F5EE", success: "#1F8A55", code: "#3D7A86", buttonText: "#FFFFFF" },
  dark: { background: "#0F1E1C", surface: "#16302C", text: "#EAF3EF", muted: "#8FB0A8", border: "#25453F", inputBorder: "#33574F", primary: "#2DD4BF", dangerSurface: "#3a1d20", danger: "#f97066", successSurface: "#123524", success: "#6ce9a6", code: "#8FD6C4", buttonText: "#0F1E1C" },
} as const;
type ThemeTokens = (typeof themes)[ThemeMode];
const ThemeContext = createContext<{ mode: ThemeMode; tokens: ThemeTokens }>({ mode: "light", tokens: themes.light });
export function ThemeProvider({ children }: PropsWithChildren) { const system = useColorScheme(); const mode: ThemeMode = system === "dark" ? "dark" : "light"; const value = useMemo(() => ({ mode, tokens: themes[mode] }), [mode]); return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>; }
export function useTheme() { return useContext(ThemeContext); }
