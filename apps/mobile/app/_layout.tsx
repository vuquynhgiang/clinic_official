import { useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { Stack } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "../lib/theme";
import { bootstrapSession, restoreApiBase } from "../lib/api";
import { Splash } from "../components/shared/splash";

const SPLASH_MIN_MS = 1400; // thời gian tối thiểu hiện màn mở đầu

const queryClient = new QueryClient();
export default function RootLayout() {
  const appState = useRef(AppState.currentState);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), SPLASH_MIN_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    void restoreApiBase().then(bootstrapSession).finally(() => setBootstrapped(true));
    const subscription = AppState.addEventListener("change", (next: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && next === "active") void bootstrapSession();
      appState.current = next;
    });
    return () => subscription.remove();
  }, []);

  // accessToken chỉ khôi phục được sau bootstrapSession(); render Stack trước
  // lúc đó khiến <Image> ở các màn hình đầu tiên fetch kèm header rỗng và
  // không tự retry (xem bootstrapSession trong lib/api.ts).
  if (!bootstrapped || !splashDone) return <Splash />;

  return <QueryClientProvider client={queryClient}><ThemeProvider><Stack screenOptions={{ headerShown: false }} /></ThemeProvider></QueryClientProvider>;
}
