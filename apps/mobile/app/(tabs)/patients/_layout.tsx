import { Stack } from "expo-router";
import { useTheme } from "../../../lib/theme";

export default function PatientsStackLayout() {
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
      <Stack.Screen name="index" options={{ title: "Bệnh nhân" }} />
      <Stack.Screen name="[id]" options={{ title: "Chi tiết bệnh nhân" }} />
    </Stack>
  );
}
