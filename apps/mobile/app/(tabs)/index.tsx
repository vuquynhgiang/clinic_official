import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowDownToLine, ArrowUpFromLine, Boxes, CalendarCheck, CircleAlert, CircleCheck, ClipboardList, Clock, Package, Pill, TrendingUp, Users, Wallet, type LucideIcon } from "lucide-react-native";
import { router } from "expo-router";
import { useFlatColors, GroupTitle } from "../../components/flat/flat-ui";
import { CounterStrip, type HeaderCounter } from "../../components/flat/flat-tab-header";
import { HomeBanner } from "../../components/flat/home-banner";
import { listMedicines } from "../../lib/medicines-api";
import { getStockOptions, getInventoryAlerts, listDocuments, listReceipts, normalizeDocument } from "../../lib/inventory-documents-api";
import { listRecentVisits } from "../../lib/visits-api";
import { getRevisitReminders } from "../../lib/reminders-api";
import { listPatients } from "../../lib/patients-api";
import { getDisplayName } from "../../lib/auth";
import { formatDateOnly, lastNDaysUtc } from "../../lib/dates";
import { GroupedBarChart, type BarDatum } from "../../components/shared/grouped-bar-chart";

async function loadInventoryValue(): Promise<number> {
  const qtyByMedicine = new Map<string, number>();
  let page = 1;
  let totalPages = 1;
  do {
    const result = await getStockOptions({ page, pageSize: 100 });
    for (const row of result.items) qtyByMedicine.set(row.medicineId, (qtyByMedicine.get(row.medicineId) ?? 0) + row.qtyOnHand);
    totalPages = result.totalPages;
    page += 1;
  } while (page <= totalPages);

  const priceByMedicine = new Map<string, number>();
  let mPage = 1;
  let mTotalPages = 1;
  do {
    const result = await listMedicines({ active: "all", page: mPage, pageSize: 100 });
    for (const medicine of result.items) priceByMedicine.set(medicine.id, medicine.purchasePrice);
    mTotalPages = result.totalPages;
    mPage += 1;
  } while (mPage <= mTotalPages);

  let total = 0;
  for (const [medicineId, qty] of qtyByMedicine) total += qty * (priceByMedicine.get(medicineId) ?? 0);
  return total;
}

type UpcomingRevisit = { visitId: string; patientId: string; patientName: string; patientCode: string; revisitDate: string };

type DashboardData = {
  visitsToday: number;
  overdueCount: number;
  upcoming: UpcomingRevisit[];
  upcomingTotal: number;
  patientTotal: number;
  revenueToday: number;
  inventoryValue: number;
  profitToday: number;
  visitsByDay: BarDatum[];
  stockFlowByDay: BarDatum[];
  stockSufficient: number;
  stockLow: number;
  stockExpiring: number;
};

function upcomingRevisits(visits: Awaited<ReturnType<typeof listRecentVisits>>, clinicDate: string): { items: UpcomingRevisit[]; total: number } {
  const seen = new Set<string>(); // mỗi bệnh nhân chỉ lấy lịch hẹn gần nhất sắp tới
  const all = visits
    .filter((visit) => visit.status !== "CANCELLED" && visit.revisitDate && visit.revisitDate.slice(0, 10) >= clinicDate)
    .sort((a, b) => (a.revisitDate ?? "").localeCompare(b.revisitDate ?? ""))
    .filter((visit) => (seen.has(visit.patientId) ? false : (seen.add(visit.patientId), true)))
    .map((visit) => ({ visitId: visit.id, patientId: visit.patientId, patientName: visit.patient.fullName, patientCode: visit.patient.patientCode, revisitDate: (visit.revisitDate as string).slice(0, 10) }));
  return { items: all.slice(0, 10), total: all.length }; // danh sách hiện tối đa 10 dòng, số đếm là tổng thật
}

