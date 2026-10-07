import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../../lib/theme";
import {
  documentKindLabel,
  listDocuments,
  listReceipts,
  normalizeDocument,
  type DocumentKind,
} from "../../../lib/inventory-documents-api";
import { listRecentVisits } from "../../../lib/visits-api";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";

type ActivityKind = "RECEIPT" | DocumentKind | "PRESCRIPTION";
type ActivityItem = { id: string; kind: ActivityKind; title: string; code: string; date: string; status: string };

const ACTIVITY_ICON: Record<ActivityKind, keyof typeof Ionicons.glyphMap> = {
  RECEIPT: "download-outline",
  DISPATCH: "log-out-outline",
  TRANSFER: "swap-horizontal-outline",
  COUNT: "checkmark-done-outline",
  PRESCRIPTION: "medkit-outline",
};
const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  RECEIPT: "Nhập kho",
  DISPATCH: documentKindLabel("DISPATCH"),
  TRANSFER: documentKindLabel("TRANSFER"),
  COUNT: documentKindLabel("COUNT"),
  PRESCRIPTION: "Xuất kho theo toa",
};
const STATUS_LABEL: Record<string, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã đóng", CANCELLED: "Đã hủy" };

function statusTone(status: string): "neutral" | "success" | "danger" {
  if (status === "CONFIRMED") return "success";
  if (status === "CLOSED" || status === "CANCELLED") return "danger";
  return "neutral";
}

async function loadActivity(): Promise<ActivityItem[]> {
  const sinceIsoDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [receipts, counts, transfers, dispatches, visits] = await Promise.all([
    listReceipts(),
    listDocuments("COUNT", { pageSize: 20 }),
    listDocuments("TRANSFER", { pageSize: 20 }),
    listDocuments("DISPATCH", { pageSize: 20 }),
    listRecentVisits(sinceIsoDate),
  ]);

  const items: ActivityItem[] = [
    ...receipts.items.map((r) => ({ id: r.id, kind: "RECEIPT" as const, title: ACTIVITY_LABEL.RECEIPT, code: r.receiptCode, date: r.receiptDate, status: r.status })),
    ...counts.items.map((item) => { const n = normalizeDocument("COUNT", item); return { id: n.id, kind: "COUNT" as const, title: ACTIVITY_LABEL.COUNT, code: n.code, date: n.date, status: n.status }; }),
    ...transfers.items.map((item) => { const n = normalizeDocument("TRANSFER", item); return { id: n.id, kind: "TRANSFER" as const, title: ACTIVITY_LABEL.TRANSFER, code: n.code, date: n.date, status: n.status }; }),
    ...dispatches.items.map((item) => { const n = normalizeDocument("DISPATCH", item); return { id: n.id, kind: "DISPATCH" as const, title: ACTIVITY_LABEL.DISPATCH, code: n.code, date: n.date, status: n.status }; }),
    ...visits
      .filter((visit) => visit.prescription.status === "CONFIRMED")
      .map((visit) => ({ id: visit.id, kind: "PRESCRIPTION" as const, title: `${ACTIVITY_LABEL.PRESCRIPTION} · ${visit.patient.fullName}`, code: visit.visitCode, date: visit.visitDate, status: "CONFIRMED" })),
  ];

  items.sort((a, b) => b.date.localeCompare(a.date));
  return items;
}

export default function InventoryActivityScreen() {
  const { tokens } = useTheme();
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => loadActivity().then(setActivity).catch(() => setActivity([])), []);

  useEffect(() => { void load(); }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={tokens.primary} />}>
        <Text style={[styles.hint, { color: tokens.muted }]}>
          Gồm phiếu nhập/kiểm kê/chuyển/xuất kho và toa thuốc đã xuất kho, trong 30 ngày gần nhất.
        </Text>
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
                <Text style={[styles.activityTitle, { color: tokens.text }]} numberOfLines={1}>{item.title} · {item.code || "Đang tạo mã..."}</Text>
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
  content: { padding: 16, gap: 8, paddingBottom: 32 },
  hint: { fontSize: 12, marginBottom: 4 },
  loader: { paddingVertical: 24 },
  empty: { paddingVertical: 16 },
  activityCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  activityIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  activityBody: { flex: 1 },
  activityTitle: { fontSize: 13, fontWeight: "600" },
  activityDate: { fontSize: 11, marginTop: 2 },
});
