import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, View, type AppStateStatus } from "react-native";
import { Stack } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "../lib/theme";
import { bootstrapSession } from "../lib/api";

const queryClient = new QueryClient();
export default function RootLayout() {
  const appState = useRef(AppState.currentState);
  const [bootstrapped, setBootstrapped] = useState(false);

  useEffect(() => {
    void bootstrapSession().finally(() => setBootstrapped(true));
    const subscription = AppState.addEventListener("change", (next: AppStateStatus) => {
      if (appState.current.match(/inactive|background/) && next === "active") void bootstrapSession();
      appState.current = next;
    });
    return () => subscription.remove();
  }, []);

  // accessToken chỉ khôi phục được sau bootstrapSession(); render Stack trước
  // lúc đó khiến <Image> ở các màn hình đầu tiên fetch kèm header rỗng và
  // không tự retry (xem bootstrapSession trong lib/api.ts).
  if (!bootstrapped) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator /></View>;

  return <QueryClientProvider client={queryClient}><ThemeProvider><Stack screenOptions={{ headerShown: false }} /></ThemeProvider></QueryClientProvider>;
}
