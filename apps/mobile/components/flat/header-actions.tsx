import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Bell } from "lucide-react-native";
import { loadRevisitSchedule, notifiable } from "../../lib/revisit-schedule";
import { LogoMark } from "../shared/logo-mark";
import { Sidebar } from "../shared/sidebar";
import { NotificationSheet } from "../shared/notification-sheet";
import { useFlatColors } from "./flat-ui";

/** Chuông (số nhắc hẹn chưa xử lý) và nút menu mở drawer bên phải. */
export function HeaderActions({ showMenu = true }: { showMenu?: boolean }) {
  const c = useFlatColors();
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [badgeCount, setBadgeCount] = useState(0);

  useEffect(() => {
    loadRevisitSchedule().then((schedule) => { const n = notifiable(schedule); setBadgeCount(n.overdue.length + n.upcoming.length); }).catch(() => {});
  }, []);

  return (
    <View style={styles.row}>
      <Pressable onPress={() => setNotifVisible(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Thông báo">
        <Bell size={24} color={c.accent} />
        {badgeCount > 0 ? (
          <View style={[styles.badge, { backgroundColor: c.danger }]}>
            <Text style={styles.badgeText}>{badgeCount > 99 ? "99+" : badgeCount}</Text>
          </View>
        ) : null}
      </Pressable>
      {showMenu ? (
        <Pressable onPress={() => setSidebarVisible(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Mở menu">
          <LogoMark width={34} />
        </Pressable>
      ) : null}
      <Sidebar visible={sidebarVisible} onClose={() => setSidebarVisible(false)} />
      <NotificationSheet visible={notifVisible} onClose={() => setNotifVisible(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 16 },
  badge: { position: "absolute", top: -6, right: -8, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
});
