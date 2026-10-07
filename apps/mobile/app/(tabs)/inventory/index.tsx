import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../../lib/theme";
import { listMedicines } from "../../../lib/medicines-api";
import { getInventoryAlerts, getStockOptions } from "../../../lib/inventory-documents-api";
import { recordAndCompareKpis, type KpiTrend } from "../../../lib/kpi-history";

const STOCK_TILE = { key: "stock", title: "Danh sách Tồn kho", subtitle: "Tra cứu vị trí, số lượng sản phẩm", icon: "cube-outline" as const, route: "/(tabs)/inventory/stock" };
const ACTIVITY_TILE = { key: "activity", title: "Lịch sử hoạt động", subtitle: "Toàn bộ giao dịch kho gần đây", icon: "time-outline" as const, route: "/(tabs)/inventory/activity" };

type TileTone = "success" | "danger" | "info" | "primary";
const TILES: { key: string; title: string; icon: keyof typeof Ionicons.glyphMap; route: string; tone: TileTone }[] = [
  { key: "receipts", title: "Nhập kho", icon: "arrow-down-circle-outline", route: "/(tabs)/inventory/receipts", tone: "success" },
  { key: "dispatch", title: "Xuất kho", icon: "arrow-up-circle-outline", route: "/(tabs)/inventory/dispatch", tone: "danger" },
  { key: "transfers", title: "Chuyển kho", icon: "swap-horizontal-outline", route: "/(tabs)/inventory/transfers", tone: "info" },
  { key: "count", title: "Kiểm kê", icon: "checkmark-done-outline", route: "/(tabs)/inventory/count", tone: "primary" },
];

type Kpis = { inventoryValue: number | null; lowStockCount: number | null; expiryCount: number | null };
type Trends = { inventoryValue: KpiTrend | null; lowStockCount: KpiTrend | null; expiryCount: KpiTrend | null };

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

function TrendLine({ trend, tone, tokens }: { trend: KpiTrend | null; tone: "neutral" | "problem"; tokens: ReturnType<typeof useTheme>["tokens"] }) {
  if (!trend || trend.deltaPercent === null) {
    return <Text style={[styles.trendText, { color: tokens.muted }]}>So với hôm trước: —</Text>;
  }
  const delta = trend.deltaPercent;
  const flat = Math.abs(delta) < 0.05;
  const up = delta > 0;
  const icon = flat ? "remove-outline" : up ? "arrow-up" : "arrow-down";
  const color = flat
    ? tokens.muted
    : tone === "neutral"
      ? tokens.muted
      : up ? tokens.danger : tokens.success;
  return (
    <View style={styles.trendRow}>
      <Ionicons name={icon} size={12} color={color} />
      <Text style={[styles.trendText, styles.tabularNums, { color }]}>{flat ? "0%" : `${Math.abs(delta).toFixed(1)}%`} so với hôm trước</Text>
    </View>
  );
}

function toneColor(tone: TileTone, tokens: ReturnType<typeof useTheme>["tokens"]): string {
  if (tone === "success") return tokens.success;
  if (tone === "danger") return tokens.danger;
  if (tone === "info") return tokens.code;
  return tokens.primary;
}

