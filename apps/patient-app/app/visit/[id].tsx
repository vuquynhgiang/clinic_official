import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { GroupTitle } from "@/components/flat-ui";
import { Hint, Loading, Screen, Tag } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatDate, formatMoney } from "@/lib/format";
import { fetchAllTimeline } from "@/lib/records-fetch";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { useLoad } from "@/lib/use-load";

const TABS = [{ key: "exam", label: "Khám và kết luận" }, { key: "paraclinical", label: "Cận lâm sàng" }, { key: "rx", label: "Toa thuốc" }, { key: "cost", label: "Chi phí" }] as const;
type TabKey = (typeof TABS)[number]["key"];

/** Chi tiết một lần khám chia tab như phiếu khám trên web: Khám và kết luận, Cận lâm sàng, Toa thuốc, Chi phí. */
export default function VisitDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { patient, profile } = useSession();
  const { colors } = useTheme();
  const [tab, setTab] = useState<TabKey>("exam");
  const { data, error, loading } = useLoad(async () => {
    if (!profile) return null;
    const [visits, prescriptions] = await Promise.all([fetchAllTimeline(patient, profile.id, "VISIT"), fetchAllTimeline(patient, profile.id, "PRESCRIPTION")]);
    const visit = visits.find((item) => item.id === String(id));
    // Toa của phiếu khám khớp theo mã phiếu khám (cả hai sự kiện cùng mang mã này).
    return visit ? { visit, prescriptions: visit.payload.visitCode ? prescriptions.filter((item) => item.payload.visitCode === visit.payload.visitCode) : [] } : null;
  }, [id, profile?.id]);

  if (loading && !data) return <Screen title="Phiếu khám"><Loading /></Screen>;
  if (!data) return <Screen title="Phiếu khám"><Hint tone="danger">{error ?? "Không tìm thấy phiếu khám."}</Hint></Screen>;
  const { visit, prescriptions } = data;
  const p = visit.payload;
  const [, month, day] = p.visitDate.split("-");
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border };
  const body = (text: string) => <Text style={{ fontSize: 14, lineHeight: 21, fontFamily: FONT.regular, color: colors.text }}>{text}</Text>;
  const empty = (text: string) => <Text style={{ fontSize: 13, fontFamily: FONT.regular, color: colors.muted }}>{text}</Text>;
  const medicines = prescriptions.flatMap((item) => item.payload.lines.map((line) => ({ ...line, rxId: item.id })));
  const row = (label: string, value: string, strong = false) => (
    <View key={label} style={[{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 10 }, divider]}>
      <Text style={{ flex: 1, fontSize: 14, fontFamily: strong ? FONT.bold : FONT.regular, color: colors.text }}>{label}</Text>
      <Text style={{ fontSize: strong ? 16 : 14, fontFamily: strong ? FONT.bold : FONT.semibold, color: strong ? colors.primaryDark : colors.text }}>{value}</Text>
    </View>
  );

  return (
    <Screen title="Phiếu khám">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 56, height: 60, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.primary}1F` }}>
          <Text style={{ fontSize: 22, fontFamily: FONT.bold, color: colors.primary }}>{day}</Text>
          <Text style={{ fontSize: 11, fontFamily: FONT.semibold, color: colors.primary }}>thg {Number(month)}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 18, fontFamily: FONT.bold, color: colors.text }}>{p.visitCode ?? "Lần khám"}</Text>
            <Tag label="Đã hoàn thành" tone="primary" />
          </View>
          <Text numberOfLines={1} style={{ fontSize: 13, fontFamily: FONT.regular, color: colors.muted }}>{visit.clinicName ?? p.clinicName ?? "Phòng khám"}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{formatDate(p.visitDate)}{p.doctorName ? ` · ${p.doctorName}` : ""}</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 4, borderBottomWidth: 1, borderBottomColor: colors.border }} contentContainerStyle={{ gap: 12 }}>
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <Pressable key={item.key} onPress={() => setTab(item.key)} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label} hitSlop={6} style={{ paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: active ? colors.primary : "transparent", marginBottom: -1 }}>
              <Text style={{ fontSize: 13, fontFamily: active ? FONT.semibold : FONT.regular, color: active ? colors.primary : colors.text }}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {tab === "exam" ? (
        <>
          <GroupTitle title="Chẩn đoán" first />
          {p.diagnoses.length > 0 ? p.diagnoses.map((item) => <View key={item.icdCode} style={{ flexDirection: "row", gap: 10, paddingVertical: 2 }}><Text style={{ fontSize: 13, fontFamily: FONT.mono, color: colors.primaryDark }}>{item.icdCode}</Text><Text style={{ flex: 1, fontSize: 14, fontFamily: FONT.regular, color: colors.text }}>{item.icdName}</Text></View>) : null}
          {p.diagnosis ? body(p.diagnosis) : p.diagnoses.length === 0 ? empty("Chưa có chẩn đoán.") : null}

          <GroupTitle title="Kết luận" />
          {p.conclusion ? body(p.conclusion) : empty("Chưa có kết luận.")}
          {p.recommendation ? <><Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.muted, marginTop: 8 }}>Dặn dò</Text>{body(p.recommendation)}</> : null}
          {p.revisitDate ? <Text style={{ fontSize: 13, fontFamily: FONT.semibold, color: colors.warning, marginTop: 6 }}>Hẹn tái khám ngày {formatDate(p.revisitDate)}</Text> : null}
        </>
      ) : null}

      {tab === "paraclinical" ? (
        !p.paraclinical ? empty("Chưa có thông tin cận lâm sàng cho lần khám này.")
          : p.paraclinical.length === 0 ? empty("Lần khám này không có chỉ định cận lâm sàng.")
          : p.paraclinical.map((order, index) => (
            <View key={index} style={[{ gap: 3, paddingVertical: 12 }, divider]}>
              <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{order.name}</Text>
              {order.description ? <Text style={{ fontSize: 13, lineHeight: 19, fontFamily: FONT.regular, color: colors.muted }}>{order.description}</Text> : null}
              {order.result ? <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: FONT.regular, color: colors.text }}>Kết luận: {order.result}</Text> : null}
            </View>
          ))
      ) : null}

      {tab === "rx" ? (
        medicines.length === 0 ? empty("Lần khám này không có toa thuốc.") : medicines.map((line, index) => (
          <Pressable key={index} onPress={() => router.push({ pathname: "/prescription/[id]", params: { id: line.rxId } })} accessibilityRole="button" accessibilityLabel={`Xem toa thuốc, ${line.medicineName}`} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, opacity: pressed ? 0.85 : 1 }, divider]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{line.medicineName}</Text>
              <Text style={{ fontSize: 13, lineHeight: 19, fontFamily: FONT.regular, color: line.usage ? colors.text : colors.muted }}>{line.usage || "Chưa có hướng dẫn liều."}</Text>
            </View>
            <Text style={{ fontSize: 14, fontFamily: FONT.semibold, color: colors.primaryDark }}>{line.quantity.toLocaleString("vi-VN")} {line.unit.toLowerCase()}</Text>
            <ChevronRight size={18} color={colors.muted} />
          </Pressable>
        ))
      ) : null}

      {tab === "cost" ? (
        p.bill ? (
          <>
            {row("Phí khám", formatMoney(p.bill.serviceFee))}
            {(p.paraclinical ?? []).map((order, index) => row(order.name || `Cận lâm sàng ${index + 1}`, formatMoney(order.price)))}
            {p.bill.prescriptionAmount > 0 ? row("Tiền thuốc theo toa", formatMoney(p.bill.prescriptionAmount)) : null}
            {row("Tổng cộng", formatMoney(p.bill.total), true)}
            <Hint>Thuốc mua tại quầy dược của phòng khám được tính riêng, không nằm trong khoản này.</Hint>
          </>
        ) : empty("Chưa có thông tin chi phí cho lần khám này.")
      ) : null}
    </Screen>
  );
}
