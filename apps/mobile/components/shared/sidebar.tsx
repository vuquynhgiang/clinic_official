import { useEffect, useRef, useState } from "react";
import { Alert, Animated, Dimensions, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ArrowLeftRight, ChevronDown, ChevronRight, ChevronUp, History, LogOut, Moon, Settings2, ShieldCheck, UserRound, X, type LucideIcon } from "lucide-react-native";
import { useTheme } from "../../lib/theme";
import { getDisplayName } from "../../lib/auth";
import { logoutMobile } from "../../lib/api";
import { hasSystemSession } from "../../lib/ecosystem-sso";
import { LogoMark } from "./logo-mark";

const DRAWER_WIDTH = Math.min(Dimensions.get("window").width * 0.82, 340);

function SwitchRow({ Icon, label, value, onValueChange }: { Icon: LucideIcon; label: string; value: boolean; onValueChange: (next: boolean) => void }) {
  const { tokens, mode } = useTheme();
  const off = mode === "dark" ? "#2B5960" : "#D5E5E7";
  return (
    <View style={styles.switchRow}>
      <Icon size={18} color={tokens.muted} />
      <Text style={[styles.switchLabel, { color: tokens.text }]}>{label}</Text>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ false: off, true: tokens.primary }} thumbColor="#FFFFFF" ios_backgroundColor={off} accessibilityLabel={label} />
    </View>
  );
}

function GroupHeader({ Icon, title, open, onToggle }: { Icon: LucideIcon; title: string; open?: boolean; onToggle?: () => void }) {
  const { tokens } = useTheme();
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onToggle} disabled={!onToggle} style={styles.groupHeader}>
      <View style={[styles.groupIcon, { backgroundColor: `${tokens.primary}22` }]}>
        <Icon size={16} color={tokens.primary} />
      </View>
      <Text style={[styles.groupTitle, { color: tokens.text }]}>{title}</Text>
      {onToggle ? <Chevron size={18} color={tokens.muted} /> : null}
    </TouchableOpacity>
  );
}

/** Menu bên phải (cổng từ homecare): tùy chọn giao diện, danh mục thuốc và đăng xuất. */
export function Sidebar({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { tokens, mode, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const [displayName, setDisplayName] = useState("");
  const [accountOpen, setAccountOpen] = useState(true);
  const [prefsOpen, setPrefsOpen] = useState(true);
  const [mounted, setMounted] = useState(visible);
  // Đăng nhập bằng tài khoản hệ thống còn phiên: cho đổi phòng khám mà không gõ lại mật khẩu.
  const [canSwitch, setCanSwitch] = useState(false);
  const translateX = useRef(new Animated.Value(DRAWER_WIDTH)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      getDisplayName().then((name) => setDisplayName(name ?? "")).catch(() => {});
      hasSystemSession().then(setCanSwitch).catch(() => setCanSwitch(false));
      Animated.timing(translateX, { toValue: 0, duration: 240, useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(translateX, { toValue: DRAWER_WIDTH, duration: 200, useNativeDriver: true }).start(({ finished }) => { if (finished) setMounted(false); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  function openRoute(route: string) {
    onClose();
    router.push(route as never);
  }

  function confirmLogout() {
    Alert.alert("Đăng xuất", "Bạn có chắc muốn đăng xuất khỏi tài khoản này?", [
      { text: "Hủy", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => { onClose(); void logoutMobile().catch(() => {}).finally(() => router.replace("/login")); } },
    ]);
  }


  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.flex}>
        <Pressable style={[styles.flex, styles.backdrop]} onPress={onClose} accessibilityLabel="Đóng menu" />
        <Animated.View style={[styles.panel, { width: DRAWER_WIDTH, transform: [{ translateX }], backgroundColor: tokens.surface, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.header}>
            <View style={styles.user}>
              <View style={styles.avatar}>
                <LogoMark width={28} />
              </View>
              <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{displayName || "Đang tải..."}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Đóng"><X size={22} color={tokens.muted} /></TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            <GroupHeader Icon={UserRound} title="Tài khoản" open={accountOpen} onToggle={() => setAccountOpen((value) => !value)} />
            {accountOpen ? (
              <View style={styles.groupBody}>
                {([
                  { key: "security", label: "Bảo mật & Mật khẩu", Icon: ShieldCheck, route: "/(tabs)/profile/change-password" },
                  { key: "activity", label: "Lịch sử hoạt động", Icon: History, route: "/(tabs)/inventory/activity" },
                ] as const).map(({ key, label, Icon, route }) => (
                  <TouchableOpacity key={key} activeOpacity={0.7} onPress={() => openRoute(route)} style={styles.switchRow} accessibilityRole="button">
                    <Icon size={18} color={tokens.muted} />
                    <Text style={[styles.switchLabel, { color: tokens.text }]}>{label}</Text>
                    <ChevronRight size={18} color={tokens.muted} />
                  </TouchableOpacity>
                ))}
                {canSwitch ? (
                  <TouchableOpacity activeOpacity={0.7} onPress={() => openRoute("/chon-don-vi")} style={styles.switchRow} accessibilityRole="button">
                    <ArrowLeftRight size={18} color={tokens.muted} />
                    <Text style={[styles.switchLabel, { color: tokens.text }]}>Đổi phòng khám</Text>
                    <ChevronRight size={18} color={tokens.muted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            <GroupHeader Icon={Settings2} title="Tùy chọn" open={prefsOpen} onToggle={() => setPrefsOpen((value) => !value)} />
            {prefsOpen ? (
              <View style={styles.groupBody}>
                <SwitchRow Icon={Moon} label="Chế độ tối" value={mode === "dark"} onValueChange={(on) => setPreference(on ? "dark" : "light")} />
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity activeOpacity={0.8} onPress={confirmLogout} style={[styles.logout, { backgroundColor: tokens.dangerSurface }]}>
              <LogOut size={18} color={tokens.danger} />
              <Text style={[styles.logoutText, { color: tokens.danger }]}>Đăng xuất</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { backgroundColor: "rgba(0,0,0,0.4)" },
  panel: { position: "absolute", right: 0, top: 0, bottom: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingBottom: 12 },
  user: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, fontSize: 16, fontWeight: "700" },
  scroll: { flex: 1, paddingHorizontal: 20 },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  groupIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  groupTitle: { flex: 1, fontSize: 15, fontWeight: "700" },
  groupBody: { paddingLeft: 12, paddingBottom: 8 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  switchLabel: { flex: 1, fontSize: 15 },
  footer: { paddingHorizontal: 20, paddingTop: 12 },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24 },
  logoutText: { fontSize: 15, fontWeight: "700" },
});
