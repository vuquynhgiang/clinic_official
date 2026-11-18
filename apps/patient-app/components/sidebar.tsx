import { useEffect, useRef, useState } from "react";
import { Animated, Dimensions, Image, Modal, Pressable, ScrollView, Switch, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { AlarmClock, BellRing, Building2, ChevronDown, ChevronRight, ChevronUp, LogOut, Moon, Settings2, Users, UserRound, X, type LucideIcon } from "lucide-react-native";
import { confirmAction, notify } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatPhone, profileTitle } from "@/lib/format";
import { clearScheduled, nativeScheduler, requestPermission } from "@/lib/notifications";
import { loadSettings, saveSettings } from "@/lib/reminder-store";
import { syncReminders } from "@/lib/reminder-sync";
import { deviceStore } from "@/lib/storage";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";

const DRAWER_WIDTH = Math.min(Dimensions.get("window").width * 0.82, 340);

/** Menu trượt ra từ bên phải, cùng kiểu app TH Clinic: tài khoản, tùy chọn giao diện và đăng xuất. */
export function Sidebar({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors, dark, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const { phone, profiles, signOut, patient } = useSession();
  const [notifications, setNotifications] = useState(true);
  const [accountOpen, setAccountOpen] = useState(true);
  const [prefsOpen, setPrefsOpen] = useState(true);
  const [mounted, setMounted] = useState(visible);
  const translateX = useRef(new Animated.Value(DRAWER_WIDTH)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      void loadSettings(deviceStore).then((saved) => setNotifications(saved.notifications));
      Animated.timing(translateX, { toValue: 0, duration: 240, useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(translateX, { toValue: DRAWER_WIDTH, duration: 200, useNativeDriver: true }).start(({ finished }) => { if (finished) setMounted(false); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /** Bật/tắt thông báo hiện ra ngoài màn hình: bật thì xin quyền của hệ điều hành, tắt thì xóa mọi thông báo đã đặt. */
  async function toggleNotifications(on: boolean) {
    if (on && !(await requestPermission())) { notify("Chưa được phép gửi thông báo", "Hãy bật thông báo cho ứng dụng trong Cài đặt của điện thoại rồi thử lại."); return; }
    setNotifications(on);
    const saved = await loadSettings(deviceStore);
    await saveSettings(deviceStore, { ...saved, notifications: on });
    try { await syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler }); } catch { /* mất mạng: giữ lịch cũ, lần mở app sau sẽ tính lại */ }
  }

  const self = profiles.find((item) => item.relation === "SELF");
  const displayName = self && self.fullName.trim() ? profileTitle(self) : phone ? formatPhone(phone) : "TH Health";

  // Đợi menu đóng hẳn (hoạt ảnh 200ms rồi Modal gỡ xuống) mới điều hướng; chuyển trang khi Modal còn đang đóng có thể làm iOS giữ lại một lớp menu "ma" chặn mọi thao tác.
  function openRoute(go: () => void) { onClose(); setTimeout(go, 400); }

  async function logout() {
    if (!(await confirmAction("Đăng xuất?", "Bạn cần nhập mã OTP để đăng nhập lại.", "Đăng xuất"))) return;
    onClose();
    await clearScheduled();
    await signOut();
    router.replace("/login");
  }

  const GroupHeader = ({ Icon, title, open, onToggle }: { Icon: LucideIcon; title: string; open: boolean; onToggle: () => void }) => {
    const Chevron = open ? ChevronUp : ChevronDown;
    return (
      <TouchableOpacity activeOpacity={0.7} onPress={onToggle} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryTint }}><Icon size={16} color={colors.primary} /></View>
        <Text style={{ flex: 1, fontFamily: FONT.semibold, fontSize: 15, color: colors.text }}>{title}</Text>
        <Chevron size={18} color={colors.muted} />
      </TouchableOpacity>
    );
  };
  const Row = ({ Icon, label, onPress }: { Icon: LucideIcon; label: string; onPress: () => void }) => (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }}>
      <Icon size={18} color={colors.muted} />
      <Text style={{ flex: 1, fontFamily: FONT.regular, fontSize: 15, color: colors.text }}>{label}</Text>
      <ChevronRight size={18} color={colors.muted} />
    </TouchableOpacity>
  );
  const off = dark ? "#2B5960" : "#D5E5E7";

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }} onPress={onClose} accessibilityLabel="Đóng menu" />
        <Animated.View style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: DRAWER_WIDTH, transform: [{ translateX }], backgroundColor: colors.surface, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingBottom: 12 }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
                <Image source={require("../assets/logo/logo-mark.png")} style={{ width: 36, height: 36 }} resizeMode="contain" accessibilityLabel="TH Health" />
              </View>
              <Text style={{ flex: 1, fontFamily: FONT.bold, fontSize: 16, color: colors.text }} numberOfLines={1}>{displayName}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Đóng"><X size={22} color={colors.muted} /></TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1, paddingHorizontal: 20 }} showsVerticalScrollIndicator={false}>
            <GroupHeader Icon={UserRound} title="Tài khoản" open={accountOpen} onToggle={() => setAccountOpen((value) => !value)} />
            {accountOpen ? (
              <View style={{ paddingLeft: 12, paddingBottom: 8 }}>
                <Row Icon={Users} label="Quản lý hồ sơ" onPress={() => openRoute(() => router.push("/profiles"))} />
                <Row Icon={Building2} label="Quản lý đơn vị" onPress={() => openRoute(() => router.push("/clinics"))} />
              </View>
            ) : null}
            <GroupHeader Icon={Settings2} title="Cài đặt" open={prefsOpen} onToggle={() => setPrefsOpen((value) => !value)} />
            {prefsOpen ? (
              <View style={{ paddingLeft: 12, paddingBottom: 8 }}>
                <Row Icon={AlarmClock} label="Hẹn giờ" onPress={() => openRoute(() => router.push("/reminders"))} />
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }}>
                  <Moon size={18} color={colors.muted} />
                  <Text style={{ flex: 1, fontFamily: FONT.regular, fontSize: 15, color: colors.text }}>Chế độ tối</Text>
                  <Switch value={dark} onValueChange={(on) => setPreference(on ? "dark" : "light")} trackColor={{ false: off, true: colors.primary }} thumbColor="#FFFFFF" ios_backgroundColor={off} accessibilityLabel="Chế độ tối" />
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }}>
                  <BellRing size={18} color={colors.muted} />
                  <Text style={{ flex: 1, fontFamily: FONT.regular, fontSize: 15, color: colors.text }}>Thông báo</Text>
                  <Switch value={notifications} onValueChange={(on) => void toggleNotifications(on)} trackColor={{ false: off, true: colors.primary }} thumbColor="#FFFFFF" ios_backgroundColor={off} accessibilityLabel="Thông báo" />
                </View>
              </View>
            ) : null}
          </ScrollView>

          <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
            <TouchableOpacity activeOpacity={0.8} onPress={() => void logout()} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24, backgroundColor: colors.dangerTint }}>
              <LogOut size={18} color={colors.danger} />
              <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: colors.danger }}>Đăng xuất</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
