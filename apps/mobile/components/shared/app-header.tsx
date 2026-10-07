import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import { useTheme } from "../../lib/theme";
import { getRevisitReminders } from "../../lib/reminders-api";
import { Sidebar } from "./sidebar";
import { NotificationSheet } from "./notification-sheet";

const ROOT_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/patients": "Bệnh nhân",
  "/inventory": "Quản lý kho",
  "/reminders": "Nhắc hẹn",
  "/profile": "Cá nhân",
  "/medicines": "Thuốc",
};

export function AppHeader() {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [badgeCount, setBadgeCount] = useState(0);

  useEffect(() => {
    getRevisitReminders()
      .then((result) => setBadgeCount(result.overdue.length + result.dueToday.length))
      .catch(() => {});
  }, []);

  const title = ROOT_TITLES[pathname];
  if (title === undefined) return null;

  return (
    <>
      <SafeAreaView edges={["top"]} style={{ backgroundColor: tokens.surface }}>
        <View style={[styles.row, { borderBottomColor: tokens.border }]}>
          <Pressable onPress={() => setSidebarVisible(true)} accessibilityRole="button" accessibilityLabel="Mở menu" hitSlop={8}>
            <Ionicons name="menu" size={26} color={tokens.text} />
          </Pressable>
          <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
          <Pressable onPress={() => setNotifVisible(true)} accessibilityRole="button" accessibilityLabel="Thông báo" hitSlop={8} style={styles.bellWrap}>
            <Ionicons name="notifications-outline" size={24} color={tokens.text} />
            {badgeCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: tokens.danger }]}>
                <Text style={styles.badgeText}>{badgeCount > 9 ? "9+" : badgeCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </SafeAreaView>
      <Sidebar visible={sidebarVisible} onClose={() => setSidebarVisible(false)} />
      <NotificationSheet visible={notifVisible} onClose={() => setNotifVisible(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, borderBottomWidth: 1 },
  title: { fontSize: 16, fontWeight: "700" },
  bellWrap: { position: "relative" },
  badge: { position: "absolute", top: -4, right: -6, minWidth: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  badgeText: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
});
