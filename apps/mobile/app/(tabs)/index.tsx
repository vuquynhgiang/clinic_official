import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { listMedicines } from "../../lib/medicines-api";
import { getStockOptions, getInventoryAlerts, listDocuments, listReceipts, normalizeDocument } from "../../lib/inventory-documents-api";
import { listRecentVisits } from "../../lib/visits-api";
import { getRevisitReminders } from "../../lib/reminders-api";
import { lastNDaysUtc } from "../../lib/dates";
import { Card } from "../../components/ui/card";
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

type DashboardData = {
  revenueToday: number;
  inventoryValue: number;
  profitToday: number;
  visitsByDay: BarDatum[];
  stockFlowByDay: BarDatum[];
  stockSufficient: number;
  stockLow: number;
  stockExpiring: number;
};

async function loadDashboard(): Promise<DashboardData> {
  // "Hôm nay" phải lấy từ backend (CLINIC_TIME_ZONE), không dùng ngày thiết bị — theo đúng
  // quy ước ngày nghiệp vụ ở AGENTS.md.
  const reminders = await getRevisitReminders();
  const clinicDate = reminders.clinicDate;
  const days = lastNDaysUtc(clinicDate, 7);
  const sinceIsoDate = days[0].iso;

  return Promise.all([
    listRecentVisits(sinceIsoDate),
    listReceipts(),
    listDocuments("DISPATCH", { pageSize: 50 }),
    getInventoryAlerts(),
    listMedicines({ active: "active", page: 1, pageSize: 1 }),
    loadInventoryValue(),
  ]).then(([v, r, d, a, m, inventoryValue]) => {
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

    return { revenueToday, inventoryValue, profitToday, visitsByDay, stockFlowByDay, stockSufficient, stockLow: lowStockCount, stockExpiring: expiringCount };
  });
}

function StatCard({ label, value, tokens }: { label: string; value: string; tokens: ReturnType<typeof useTheme>["tokens"] }) {
  return (
    <Card style={styles.statCard}>
      <Text style={[styles.statLabel, { color: tokens.muted }]}>{label}</Text>
      <Text style={[styles.statValue, styles.tabularNums, { color: tokens.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </Card>
  );
}

export default function DashboardScreen() {
  const { tokens } = useTheme();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    loadDashboard().then(setData).catch(() => {});
  }, []);

  const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.statsRow}>
          <StatCard label="Doanh thu hôm nay" value={data ? money(data.revenueToday) : "—"} tokens={tokens} />
          <StatCard label="Lợi nhuận hôm nay" value={data ? money(data.profitToday) : "—"} tokens={tokens} />
        </View>
        <View style={styles.statsRow}>
          <StatCard label="Chi phí tồn kho" value={data ? money(data.inventoryValue) : "—"} tokens={tokens} />
        </View>

        <Text style={[styles.sectionTitle, { color: tokens.text }]}>Thao tác nhanh</Text>
        <Pressable
          onPress={() => router.push({ pathname: "/(tabs)/medicines", params: { openCreate: "1" } })}
          style={({ pressed }) => [styles.actionCard, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.actionCardPressed]}
        >
          <View style={[styles.actionIcon, { backgroundColor: `${tokens.primary}1A` }]}>
            <Ionicons name="add-circle-outline" size={24} color={tokens.primary} />
          </View>
          <Text style={[styles.actionText, { color: tokens.text }]}>Thêm thuốc mới</Text>
        </Pressable>

        {data === null ? (
          <ActivityIndicator color={tokens.primary} style={styles.loader} />
        ) : (
          <>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>Lượt khám 7 ngày qua</Text>
            <Card>
              <GroupedBarChart series={[{ key: "visits", label: "Lượt khám", color: tokens.primary }]} data={data.visitsByDay} />
            </Card>

            <Text style={[styles.sectionTitle, { color: tokens.text }]}>Nhập / Xuất kho 7 ngày qua</Text>
            <Card>
              <GroupedBarChart
                series={[
                  { key: "in", label: "Nhập kho", color: tokens.success },
                  { key: "out", label: "Xuất kho", color: tokens.danger },
                ]}
                data={data.stockFlowByDay}
              />
            </Card>

            <Text style={[styles.sectionTitle, { color: tokens.text }]}>Cảnh báo tồn kho</Text>
            <View style={styles.statsRow}>
              <StatCard label="Đủ tồn" value={`${data.stockSufficient} loại`} tokens={tokens} />
              <StatCard label="Cần bổ sung" value={`${data.stockLow} loại`} tokens={tokens} />
              <StatCard label="Sắp hết hạn" value={`${data.stockExpiring} loại`} tokens={tokens} />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingTop: 20, gap: 8, paddingBottom: 32 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, gap: 4 },
  statLabel: { fontSize: 11, fontWeight: "600" },
  statValue: { fontSize: 16, fontWeight: "700" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  sectionTitle: { fontSize: 14, fontWeight: "700", marginTop: 10, marginBottom: 4 },
  actionCard: {
    flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 16, padding: 14,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8, elevation: 1,
  },
  actionCardPressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  actionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  actionText: { fontSize: 15, fontWeight: "600" },
  loader: { paddingVertical: 24 },
});
