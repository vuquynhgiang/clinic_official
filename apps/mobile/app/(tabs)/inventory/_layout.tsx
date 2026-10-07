import { Stack } from "expo-router";
import { useTheme } from "../../../lib/theme";

export default function InventoryStackLayout() {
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
      <Stack.Screen name="stock" options={{ title: "Tồn kho" }} />
      <Stack.Screen name="receipts" options={{ title: "Nhập kho" }} />
      <Stack.Screen name="count" options={{ title: "Kiểm kê" }} />
      <Stack.Screen name="transfers" options={{ title: "Chuyển kho" }} />
      <Stack.Screen name="dispatch" options={{ title: "Xuất kho" }} />
      <Stack.Screen name="activity" options={{ title: "Lịch sử hoạt động" }} />
    </Stack>
  );
}
