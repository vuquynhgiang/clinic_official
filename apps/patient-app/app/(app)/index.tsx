import { useCallback, useRef } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { AlarmClock, Building2, CalendarClock, ClipboardList, FileText, Pill, UserRoundCheck, UserRoundPen, type LucideIcon } from "lucide-react-native";
import { BarChart } from "@/components/bar-chart";
import { GroupTitle, CounterStrip } from "@/components/flat-ui";
import { TAB_BAR_CLEARANCE } from "@/components/floating-tab-bar";
import { HomeBanner } from "@/components/home-banner";
import { ProgressSteps, PromptCard } from "@/components/prompt-card";
import { Hint, Loading } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatDate, formatTime } from "@/lib/format";
import { profileSteps } from "@/lib/home";
import { useOverview } from "@/lib/overview";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";

/** Home dựng giống Home của app TH Clinic: banner chào, dải thẻ chỉ số, lối tắt, rồi các nhóm uống thuốc hôm nay, tái khám sắp tới, toa gần nhất và biểu đồ lần khám. */
export default function Home() {
  const { colors } = useTheme();
  const { profile } = useSession();
  const { data, error, loading, refreshing, reload } = useOverview();
  // Quay lại từ màn xác nhận hoặc màn toa thì làm mới (mà không nhấp nháy).
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { if (focused.current) void reload("refresh"); else focused.current = true; }, [reload]));

  const name = profile?.fullName.trim() ?? "";
  const tint = `${colors.primary}1F`;
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border };
  const quick: Array<{ key: string; label: string; Icon: LucideIcon; go: () => void }> = [
    { key: "records", label: "Hồ sơ bệnh", Icon: FileText, go: () => router.navigate("/(app)/records") },
    { key: "rx", label: "Toa thuốc", Icon: Pill, go: () => router.navigate("/(app)/prescriptions") },
    { key: "timer", label: "Hẹn giờ", Icon: AlarmClock, go: () => router.push("/reminders") },
    { key: "clinics", label: "Đơn vị", Icon: Building2, go: () => router.push("/clinics") },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE }} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload("refresh")} tintColor={colors.primary} />}>
        <HomeBanner name={name} />
        <View style={{ paddingHorizontal: 16, gap: 4 }}>
          <CounterStrip counters={[
            { key: "today", Icon: Pill, label: "Uống thuốc", value: data ? data.today.length : "—", color: colors.primary, onPress: () => router.navigate("/(app)/prescriptions") },
            { key: "revisit", Icon: CalendarClock, label: "Tái khám", value: data ? data.revisits.length : "—", color: colors.warning },
            { key: "rx", Icon: ClipboardList, label: "Toa thuốc", value: data ? data.totalPrescriptions : "—", color: colors.primaryDark, onPress: () => router.navigate("/(app)/prescriptions") },
            { key: "visits", Icon: FileText, label: "Lần khám", value: data ? data.totalVisits : "—", color: colors.muted, onPress: () => router.navigate("/(app)/records") },
          ]} />
          {error ? <Hint tone="danger">{error}</Hint> : null}

          <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 16, paddingBottom: 4 }}>
            {quick.map(({ key, label, Icon, go }) => (
              <Pressable key={key} onPress={go} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 6, opacity: pressed ? 0.85 : 1 })}>
                <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: tint }}><Icon size={22} color={colors.primary} /></View>
                <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.text }}>{label}</Text>
              </Pressable>
            ))}
          </View>

          {profile && !profileSteps(profile).complete ? (
            <PromptCard Icon={UserRoundPen} title={profile.relation === "SELF" ? "Hoàn thiện hồ sơ của bạn" : "Hoàn thiện hồ sơ người thân"} description="Có đủ họ tên, ngày sinh và giới tính, phòng khám sẽ nhận ra bạn nhanh hơn." actionLabel="Hoàn thiện hồ sơ" onAction={() => router.push({ pathname: "/profile-form", params: { id: profile.id } })}>
              <ProgressSteps steps={profileSteps(profile).steps} done={profileSteps(profile).done} />
            </PromptCard>
          ) : null}
          {data && data.candidates.length > 0 ? (
            <PromptCard Icon={UserRoundCheck} title={`Có ${data.candidates.length} hồ sơ khám trùng số điện thoại của bạn`} description="Xác nhận hồ sơ nào là của bạn hoặc người thân để xem lịch sử khám và toa thuốc." actionLabel="Xem và xác nhận" onAction={() => router.push("/link")} />
          ) : null}
          {loading && !data ? <Loading /> : null}

          {data ? (
            <>
              <GroupTitle title={`Uống thuốc hôm nay (${data.today.length})`} />
              {data.today.length === 0 ? <Text style={{ fontSize: 13, paddingVertical: 6, fontFamily: FONT.regular, color: colors.muted }}>{!data.medicationOn ? "Nhắc uống thuốc đang tắt (menu, Cài đặt, Hẹn giờ và Thông báo)." : data.anyEnabled ? "Không còn lần uống thuốc nào trong hôm nay." : "Bạn chưa bật nhắc uống thuốc. Mở một toa thuốc để bật nhắc."}</Text> : null}
              {data.today.map((notice) => (
                <View key={notice.id} style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }, divider]}>
                  <View style={{ minWidth: 56, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, backgroundColor: tint }}>
                    <Text style={{ fontSize: 15, fontFamily: FONT.mono, color: colors.primaryDark }}>{formatTime(notice.at)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{notice.title.replace("Đến giờ uống thuốc ", "Uống thuốc ")}</Text>
                    <Text numberOfLines={2} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted, marginTop: 2 }}>{notice.body}</Text>
                  </View>
                </View>
              ))}

              <GroupTitle title={`Lịch hẹn tái khám sắp tới (${data.revisits.length})`} />
              {data.revisits.length === 0 ? <Text style={{ fontSize: 13, paddingVertical: 6, fontFamily: FONT.regular, color: colors.muted }}>Chưa có lịch hẹn tái khám.</Text> : null}
              {data.revisits.slice(0, 5).map((item) => {
                const [, month, day] = item.date.split("-");
                return (
                  <View key={item.id} style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }, divider]}>
                    <View style={{ width: 48, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.warning}22` }}>
                      <Text style={{ fontSize: 18, fontFamily: FONT.bold, color: colors.warning }}>{day}</Text>
                      <Text style={{ fontSize: 10, fontFamily: FONT.semibold, color: colors.warning }}>thg {Number(month)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{item.clinicName ?? "Phòng khám"}</Text>
                      <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted, marginTop: 2 }}>{item.label}</Text>
                    </View>
                  </View>
                );
              })}

              <GroupTitle title="Toa thuốc gần nhất" />
              {data.latest ? (
                <Pressable onPress={() => router.push({ pathname: "/prescription/[id]", params: { id: data.latest!.id } })} accessibilityRole="button" accessibilityLabel="Xem toa thuốc gần nhất" style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, opacity: pressed ? 0.85 : 1 }, divider]}>
                  <View style={{ width: 48, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: tint }}>
                    <Text style={{ fontSize: 18, fontFamily: FONT.bold, color: colors.primary }}>{data.latest.date.split("-")[2]}</Text>
                    <Text style={{ fontSize: 10, fontFamily: FONT.semibold, color: colors.primary }}>thg {Number(data.latest.date.split("-")[1])}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>Toa ngày {formatDate(data.latest.date)}</Text>
                    <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted, marginTop: 2 }}>{data.latest.count} loại thuốc{data.latest.clinicName ? ` · ${data.latest.clinicName}` : ""}</Text>
                  </View>
                </Pressable>
              ) : <Text style={{ fontSize: 13, paddingVertical: 6, fontFamily: FONT.regular, color: colors.muted }}>Chưa có toa thuốc.</Text>}

              <GroupTitle title="Lần khám 6 tháng qua" />
              <View style={{ paddingTop: 8, paddingBottom: 4 }}><BarChart data={data.visitsByMonth} color={colors.primary} /></View>
            </>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}
