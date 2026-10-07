import { View } from "react-native";
import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTheme } from "../../lib/theme";
import { AppHeader } from "../../components/shared/app-header";
import { CustomTabBar } from "../../components/shared/custom-tab-bar";

export default function TabsLayout() {
  const { tokens, mode } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <AppHeader />
      <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <CustomTabBar {...props} />}>
        <Tabs.Screen name="patients" options={{ title: "Bệnh nhân" }} />
        <Tabs.Screen name="inventory" options={{ title: "Tồn kho" }} />
        <Tabs.Screen name="index" options={{ title: "Dashboard" }} />
        <Tabs.Screen name="reminders" options={{ title: "Nhắc hẹn" }} />
        <Tabs.Screen name="profile" options={{ title: "Cá nhân" }} />
        <Tabs.Screen name="medicines" options={{ title: "Thuốc", href: null }} />
      </Tabs>
    </View>
  );
}
