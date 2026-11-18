import { Pressable, ScrollView, Text } from "react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

/** Thanh tab ngang kiểu web: tab đang chọn có gạch chân màu chủ đạo; cuộn ngang nếu không đủ chỗ. */
export function TabStrip<K extends string>({ tabs, value, onChange }: { tabs: ReadonlyArray<{ key: K; label: string }>; value: K; onChange: (key: K) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 4, borderBottomWidth: 1, borderBottomColor: colors.border }} contentContainerStyle={{ gap: 12 }}>
      {tabs.map((item) => {
        const active = value === item.key;
        return (
          <Pressable key={item.key} onPress={() => onChange(item.key)} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label} hitSlop={6} style={{ paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: active ? colors.primary : "transparent", marginBottom: -1 }}>
            <Text style={{ fontSize: 13, fontFamily: active ? FONT.semibold : FONT.regular, color: active ? colors.primary : colors.text }}>{item.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
