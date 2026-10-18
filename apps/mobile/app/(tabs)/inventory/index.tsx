import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, ChevronRight, CircleAlert, ClipboardCheck, Clock, History, Package, Pill, type LucideIcon } from "lucide-react-native";
import { FlatScreen, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../../../components/flat/flat-tab-header";
import { HeaderActions } from "../../../components/flat/header-actions";
import { router } from "expo-router";
import { listMedicines } from "../../../lib/medicines-api";
import { getInventoryAlerts, getStockOptions } from "../../../lib/inventory-documents-api";

const STOCK_TILE = { key: "stock", title: "Danh sách Tồn kho", subtitle: "Tra cứu vị trí, số lượng sản phẩm", icon: "cube-outline" as const, route: "/(tabs)/inventory/stock" };
const ACTIVITY_TILE = { key: "activity", title: "Lịch sử hoạt động", subtitle: "Toàn bộ giao dịch kho gần đây", icon: "time-outline" as const, route: "/(tabs)/inventory/activity" };

type Kpis = { inventoryValue: number | null; lowStockCount: number | null; expiryCount: number | null };

async function loadInventoryValue(): Promise<number> {
  const qtyByMedicine = new Map<string, number>();
  let page = 1;
  let totalPages = 1;
  do {
    const result = await getStockOptions({ page, pageSize: 100 });
    for (const row of result.items) {
      qtyByMedicine.set(row.medicineId, (qtyByMedicine.get(row.medicineId) ?? 0) + row.qtyOnHand);
    }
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

export default function WarehouseHubScreen() {
  const [kpis, setKpis] = useState<Kpis>({ inventoryValue: null, lowStockCount: null, expiryCount: null });

  useEffect(() => {
    let lowStockCount: number | null = null;
    let expiryCount: number | null = null;
    let inventoryValue: number | null = null;

    function finalizeIfReady() {
      if (lowStockCount === null || expiryCount === null || inventoryValue === null) return;
      setKpis({ inventoryValue, lowStockCount, expiryCount });
    }

    getInventoryAlerts()
      .then((alerts) => {
        const expiryMedicineIds = new Set(alerts.expiryAlerts.map((row) => row.medicineId));
        lowStockCount = alerts.lowStockAlerts.length;
        expiryCount = expiryMedicineIds.size;
        finalizeIfReady();
      })
      .catch(() => {});
    loadInventoryValue()
      .then((value) => {
        inventoryValue = value;
        finalizeIfReady();
      })
      .catch(() => {});
  }, []);

  const flat = useFlatColors();
  const fmt = (value: number | null) => (value === null ? "—" : value);
  const counters: HeaderCounter[] = [
    { key: "low", Icon: CircleAlert, label: "Cần bổ sung", value: fmt(kpis.lowStockCount), color: "#DC2626", onPress: () => router.push(STOCK_TILE.route as never) },
    { key: "expiry", Icon: Clock, label: "Sắp hết hạn", value: fmt(kpis.expiryCount), color: "#D97706", onPress: () => router.push(STOCK_TILE.route as never) },
  ];
  const WORKFLOWS: { key: string; title: string; subtitle: string; Icon: LucideIcon; color: string; route: string }[] = [
    { key: "receipts", title: "Nhập kho", subtitle: "Phiếu nhập thuốc và vật tư", Icon: ArrowDownToLine, color: flat.accent, route: "/(tabs)/inventory/receipts" },
    { key: "dispatch", title: "Xuất kho", subtitle: "Phiếu xuất kho thủ công", Icon: ArrowUpFromLine, color: "#DC2626", route: "/(tabs)/inventory/dispatch" },
    { key: "transfers", title: "Chuyển kho", subtitle: "Chuyển giữa các vị trí", Icon: ArrowLeftRight, color: flat.teal, route: "/(tabs)/inventory/transfers" },
    { key: "count", title: "Kiểm kê", subtitle: "Đối chiếu tồn thực tế", Icon: ClipboardCheck, color: flat.purple, route: "/(tabs)/inventory/count" },
  ];
  const SHORTCUTS: { key: string; title: string; subtitle: string; Icon: LucideIcon; route: string }[] = [
    { key: "medicines", title: "Danh mục thuốc", subtitle: "Tra cứu thuốc, giá và thông tin", Icon: Pill, route: "/(tabs)/medicines" },
    { key: "stock", title: STOCK_TILE.title, subtitle: STOCK_TILE.subtitle, Icon: Package, route: STOCK_TILE.route },
    { key: "activity", title: ACTIVITY_TILE.title, subtitle: ACTIVITY_TILE.subtitle, Icon: History, route: ACTIVITY_TILE.route },
  ];

  const renderRow = (item: { key: string; title: string; subtitle: string; Icon: LucideIcon; route: string; color?: string }) => (
    <Pressable key={item.key} onPress={() => router.push(item.route as never)} style={({ pressed }) => [styles.row, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
      <View style={[styles.rowIcon, { backgroundColor: `${item.color ?? flat.accent}22` }]}>
        <item.Icon size={20} color={item.color ?? flat.accent} />
      </View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowTitle, { color: flat.text }]}>{item.title}</Text>
        <Text style={[styles.rowSubtitle, { color: flat.label }]}>{item.subtitle}</Text>
      </View>
      <ChevronRight size={18} color={flat.label} />
    </Pressable>
  );

  return (
    <FlatScreen>
      <FlatTabHeader
        title="Tồn kho"
        subtitle={kpis.inventoryValue === null ? "Chi phí tồn kho: —" : `Chi phí tồn kho: ${kpis.inventoryValue.toLocaleString("vi-VN")} đ`}
        trailing={<HeaderActions />}
        counters={counters}
      />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GroupTitle title="Tra cứu" first />
        {SHORTCUTS.map(renderRow)}
        <GroupTitle title="Nghiệp vụ kho" />
        {WORKFLOWS.map(renderRow)}
      </ScrollView>
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 140 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: 1 },
  pressed: { opacity: 0.85 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 16, fontWeight: "700" },
  rowSubtitle: { fontSize: 12, marginTop: 2 },
});
