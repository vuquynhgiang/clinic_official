import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Search, X, type LucideIcon } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

/** Nhãn nhóm có thanh nhấn xanh, như các màn phẳng của app TH Clinic. */
export function GroupTitle({ title, first, right }: { title: string; first?: boolean; right?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4, marginTop: first ? 4 : 20 }}>
      <View style={{ width: 4, height: 16, borderRadius: 2, backgroundColor: colors.primary }} />
      <Text style={{ flex: 1, fontFamily: FONT.bold, fontSize: 15, color: colors.text }}>{title}</Text>
      {right}
    </View>
  );
}

/** Ô tìm kiếm gạch chân. */
export function FlatSearch({ value, onChangeText, placeholder }: { value: string; onChangeText: (value: string) => void; placeholder: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Search size={16} color={colors.muted} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.muted} returnKeyType="search" accessibilityLabel={placeholder}
        style={{ flex: 1, paddingVertical: 10, fontSize: 15, fontFamily: FONT.regular, color: colors.text }} />
      {value.length > 0 ? <Pressable hitSlop={8} onPress={() => onChangeText("")} accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm"><X size={16} color={colors.muted} /></Pressable> : null}
    </View>
  );
}

export function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: selected ? colors.primary : colors.chip }}>
      <Text style={{ fontSize: 13, fontFamily: FONT.semibold, color: selected ? colors.onPrimary : colors.text }}>{label}</Text>
    </Pressable>
  );
}

/** Ô thông tin kiểu form: nhãn nhỏ phía trên, giá trị lớn bên dưới, không viền; wide chiếm cả hàng. */
export function Field({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: wide ? "100%" : "47%", flexGrow: wide ? 0 : 1, gap: 4 }}>
      <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{label}</Text>
      <Text style={{ fontSize: 16, fontFamily: FONT.medium, color: colors.text }}>{value}</Text>
    </View>
  );
}

export type Counter = { key: string; Icon: LucideIcon; label: string; value: number | string; color: string; onPress?: () => void; active?: boolean };

/** Dải thẻ chỉ số phẳng, bấm được: icon + số cùng một dòng, nhãn bên dưới, vạch mảnh ngăn cách (cùng kiểu đầu tab của app TH Clinic). */
export function CounterStrip({ counters }: { counters: Counter[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border }}>
      {counters.map(({ key, Icon, label, value, color, onPress, active }, index) => (
        <Pressable key={key} disabled={!onPress} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityState={{ selected: !!active }}
          style={({ pressed }) => ({ flex: 1, alignItems: "center", paddingVertical: 4, borderLeftWidth: index > 0 ? 1 : 0, borderColor: colors.border, backgroundColor: active ? `${colors.primary}14` : "transparent", opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon size={17} color={color} />
            <Text style={{ fontSize: 20, fontFamily: FONT.bold, color }}>{value}</Text>
          </View>
          <Text numberOfLines={2} style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.muted, textAlign: "center" }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
