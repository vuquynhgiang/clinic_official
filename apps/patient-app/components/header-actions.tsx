import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { Bell } from "lucide-react-native";
import { NotificationSheet } from "@/components/notification-sheet";
import { Sidebar } from "@/components/sidebar";
import { FONT } from "@/lib/fonts";
import { notificationCount, useOverview } from "@/lib/overview";
import { useTheme } from "@/lib/theme";

/** Chuông thông báo (số mục chưa xem) và logo mở menu bên phải, đặt ở đầu mọi tab như app TH Clinic. */
export function HeaderActions() {
  const { colors } = useTheme();
  const { data } = useOverview();
  const [menu, setMenu] = useState(false);
  const [notices, setNotices] = useState(false);
  const count = notificationCount(data);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
      <Pressable onPress={() => setNotices(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={count > 0 ? `Thông báo, ${count} mục mới` : "Thông báo"}>
        <Bell size={24} color={colors.primary} />
        {count > 0 ? (
          <View style={{ position: "absolute", top: -6, right: -8, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: colors.danger }}>
            <Text style={{ color: "#FFFFFF", fontSize: 10, fontFamily: FONT.bold }}>{count > 99 ? "99+" : count}</Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable onPress={() => setMenu(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Mở menu">
        <Image source={require("../assets/logo/logo-mark.png")} style={{ width: 34, height: 34 }} resizeMode="contain" />
      </Pressable>
      <Sidebar visible={menu} onClose={() => setMenu(false)} />
      <NotificationSheet visible={notices} onClose={() => setNotices(false)} />
    </View>
  );
}