async function loadDashboard(): Promise<DashboardData> {
  // "Hôm nay" phải lấy từ backend (CLINIC_TIME_ZONE), không dùng ngày thiết bị — theo đúng
  // quy ước ngày nghiệp vụ ở AGENTS.md.
  const reminders = await getRevisitReminders();
  const clinicDate = reminders.clinicDate;
  const days = lastNDaysUtc(clinicDate, 7);
  const sinceIsoDate = days[0].iso;

  return Promise.all([
    listRecentVisits(sinceIsoDate),
    // Lịch tái khám sắp tới: mọi phiếu (trừ đã hủy) có ngày hẹn từ hôm nay trở đi — API nhắc hẹn chỉ báo trước 2 ngày nên không đủ.
    listRecentVisits(lastNDaysUtc(clinicDate, 120)[0].iso, 20),
    listReceipts(),
    listDocuments("DISPATCH", { pageSize: 50 }),
    getInventoryAlerts(),
    listMedicines({ active: "active", page: 1, pageSize: 1 }),
    loadInventoryValue(),
    listPatients({ page: 1, pageSize: 1 }),
  ]).then(([v, revisitSource, r, d, a, m, inventoryValue, patients]) => {
    // Doanh thu: tổng serviceFee + tiền toa thuốc của các lượt khám hôm nay — cùng công
    // thức "todayRevenue" website đang dùng ở Dashboard (src/app/(clinic)/page.tsx).
    const revenueToday = v.filter((visit) => visit.visitDate === clinicDate).reduce((sum, visit) => sum + visit.serviceFee + visit.prescription.totalAmount, 0);

    const visitCountByDate = new Map<string, number>();
    for (const visit of v) visitCountByDate.set(visit.visitDate, (visitCountByDate.get(visit.visitDate) ?? 0) + 1);
    const visitsByDay: BarDatum[] = days.map((day) => ({ label: day.label, values: { visits: visitCountByDate.get(day.iso) ?? 0 } }));

    const inCountByDate = new Map<string, number>();
    for (const receipt of r.items) {
      if (receipt.receiptDate >= sinceIsoDate) inCountByDate.set(receipt.receiptDate, (inCountByDate.get(receipt.receiptDate) ?? 0) + 1);
    }
    const outCountByDate = new Map<string, number>();
    for (const item of d.items) {
      const n = normalizeDocument("DISPATCH", item);
      if (n.date >= sinceIsoDate) outCountByDate.set(n.date, (outCountByDate.get(n.date) ?? 0) + 1);
    }
    const stockFlowByDay: BarDatum[] = days.map((day) => ({ label: day.label, values: { in: inCountByDate.get(day.iso) ?? 0, out: outCountByDate.get(day.iso) ?? 0 } }));

    const expiringCount = new Set(a.expiryAlerts.map((row) => row.medicineId)).size;
    const lowStockCount = a.lowStockAlerts.length;
    const alertedCount = new Set([...a.expiryAlerts.map((row) => row.medicineId), ...a.lowStockAlerts.map((row) => row.medicineId)]).size;
    const stockSufficient = Math.max(0, m.total - alertedCount);

    // Lợi nhuận = doanh thu hôm nay − chi phí tồn kho hiện có (theo định nghĩa chủ phòng
    // khám chốt), không phải lợi nhuận kế toán chuẩn (doanh thu − giá vốn hàng đã bán).
    const profitToday = revenueToday - inventoryValue;

    const visitsToday = v.filter((visit) => visit.visitDate === clinicDate).length;
    const revisits = upcomingRevisits(revisitSource, clinicDate);
    return { visitsToday, overdueCount: reminders.overdue.length, upcoming: revisits.items, upcomingTotal: revisits.total, patientTotal: patients.total, revenueToday, inventoryValue, profitToday, visitsByDay, stockFlowByDay, stockSufficient, stockLow: lowStockCount, stockExpiring: expiringCount };
  });
}

