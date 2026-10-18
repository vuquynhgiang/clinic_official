import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Tabs } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTheme } from "../../lib/theme";
import { setClinicToday } from "../../lib/dates";
import { getRevisitReminders } from "../../lib/reminders-api";
import { CustomTabBar } from "../../components/shared/custom-tab-bar";

export default function TabsLayout() {
  const { tokens, mode } = useTheme();
  // Nạp ngày nghiệp vụ của phòng khám trước khi hiện các màn hình dùng "hôm nay" (lỗi mạng thì dùng ngày của máy).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    getRevisitReminders().then((result) => setClinicToday(result.clinicDate)).catch(() => {}).finally(() => setReady(true));
  }, []);
  if (!ready) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: tokens.background }}><ActivityIndicator color={tokens.primary} /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <Tabs screenOptions={{ headerShown: false, sceneStyle: { paddingBottom: 0, backgroundColor: tokens.background } }} tabBar={(props) => <CustomTabBar {...props} />}>
        <Tabs.Screen name="index" options={{ title: "Trang chủ" }} />
        <Tabs.Screen name="patients" options={{ title: "Bệnh nhân" }} />
        <Tabs.Screen name="reminders" options={{ title: "Lịch hẹn" }} />
        <Tabs.Screen name="inventory" options={{ title: "Kho" }} />
        <Tabs.Screen name="medicines" options={{ title: "Thuốc", href: null }} />
        <Tabs.Screen name="profile" options={{ title: "Tài khoản", href: null }} />
      </Tabs>
    </View>
  );
}
