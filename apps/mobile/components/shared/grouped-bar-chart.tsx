import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../lib/theme";

export type BarSeries = { key: string; label: string; color: string };
export type BarDatum = { label: string; values: Record<string, number> };

const CHART_HEIGHT = 72;

export function GroupedBarChart({ series, data }: { series: BarSeries[]; data: BarDatum[] }) {
  const { tokens } = useTheme();
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)));

  return (
    <View>
      {series.length > 1 ? (
        <View style={styles.legendRow}>
          {series.map((s) => (
            <View key={s.key} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: s.color }]} />
              <Text style={[styles.legendText, { color: tokens.muted }]}>{s.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.chartRow}>
        {data.map((d) => (
          <View key={d.label} style={styles.chartCol}>
            <View style={styles.barsGroup}>
              {series.map((s) => {
                const value = d.values[s.key] ?? 0;
                const height = value === 0 ? 2 : Math.max(4, (value / max) * CHART_HEIGHT);
                return <View key={s.key} style={[styles.bar, { height, backgroundColor: s.color }]} />;
              })}
            </View>
            <Text style={[styles.chartLabel, { color: tokens.muted }]}>{d.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legendRow: { flexDirection: "row", gap: 14, marginBottom: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, fontWeight: "600" },
  chartRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: CHART_HEIGHT + 20 },
  chartCol: { alignItems: "center", gap: 6, flex: 1 },
  barsGroup: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: CHART_HEIGHT },
  bar: { width: 8, borderRadius: 3 },
  chartLabel: { fontSize: 10, fontWeight: "600" },
});
