import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Search, X } from "lucide-react-native";
import { useTheme } from "../../lib/theme";

/** Màu của các màn phẳng (cổng từ useIaColors của homecare) — lấy từ token theme để sáng/tối luôn khớp. */
export function useFlatColors() {
  const { tokens, mode } = useTheme();
  return {
    isDark: mode === "dark",
    accent: tokens.primary,
    label: tokens.muted,
    text: tokens.text,
    line: tokens.border,
    chipBg: tokens.chip,
    placeholder: tokens.placeholder,
    background: tokens.background,
    surface: tokens.surface,
    danger: tokens.danger,
    success: tokens.success,
    warning: tokens.warning,
    purple: tokens.purple,
    teal: tokens.teal,
    onAccent: tokens.buttonText,
  };
}

/** Nền kem (tối: navy) chung của các màn tab phẳng, chừa safe-area phía trên. */
export function FlatScreen({ children }: { children: ReactNode }) {
  const c = useFlatColors();
  return <SafeAreaView edges={["top", "left", "right"]} style={[styles.flex, { backgroundColor: c.background }]}>{children}</SafeAreaView>;
}

/** Ô tìm kiếm gạch chân. */
export function FlatSearch({ value, onChangeText, placeholder, onSubmitEditing, style }: { value: string; onChangeText: (value: string) => void; placeholder: string; onSubmitEditing?: () => void; style?: object }) {
  const c = useFlatColors();
  return (
    <View style={[styles.search, { borderBottomColor: c.line }, style]}>
      <Search size={16} color={c.label} />
      <TextInput
        style={[styles.searchInput, { color: c.text }]} placeholder={placeholder} placeholderTextColor={c.placeholder}
        value={value} onChangeText={onChangeText} onSubmitEditing={onSubmitEditing} returnKeyType="search"
      />
      {value.length > 0 ? <Pressable hitSlop={8} onPress={() => onChangeText("")} accessibilityLabel="Xóa tìm kiếm"><X size={16} color={c.label} /></Pressable> : null}
    </View>
  );
}

export function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const c = useFlatColors();
  return (
    <Pressable onPress={onPress} style={[styles.chip, { backgroundColor: selected ? c.accent : c.chipBg }]}>
      <Text style={[styles.chipText, { color: selected ? c.onAccent : c.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Nhãn nhóm nhỏ có thanh nhấn xanh. */
export function GroupTitle({ title, first, right }: { title: string; first?: boolean; right?: ReactNode }) {
  const c = useFlatColors();
  return (
    <View style={[styles.group, { marginTop: first ? 4 : 20 }]}>
      <View style={[styles.groupBar, { backgroundColor: c.accent }]} />
      <Text style={[styles.groupTitle, { color: c.text }]}>{title}</Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, borderBottomWidth: 1 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 15 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 },
  chipText: { fontSize: 13, fontWeight: "600" },
  group: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  groupBar: { width: 4, height: 16, borderRadius: 2 },
  groupTitle: { fontSize: 15, fontWeight: "800", flex: 1 },
});
