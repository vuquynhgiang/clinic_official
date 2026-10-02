import AsyncStorage from "@react-native-async-storage/async-storage";

const LATEST_KEY = "thclinic.kpi.latest";
const PREVIOUS_KEY = "thclinic.kpi.previous";

export type KpiSnapshot = { date: string; inventoryValue: number; lowStockCount: number; expiryCount: number };
export type KpiTrend = { current: number; previous: number; deltaPercent: number | null };

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function readSnapshot(key: string): Promise<KpiSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as KpiSnapshot) : null;
  } catch {
    return null;
  }
}

function computeDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

/**
 * Lưu snapshot số liệu hôm nay cục bộ trên máy (không có API lịch sử phía backend) và trả về
 * điểm so sánh với lần snapshot gần nhất KHÁC ngày hôm nay (tức "hôm trước" theo lần mở app trước đó).
 */
export async function recordAndCompareKpis(today: Omit<KpiSnapshot, "date">): Promise<{
  inventoryValue: KpiTrend | null;
  lowStockCount: KpiTrend | null;
  expiryCount: KpiTrend | null;
}> {
  const todayDate = todayDateOnly();
  const latest = await readSnapshot(LATEST_KEY);
  const previous = await readSnapshot(PREVIOUS_KEY);
  const todaySnapshot: KpiSnapshot = { date: todayDate, ...today };

  let comparisonBase: KpiSnapshot | null = null;
  if (latest && latest.date !== todayDate) {
    comparisonBase = latest;
    await AsyncStorage.setItem(PREVIOUS_KEY, JSON.stringify(latest));
    await AsyncStorage.setItem(LATEST_KEY, JSON.stringify(todaySnapshot));
  } else if (latest && latest.date === todayDate) {
    comparisonBase = previous;
    await AsyncStorage.setItem(LATEST_KEY, JSON.stringify(todaySnapshot));
  } else {
    await AsyncStorage.setItem(LATEST_KEY, JSON.stringify(todaySnapshot));
  }

  if (!comparisonBase) return { inventoryValue: null, lowStockCount: null, expiryCount: null };

  return {
    inventoryValue: { current: today.inventoryValue, previous: comparisonBase.inventoryValue, deltaPercent: computeDelta(today.inventoryValue, comparisonBase.inventoryValue) },
    lowStockCount: { current: today.lowStockCount, previous: comparisonBase.lowStockCount, deltaPercent: computeDelta(today.lowStockCount, comparisonBase.lowStockCount) },
    expiryCount: { current: today.expiryCount, previous: comparisonBase.expiryCount, deltaPercent: computeDelta(today.expiryCount, comparisonBase.expiryCount) },
  };
}