export default function WarehouseHubScreen() {
  const { tokens } = useTheme();
  const [kpis, setKpis] = useState<Kpis>({ inventoryValue: null, lowStockCount: null, expiryCount: null });
  const [trends, setTrends] = useState<Trends>({ inventoryValue: null, lowStockCount: null, expiryCount: null });

  useEffect(() => {
    let lowStockCount: number | null = null;
    let expiryCount: number | null = null;
    let inventoryValue: number | null = null;

    async function finalizeIfReady() {
      if (lowStockCount === null || expiryCount === null || inventoryValue === null) return;
      setKpis({ inventoryValue, lowStockCount, expiryCount });
      try {
        const result = await recordAndCompareKpis({ inventoryValue, lowStockCount, expiryCount });
        setTrends(result);
      } catch {
        // Không có snapshot cục bộ (lần đầu cài app, hoặc lỗi storage) — bỏ qua, chỉ hiện số liệu hiện tại.
      }
    }

    getInventoryAlerts()
      .then((alerts) => {
        const expiryMedicineIds = new Set(alerts.expiryAlerts.map((row) => row.medicineId));
        lowStockCount = alerts.lowStockAlerts.length;
        expiryCount = expiryMedicineIds.size;
        void finalizeIfReady();
      })
      .catch(() => {});
    loadInventoryValue()
      .then((value) => {
        inventoryValue = value;
        void finalizeIfReady();
      })
      .catch(() => {});
  }, []);

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }]}>
            <View style={[styles.statIconWrap, { backgroundColor: `${tokens.primary}1A` }]}>
              <Ionicons name="wallet-outline" size={16} color={tokens.primary} />
            </View>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Chi phí tồn kho</Text>
            <Text style={[styles.statValue, styles.tabularNums, { color: tokens.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {kpis.inventoryValue === null ? "—" : `${kpis.inventoryValue.toLocaleString("vi-VN")} đ`}
            </Text>
            <TrendLine trend={trends.inventoryValue} tone="neutral" tokens={tokens} />
          </View>
          <View style={[styles.statCard, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }]}>
            <View style={[styles.statIconWrap, { backgroundColor: `${tokens.danger}1A` }]}>
              <Ionicons name="alert-circle-outline" size={16} color={tokens.danger} />
            </View>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Ngưỡng tồn</Text>
            <Text style={[styles.statValue, styles.tabularNums, { color: tokens.text }]}>{kpis.lowStockCount === null ? "—" : `${kpis.lowStockCount} loại`}</Text>
            <TrendLine trend={trends.lowStockCount} tone="problem" tokens={tokens} />
          </View>
          <View style={[styles.statCard, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }]}>
            <View style={[styles.statIconWrap, { backgroundColor: `${tokens.danger}1A` }]}>
              <Ionicons name="time-outline" size={16} color={tokens.danger} />
            </View>
            <Text style={[styles.statLabel, { color: tokens.muted }]}>Hạn dùng</Text>
            <Text style={[styles.statValue, styles.tabularNums, { color: tokens.text }]}>{kpis.expiryCount === null ? "—" : `${kpis.expiryCount} loại`}</Text>
            <TrendLine trend={trends.expiryCount} tone="problem" tokens={tokens} />
          </View>
        </View>

        <Pressable
          onPress={() => router.push(STOCK_TILE.route as never)}
          style={({ pressed }) => [styles.stockRow, { backgroundColor: tokens.primary, shadowColor: tokens.primary }, pressed && styles.tilePressed]}
        >
          <View style={styles.stockIconWrap}>
            <Ionicons name={STOCK_TILE.icon} size={22} color={tokens.buttonText} />
          </View>
          <View style={styles.stockText}>
            <Text style={[styles.stockTitle, { color: tokens.buttonText }]}>{STOCK_TILE.title}</Text>
            <Text style={[styles.stockSubtitle, { color: tokens.buttonText }]}>{STOCK_TILE.subtitle}</Text>
          </View>
          <Ionicons name="arrow-forward" size={18} color={tokens.buttonText} />
        </Pressable>

        <Pressable
          onPress={() => router.push(ACTIVITY_TILE.route as never)}
          style={({ pressed }) => [styles.stockRow, styles.activityRow, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.tilePressed]}
        >
          <View style={[styles.stockIconWrap, { backgroundColor: `${tokens.primary}1A` }]}>
            <Ionicons name={ACTIVITY_TILE.icon} size={22} color={tokens.primary} />
          </View>
          <View style={styles.stockText}>
            <Text style={[styles.stockTitle, { color: tokens.text }]}>{ACTIVITY_TILE.title}</Text>
            <Text style={[styles.stockSubtitle, styles.activitySubtitle, { color: tokens.muted }]}>{ACTIVITY_TILE.subtitle}</Text>
          </View>
          <Ionicons name="arrow-forward" size={18} color={tokens.muted} />
        </Pressable>

        <Text style={[styles.gridLabel, { color: tokens.muted }]}>Nghiệp vụ kho</Text>
        <View style={styles.grid}>
          {TILES.map((tile) => {
            const color = toneColor(tile.tone, tokens);
            return (
              <Pressable
                key={tile.key}
                onPress={() => router.push(tile.route as never)}
                style={({ pressed }) => [styles.tile, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.tilePressed]}
              >
                <View style={[styles.iconWrap, { backgroundColor: `${color}1A` }]}>
                  <Ionicons name={tile.icon} size={24} color={color} />
                </View>
                <Text style={[styles.tileTitle, { color: tokens.text }]}>{tile.title}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingTop: 20, gap: 16 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: {
    flex: 1, borderRadius: 14, borderWidth: 1, padding: 10, gap: 4,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1,
  },
  statIconWrap: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  statLabel: { fontSize: 11, fontWeight: "600" },
  statValue: { fontSize: 15, fontWeight: "700" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  trendRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  trendText: { fontSize: 10, fontWeight: "600" },
  stockRow: {
    flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, padding: 14,
    shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.15, shadowRadius: 10, elevation: 2,
  },
  stockIconWrap: { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  stockText: { flex: 1 },
  stockTitle: { fontSize: 14, fontWeight: "700" },
  stockSubtitle: { fontSize: 11, marginTop: 2, opacity: 0.85 },
  activityRow: { borderWidth: 1, shadowOpacity: 0.06 },
  activitySubtitle: { opacity: 1 },
  gridLabel: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4, marginTop: 4 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  tile: {
    width: "48%", aspectRatio: 1.3, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 8,
    shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08, shadowRadius: 10, elevation: 2,
  },
  tilePressed: { transform: [{ scale: 0.96 }], opacity: 0.9 },
  iconWrap: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  tileTitle: { fontSize: 13, fontWeight: "700", textAlign: "center" },
});
