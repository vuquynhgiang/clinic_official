import { Text, View } from "react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

const CHART_HEIGHT = 72;

/** Biểu đồ cột đơn giản: một cột mỗi mốc, số ở trên cột, nhãn ở dưới (cùng kiểu biểu đồ trên Home của app TH Clinic). */
export function BarChart({ data, color }: { data: Array<{ label: string; count: number }>; color: string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...data.map((item) => item.count));
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: CHART_HEIGHT + 36 }}>
      {data.map((item) => (
        <View key={item.label} style={{ flex: 1, alignItems: "center", gap: 4 }}>
          <Text style={{ fontSize: 11, fontFamily: FONT.semibold, color: item.count > 0 ? colors.text : colors.muted }}>{item.count}</Text>
          <View style={{ width: 14, height: item.count === 0 ? 2 : Math.max(4, (item.count / max) * CHART_HEIGHT), borderRadius: 4, backgroundColor: color }} />
          <Text style={{ fontSize: 10, fontFamily: FONT.semibold, color: colors.muted }}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}
