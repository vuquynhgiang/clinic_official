import { Modal, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Bell, CalendarClock, FileCheck2, Pill, UserRoundCheck, X } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import { formatDate, formatTime } from "@/lib/format";
import { notificationCount, useOverview } from "@/lib/overview";
import { useTheme } from "@/lib/theme";

/** Màn thông báo: hồ sơ chờ xác nhận, phiếu khám mới, các buổi uống thuốc hôm nay chưa uống và lịch tái khám sắp tới. */
export function NotificationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const { data, error, refreshing, reload } = useOverview();
  const total = notificationCount(data);

  function open(go: () => void) {
    onClose();
    // Đợi popup đóng xong rồi mới điều hướng (iOS không chuyển trang khi Modal đang đóng).
    setTimeout(go, 350);
  }

  const group = (title: string) => <Text style={{ fontFamily: FONT.semibold, fontSize: 11, letterSpacing: 0.4, textTransform: "uppercase", color: colors.muted, marginTop: 16, marginBottom: 4 }}>{title}</Text>;
  const row = (key: string, Icon: typeof Bell, tint: string, title: string, desc: string, onPress?: () => void, tag?: string) => (
    <Pressable key={key} disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? "button" : undefined} style={({ pressed }) => ({ flexDirection: "row", gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: `${tint}22` }}><Icon size={20} color={tint} /></View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, fontFamily: FONT.semibold, fontSize: 14, color: colors.text }} numberOfLines={1}>{title}</Text>
          {tag ? <Text style={{ fontFamily: FONT.semibold, fontSize: 12, color: tint }}>{tag}</Text> : null}
        </View>
        <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: colors.muted, marginTop: 2 }} numberOfLines={2}>{desc}</Text>
      </View>
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryTint }}><Bell size={18} color={colors.primary} /></View>
          <Text style={{ flex: 1, fontFamily: FONT.bold, fontSize: 22, color: colors.text, letterSpacing: -0.4 }}>Thông báo</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Đóng"><X size={22} color={colors.muted} /></Pressable>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload("refresh")} tintColor={colors.primary} />}>
          {error && !data ? (
            <Pressable onPress={() => void reload("refresh")} accessibilityRole="button" style={{ alignItems: "center", paddingVertical: 64 }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 16, color: colors.danger }}>Không tải được thông báo</Text>
              <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: colors.muted, marginTop: 4 }}>Bấm để thử lại.</Text>
            </Pressable>
          ) : total === 0 ? (
            <View style={{ alignItems: "center", paddingVertical: 64 }}>
              <Text style={{ fontFamily: FONT.semibold, fontSize: 16, color: colors.text }}>Không có thông báo</Text>
              <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: colors.muted, marginTop: 4, textAlign: "center" }}>Các lần uống thuốc, lịch tái khám và hồ sơ cần xác nhận sẽ hiện ở đây.</Text>
            </View>
          ) : (
            <>
              {data && data.candidates.length > 0 ? <>{group("Hồ sơ chờ xác nhận")}{row("link", UserRoundCheck, colors.primary, `Có ${data.candidates.length} hồ sơ khám trùng số điện thoại của bạn`, "Xác nhận hồ sơ nào là của bạn hoặc người thân để xem lịch sử khám và toa thuốc.", () => open(() => router.push("/link")))}</> : null}
              {data && data.newVisits.length > 0 ? <>{group("Phiếu khám mới")}{data.newVisits.map((visit) => row(`visit:${visit.id}`, FileCheck2, colors.primary, `Phiếu khám${visit.visitCode ? ` ${visit.visitCode}` : ""} đã hoàn thành`, `${visit.clinicName ?? "Phòng khám"}. Bấm để xem kết quả và toa thuốc.`, () => open(() => router.push({ pathname: "/visit/[id]", params: { id: visit.id } })), formatDate(visit.visitDate)))}</> : null}
              {data && data.today.some((dose) => !data.taken.has(dose.id)) ? <>{group("Uống thuốc hôm nay")}{data.today.filter((dose) => !data.taken.has(dose.id)).map((notice) => row(notice.id, Pill, colors.primary, notice.title.replace("Đến giờ uống thuốc ", "Uống thuốc "), notice.body, undefined, formatTime(notice.at)))}</> : null}
              {data?.revisit && data.revisit.daysLeft <= 3 ? <>{group("Tái khám sắp tới")}{row("revisit", CalendarClock, colors.warning, data.revisit.label, data.revisit.clinicName ?? "Lịch hẹn tái khám", undefined)}</> : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