export default function DashboardScreen() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const flat = useFlatColors();

  const reload = () => { setLoadError(false); loadDashboard().then(setData).catch(() => setLoadError(true)); };
  useEffect(() => {
    reload();
    getDisplayName().then((name) => setDisplayName(name ?? "")).catch(() => {});
  }, []);

  const counters: HeaderCounter[] = [
    { key: "visits", Icon: CalendarCheck, label: "Lượt khám", value: data?.visitsToday ?? "—", color: flat.accent, onPress: () => router.push("/(tabs)/patients") },
    { key: "overdue", Icon: CircleAlert, label: "Quá hạn", value: data?.overdueCount ?? "—", color: "#DC2626", onPress: () => router.push("/(tabs)/reminders") },
    { key: "upcoming", Icon: ClipboardList, label: "Sắp hẹn", value: data?.upcomingTotal ?? "—", color: "#D97706", onPress: () => router.push("/(tabs)/reminders") },
    { key: "patients", Icon: Users, label: "Bệnh nhân", value: data?.patientTotal ?? "—", color: flat.purple, onPress: () => router.push("/(tabs)/patients") },
  ];
  const quick: { key: string; label: string; Icon: LucideIcon; color: string; onPress: () => void }[] = [
    { key: "medicine", label: "Thêm thuốc", Icon: Pill, color: flat.accent, onPress: () => router.push({ pathname: "/(tabs)/medicines", params: { openCreate: "1" } }) },
    { key: "receipt", label: "Nhập kho", Icon: ArrowDownToLine, color: flat.accent, onPress: () => router.push("/(tabs)/inventory/receipts") },
    { key: "dispatch", label: "Xuất kho", Icon: ArrowUpFromLine, color: "#DC2626", onPress: () => router.push("/(tabs)/inventory/dispatch") },
    { key: "stock", label: "Tồn kho", Icon: Package, color: flat.teal, onPress: () => router.push("/(tabs)/inventory/stock") },
  ];
  const money: { key: string; label: string; value: number | undefined; Icon: LucideIcon; color: string }[] = [
    { key: "revenue", label: "Doanh thu hôm nay", value: data?.revenueToday, Icon: Wallet, color: flat.accent },
    { key: "profit", label: "Lợi nhuận hôm nay", value: data?.profitToday, Icon: TrendingUp, color: "#16A34A" },
    { key: "cost", label: "Chi phí tồn kho", value: data?.inventoryValue, Icon: Boxes, color: flat.purple },
  ];
  const stockAlerts: { key: string; label: string; value: number | undefined; Icon: LucideIcon; color: string }[] = [
    { key: "ok", label: "Đủ tồn", value: data?.stockSufficient, Icon: CircleCheck, color: "#16A34A" },
    { key: "low", label: "Cần bổ sung", value: data?.stockLow, Icon: CircleAlert, color: "#DC2626" },
    { key: "expiry", label: "Sắp hết hạn", value: data?.stockExpiring, Icon: Clock, color: "#D97706" },
  ];

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.safe, { backgroundColor: flat.background }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <HomeBanner name={displayName} />
        <View style={styles.body}>
          <CounterStrip counters={counters} />
          {loadError && !data ? (
            <Pressable onPress={reload} accessibilityRole="button" style={[styles.errorBox, { backgroundColor: flat.isDark ? "#DC262633" : "#FEE2E2" }]}>
              <Text style={{ color: flat.danger, fontWeight: "700" }}>Không tải được số liệu. Bấm để thử lại.</Text>
            </Pressable>
          ) : null}

          <View style={styles.quickRow}>
            {quick.map(({ key, label, Icon, color, onPress }) => (
              <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.quickItem, pressed && styles.pressed]}>
                <View style={[styles.quickIcon, { backgroundColor: `${color}22` }]}><Icon size={22} color={color} /></View>
                <Text style={[styles.quickLabel, { color: flat.text }]} numberOfLines={1}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <GroupTitle title={`Lịch hẹn tái khám sắp tới (${data?.upcomingTotal ?? 0})`} />
          {data && data.upcoming.length === 0 ? <Text style={[styles.emptyText, { color: flat.label }]}>Không có lịch hẹn sắp tới.</Text> : null}
          {data?.upcoming.map((item) => {
            const [, month, day] = item.revisitDate.split("-");
            return (
              <Pressable key={item.visitId} onPress={() => router.push(`/(tabs)/patients/${item.patientId}`)} style={({ pressed }) => [styles.scheduleRow, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
                <View style={[styles.dateBadge, { backgroundColor: `${flat.warning}22` }]}>
                  <Text style={[styles.dateDay, { color: flat.warning }]}>{day}</Text>
                  <Text style={[styles.dateMonth, { color: flat.warning }]}>thg {Number(month)}</Text>
                </View>
                <View style={styles.flex1}>
                  <Text style={[styles.scheduleName, { color: flat.text }]} numberOfLines={1}>{item.patientName}</Text>
                  <Text style={[styles.scheduleMeta, { color: flat.label }]}>{item.patientCode} · Hẹn ngày {formatDateOnly(item.revisitDate)}</Text>
                </View>
              </Pressable>
            );
          })}

          <GroupTitle title="Tài chính hôm nay" />
          {money.map(({ key, label, value, Icon, color }) => (
            <View key={key} style={[styles.rowItem, { borderBottomColor: flat.line }]}>
              <View style={[styles.rowIcon, { backgroundColor: `${color}22` }]}><Icon size={18} color={color} /></View>
              <Text style={[styles.rowLabel, { color: flat.label }]}>{label}</Text>
              <Text style={[styles.rowValue, { color: value !== undefined && value < 0 ? "#DC2626" : flat.text }]}>{value === undefined ? "—" : `${value.toLocaleString("vi-VN")} đ`}</Text>
            </View>
          ))}

          <GroupTitle title="Cảnh báo tồn kho" />
          {stockAlerts.map(({ key, label, value, Icon, color }) => (
            <Pressable key={key} onPress={() => router.push("/(tabs)/inventory/stock")} accessibilityRole="button" style={({ pressed }) => [styles.rowItem, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
              <View style={[styles.rowIcon, { backgroundColor: `${color}22` }]}><Icon size={18} color={color} /></View>
              <Text style={[styles.rowLabel, { color: flat.label }]}>{label}</Text>
              <Text style={[styles.rowValue, { color }]}>{value === undefined ? "—" : `${value} loại`}</Text>
            </Pressable>
          ))}

          {data === null ? (loadError ? null : <ActivityIndicator color={flat.accent} style={styles.loader} />) : (
            <>
              <GroupTitle title="Lượt khám 7 ngày qua" />
              <View style={styles.chartBox}>
                <GroupedBarChart series={[{ key: "visits", label: "Lượt khám", color: flat.accent }]} data={data.visitsByDay} />
              </View>

              <GroupTitle title="Nhập / Xuất kho 7 ngày qua" />
              <View style={styles.chartBox}>
                <GroupedBarChart
                  series={[
                    { key: "in", label: "Nhập kho", color: flat.accent },
                    { key: "out", label: "Xuất kho", color: "#DC2626" },
                  ]}
                  data={data.stockFlowByDay}
                />
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex1: { flex: 1 },
  content: { paddingBottom: 140 },
  body: { paddingHorizontal: 20, gap: 4 },
  pressed: { opacity: 0.85 },
  quickRow: { flexDirection: "row", justifyContent: "space-between", paddingTop: 16, paddingBottom: 4 },
  quickItem: { flex: 1, alignItems: "center", gap: 6 },
  quickIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  quickLabel: { fontSize: 12, fontWeight: "600" },
  emptyText: { fontSize: 13, paddingVertical: 6 },
  scheduleRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1 },
  dateBadge: { width: 48, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dateDay: { fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] },
  dateMonth: { fontSize: 10, fontWeight: "700" },
  scheduleName: { fontSize: 15, fontWeight: "700" },
  scheduleMeta: { fontSize: 12, marginTop: 2 },
  rowItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rowIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  rowLabel: { flex: 1, fontSize: 14 },
  rowValue: { fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  chartBox: { paddingTop: 8, paddingBottom: 4 },
  loader: { paddingVertical: 24 },
  errorBox: { borderRadius: 10, padding: 12, marginTop: 8 },
});
