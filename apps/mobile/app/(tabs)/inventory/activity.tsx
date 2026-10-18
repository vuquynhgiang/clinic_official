import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, ClipboardCheck, ClipboardList, FilePen, Inbox, Pill, type LucideIcon } from "lucide-react-native";
import { formatDateOnly } from "../../../lib/dates";
import { getRevisitReminders } from "../../../lib/reminders-api";
import { FlatScreen, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../../../components/flat/flat-tab-header";
import {
  documentKindLabel,
  listDocuments,
  listReceipts,
  normalizeDocument,
  type DocumentKind,
} from "../../../lib/inventory-documents-api";
import { listRecentVisits } from "../../../lib/visits-api";

type ActivityKind = "RECEIPT" | DocumentKind | "PRESCRIPTION";
type ActivityItem = { id: string; kind: ActivityKind; title: string; code: string; date: string; status: string; /** Thời điểm tạo phiếu (ISO) — dùng để sắp xếp mới nhất trước; thiếu thì lấy ngày phiếu. */ at: string };
const createdAtOf = (record: object, fallback: string) => { const value = (record as { createdAt?: unknown }).createdAt; return typeof value === "string" ? value : fallback; };

const ACTIVITY_ICON: Record<ActivityKind, LucideIcon> = {
  RECEIPT: ArrowDownToLine,
  DISPATCH: ArrowUpFromLine,
  TRANSFER: ArrowLeftRight,
  COUNT: ClipboardCheck,
  PRESCRIPTION: Pill,
};
const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  RECEIPT: "Nhập kho",
  DISPATCH: documentKindLabel("DISPATCH"),
  TRANSFER: documentKindLabel("TRANSFER"),
  COUNT: documentKindLabel("COUNT"),
  PRESCRIPTION: "Xuất kho theo toa",
};
const STATUS_LABEL: Record<string, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã đóng", CANCELLED: "Đã hủy" };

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
    ...receipts.items.map((r) => ({ id: r.id, kind: "RECEIPT" as const, title: ACTIVITY_LABEL.RECEIPT, code: r.receiptCode, date: r.receiptDate, status: r.status, at: createdAtOf(r, r.receiptDate) })),
    ...counts.items.map((item) => { const n = normalizeDocument("COUNT", item); return { id: n.id, kind: "COUNT" as const, title: ACTIVITY_LABEL.COUNT, code: n.code, date: n.date, status: n.status, at: createdAtOf(item, n.date) }; }),
    ...transfers.items.map((item) => { const n = normalizeDocument("TRANSFER", item); return { id: n.id, kind: "TRANSFER" as const, title: ACTIVITY_LABEL.TRANSFER, code: n.code, date: n.date, status: n.status, at: createdAtOf(item, n.date) }; }),
    ...dispatches.items.map((item) => { const n = normalizeDocument("DISPATCH", item); return { id: n.id, kind: "DISPATCH" as const, title: ACTIVITY_LABEL.DISPATCH, code: n.code, date: n.date, status: n.status, at: createdAtOf(item, n.date) }; }),
    ...visits
      .filter((visit) => visit.prescription.status === "CONFIRMED")
      .map((visit) => ({ id: visit.id, kind: "PRESCRIPTION" as const, title: `${ACTIVITY_LABEL.PRESCRIPTION} · ${visit.patient.fullName}`, code: visit.visitCode, date: visit.visitDate, status: "CONFIRMED", at: createdAtOf(visit, visit.visitDate) })),
  ];

  // Mới nhất → xa nhất: ngày phiếu trước, cùng ngày thì theo thời điểm tạo (ISO so sánh chuỗi được).
  items.sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  return items;
}

export default function InventoryActivityScreen() {
  const c = useFlatColors();
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [clinicDate, setClinicDate] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    // "Hôm nay" lấy từ backend (CLINIC_TIME_ZONE), không dùng ngày thiết bị.
    getRevisitReminders().then((result) => setClinicDate(result.clinicDate)).catch(() => {});
    setFailed(false);
    await loadActivity().then(setActivity).catch(() => { setActivity((current) => current ?? []); setFailed(true); });
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const items = activity ?? [];
  const today = clinicDate ? items.filter((item) => item.date === clinicDate) : [];
  const earlier = clinicDate ? items.filter((item) => item.date !== clinicDate) : items;
  const counters: HeaderCounter[] = [
    { key: "all", Icon: Inbox, label: "Tất cả", value: items.length, color: "#D97706" },
    { key: "today", Icon: ClipboardList, label: "Hôm nay", value: today.length, color: c.accent },
    { key: "draft", Icon: FilePen, label: "Nháp", value: items.filter((item) => item.status === "DRAFT").length, color: c.label },
  ];

  const kindColor: Record<ActivityKind, string> = { RECEIPT: c.accent, DISPATCH: "#DC2626", TRANSFER: c.teal, COUNT: c.purple, PRESCRIPTION: "#D97706" };

  const renderItem = (item: ActivityItem) => {
    const Icon = ACTIVITY_ICON[item.kind];
    const color = kindColor[item.kind];
    const statusColor = item.status === "CONFIRMED" ? c.accent : item.status === "CLOSED" || item.status === "CANCELLED" ? "#DC2626" : c.label;
    return (
      <View key={`${item.kind}-${item.id}`} style={[styles.row, { borderBottomColor: c.line }]}>
        <View style={[styles.rowIcon, { backgroundColor: `${color}22` }]}>
          <Icon size={18} color={color} />
        </View>
        <View style={styles.rowBody}>
          <View style={styles.rowTop}>
            <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={1}>{item.title}</Text>
            <Text style={[styles.rowStatus, { color: statusColor }]}>{STATUS_LABEL[item.status] ?? item.status}</Text>
          </View>
          <Text style={[styles.rowDesc, { color: c.label }]} numberOfLines={2}>{item.code || "Đang tạo mã..."} · {formatDateOnly(item.date)}</Text>
        </View>
      </View>
    );
  };

  return (
    <FlatScreen>
      <FlatTabHeader title="Lịch sử hoạt động" subtitle="Phiếu kho và toa đã xuất kho trong 30 ngày gần nhất" onBack={() => router.back()} counters={counters} />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={c.accent} />}>
        {activity === null ? (
          <ActivityIndicator color={c.accent} style={styles.loader} />
        ) : failed && items.length === 0 ? (
          <Pressable onPress={() => void load()} accessibilityRole="button"><Text style={[styles.empty, { color: c.danger }]}>Không tải được hoạt động. Bấm để thử lại.</Text></Pressable>
        ) : items.length === 0 ? (
          <Text style={[styles.empty, { color: c.label }]}>Chưa có hoạt động nào.</Text>
        ) : (
          <>
            {today.length > 0 ? (<><GroupTitle title="Hôm nay" first />{today.map(renderItem)}</>) : null}
            {earlier.length > 0 ? (<><GroupTitle title="Trước đó" first={today.length === 0} />{earlier.map(renderItem)}</>) : null}
          </>
        )}
      </ScrollView>
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 140 },
  loader: { paddingVertical: 24 },
  empty: { textAlign: "center", paddingVertical: 32, fontSize: 13 },
  row: { flexDirection: "row", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  rowTitle: { flex: 1, fontSize: 14, fontWeight: "700" },
  rowStatus: { fontSize: 12, fontWeight: "700" },
  rowDesc: { fontSize: 12, marginTop: 2 },
});
