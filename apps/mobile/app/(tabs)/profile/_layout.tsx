import { Stack } from "expo-router";
import { useTheme } from "../../../lib/theme";

export default function ProfileStackLayout() {
  const { tokens } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.text,
        headerShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        gestureEnabled: true,
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="change-password" options={{ title: "Bảo mật & Mật khẩu" }} />
    </Stack>
  );
}
