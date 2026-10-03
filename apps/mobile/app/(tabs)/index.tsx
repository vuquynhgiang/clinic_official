import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { listMedicines } from "../../lib/medicines-api";
import {
  documentKindLabel,
  getStockOptions,
  listDocuments,
  listReceipts,
  normalizeDocument,
  type DocumentKind,
} from "../../lib/inventory-documents-api";
import { Card } from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";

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

type ActivityKind = "RECEIPT" | DocumentKind;
type ActivityItem = { id: string; kind: ActivityKind; code: string; date: string; status: string };

const ACTIVITY_ICON: Record<ActivityKind, keyof typeof Ionicons.glyphMap> = {
  RECEIPT: "download-outline",
  DISPATCH: "log-out-outline",
  TRANSFER: "swap-horizontal-outline",
  COUNT: "checkmark-done-outline",
};
const ACTIVITY_LABEL: Record<ActivityKind, string> = { RECEIPT: "Nhập kho", DISPATCH: documentKindLabel("DISPATCH"), TRANSFER: documentKindLabel("TRANSFER"), COUNT: documentKindLabel("COUNT") };
const STATUS_LABEL: Record<string, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã đóng", CANCELLED: "Đã hủy" };

function statusTone(status: string): "neutral" | "success" | "danger" {
  if (status === "CONFIRMED") return "success";
  if (status === "CLOSED" || status === "CANCELLED") return "danger";
  return "neutral";
}

async function loadRecentActivity(): Promise<ActivityItem[]> {
  const [receipts, counts, transfers, dispatches] = await Promise.all([
    listReceipts(),
    listDocuments("COUNT", { pageSize: 5 }),
    listDocuments("TRANSFER", { pageSize: 5 }),
    listDocuments("DISPATCH", { pageSize: 5 }),
  ]);

  const items: ActivityItem[] = [
    ...receipts.items.map((r) => ({ id: r.id, kind: "RECEIPT" as const, code: r.receiptCode, date: r.receiptDate, status: r.status })),
    ...counts.items.map((item) => { const n = normalizeDocument("COUNT", item); return { id: n.id, kind: "COUNT" as const, code: n.code, date: n.date, status: n.status }; }),
    ...transfers.items.map((item) => { const n = normalizeDocument("TRANSFER", item); return { id: n.id, kind: "TRANSFER" as const, code: n.code, date: n.date, status: n.status }; }),
    ...dispatches.items.map((item) => { const n = normalizeDocument("DISPATCH", item); return { id: n.id, kind: "DISPATCH" as const, code: n.code, date: n.date, status: n.status }; }),
  ];

  items.sort((a, b) => b.date.localeCompare(a.date));
  return items.slice(0, 5);
}

export default function DashboardScreen() {
  const { tokens } = useTheme();
  const [inventoryValue, setInventoryValue] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);

  useEffect(() => {
    loadInventoryValue().then(setInventoryValue).catch(() => {});
    loadRecentActivity().then(setActivity).catch(() => setActivity([]));
  }, []);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.inventoryCard}>
          <View style={[styles.inventoryIcon, { backgroundColor: `${tokens.primary}1A` }]}>
            <Ionicons name="wallet-outline" size={18} color={tokens.primary} />
          </View>
          <Text style={[styles.inventoryLabel, { color: tokens.muted }]}>Chi phí tồn kho</Text>
          <Text style={[styles.inventoryValue, { color: tokens.text }]}>{inventoryValue === null ? "—" : `${inventoryValue.toLocaleString("vi-VN")} đ`}</Text>
        </Card>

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

        <Text style={[styles.sectionTitle, { color: tokens.text }]}>Hoạt động gần đây</Text>
        {activity === null ? (
          <ActivityIndicator color={tokens.primary} style={styles.loader} />
        ) : activity.length === 0 ? (
          <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có hoạt động nào.</Text>
        ) : (
          activity.map((item) => (
            <Card key={`${item.kind}-${item.id}`} style={styles.activityCard}>
              <View style={[styles.activityIcon, { backgroundColor: `${tokens.primary}1A` }]}>
                <Ionicons name={ACTIVITY_ICON[item.kind]} size={18} color={tokens.primary} />
              </View>
              <View style={styles.activityBody}>
                <Text style={[styles.activityTitle, { color: tokens.text }]}>{ACTIVITY_LABEL[item.kind]} · {item.code || "Đang tạo mã..."}</Text>
                <Text style={[styles.activityDate, { color: tokens.muted }]}>{item.date}</Text>
              </View>
              <Badge label={STATUS_LABEL[item.status] ?? item.status} tone={statusTone(item.status)} />
            </Card>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingTop: 20, gap: 8, paddingBottom: 32 },
  inventoryCard: { gap: 4, marginBottom: 8 },
  inventoryIcon: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  inventoryLabel: { fontSize: 12, fontWeight: "600" },
  inventoryValue: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  sectionTitle: { fontSize: 14, fontWeight: "700", marginTop: 10, marginBottom: 4 },
  actionCard: {
    flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 16, padding: 14,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8, elevation: 1,
  },
  actionCardPressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  actionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  actionText: { fontSize: 15, fontWeight: "600" },
  loader: { paddingVertical: 24 },
  empty: { paddingVertical: 16 },
  activityCard: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8, padding: 12 },
  activityIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  activityBody: { flex: 1 },
  activityTitle: { fontSize: 13, fontWeight: "600" },
  activityDate: { fontSize: 11, marginTop: 2 },
});
