import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAppFonts } from "@/lib/fonts";
import { OverviewProvider } from "@/lib/overview";
import { SessionProvider } from "@/lib/session";
import { ThemeProvider, useTheme } from "@/lib/theme";

function Shell() {
  const { dark, colors } = useTheme();
  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      {/* Thanh quay lại do từng màn tự vẽ (BackBar); vuốt từ mép trái hoặc vuốt ngang trên iOS để về màn trước. */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, gestureEnabled: true, fullScreenGestureEnabled: true }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="prescription/[id]" />
        <Stack.Screen name="prescription-qr" />
        <Stack.Screen name="link" />
        <Stack.Screen name="clinics" />
        <Stack.Screen name="reminders" />
        <Stack.Screen name="profiles" options={{ presentation: "modal" }} />
        <Stack.Screen name="profile-form" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [loaded, fontError] = useAppFonts();
  if (!loaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SessionProvider>
          <OverviewProvider><Shell /></OverviewProvider>
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
