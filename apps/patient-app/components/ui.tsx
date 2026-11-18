import { useState, type PropsWithChildren, type ReactNode } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FONT } from "@/lib/fonts";
import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useTheme } from "@/lib/theme";

/** Hỏi xác nhận một thao tác không hoàn tác được; trên bản web dùng hộp thoại của trình duyệt. */
export function confirmAction(title: string, message: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === "web") return Promise.resolve(typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => Alert.alert(title, message, [{ text: "Hủy", style: "cancel", onPress: () => resolve(false) }, { text: confirmLabel, style: "destructive", onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) }));
}

/** Hộp thoại báo ngắn (một nút Đóng); trên bản web dùng hộp thoại của trình duyệt. */
export function notify(title: string, message: string): void {
  if (Platform.OS === "web") { if (typeof window !== "undefined") window.alert(`${title}\n\n${message}`); return; }
  Alert.alert(title, message, [{ text: "Đóng" }]);
}

/** Thanh trên cùng của màn hình con, cùng kiểu app TH Clinic: mũi tên quay lại (không kèm chữ) và tiêu đề. */
export function BackBar({ title, right }: { title: string; right?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 }}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/(app)"))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Quay lại" style={{ padding: 4 }}>
        <ArrowLeft size={22} color={colors.text} />
      </Pressable>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 20, fontFamily: FONT.bold, letterSpacing: -0.3, color: colors.text }} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  );
}

/** Khung màn hình con của Stack: thanh quay lại có tiêu đề rồi tới nội dung. Vuốt từ mép trái cũng quay lại màn trước (cấu hình ở Stack gốc). */
export function Screen({ children, title, right, scroll = true, padded = true }: PropsWithChildren<{ title: string; right?: ReactNode; scroll?: boolean; padded?: boolean }>) {
  const { colors } = useTheme();
  const body = scroll
    ? <ScrollView contentContainerStyle={{ padding: padded ? 16 : 0, paddingTop: 4, gap: 12, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
    : <View style={{ flex: 1, padding: padded ? 16 : 0, paddingTop: 4, gap: 12 }}>{children}</View>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top", "left", "right"]}><BackBar title={title} right={right} />{body}</SafeAreaView>;
}

export function Card({ children, style, onPress, accessibilityLabel }: PropsWithChildren<{ style?: ViewStyle; onPress?: () => void; accessibilityLabel?: string }>) {
  const { colors } = useTheme();
  const base: ViewStyle = { backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 6, ...style };
  return onPress ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [base, pressed && { opacity: 0.85 }]}>{children}</Pressable> : <View style={base}>{children}</View>;
}

export function AppText({ children, kind = "body", style, numberOfLines, selectable }: { children: ReactNode; kind?: "title" | "heading" | "body" | "muted" | "small" | "label" | "mono"; style?: object; numberOfLines?: number; selectable?: boolean }) {
  const { colors } = useTheme();
  const base = {
    title: { fontSize: 24, fontFamily: FONT.bold, letterSpacing: -0.4, color: colors.text },
    heading: { fontSize: 15, fontFamily: FONT.semibold, color: colors.text },
    body: { fontSize: 14, fontFamily: FONT.regular, color: colors.text, lineHeight: 21 },
    muted: { fontSize: 13, fontFamily: FONT.regular, color: colors.muted, lineHeight: 20 },
    small: { fontSize: 12, fontFamily: FONT.regular, color: colors.muted },
    mono: { fontSize: 13, fontFamily: FONT.mono, color: colors.primaryDark },
    label: { fontSize: 11, fontFamily: FONT.semibold, color: colors.muted, textTransform: "uppercase" as const, letterSpacing: 0.4 },
  }[kind];
  return <Text style={[base, style]} numberOfLines={numberOfLines} selectable={selectable}>{children}</Text>;
}

export function Button({ label, onPress, kind = "primary", loading, disabled, icon }: { label: string; onPress: () => void; kind?: "primary" | "secondary" | "danger" | "text"; loading?: boolean; disabled?: boolean; icon?: ReactNode }) {
  const { colors } = useTheme();
  const palette = { primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary }, secondary: { bg: colors.chip, fg: colors.text, border: colors.chip }, danger: { bg: "transparent", fg: colors.danger, border: colors.danger }, text: { bg: "transparent", fg: colors.primaryDark, border: "transparent" } }[kind];
  const off = disabled || loading;
  return (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => ({ backgroundColor: palette.bg, borderColor: palette.border, borderWidth: 1, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: off ? 0.5 : pressed ? 0.85 : 1 })}>
      {loading ? <ActivityIndicator color={palette.fg} /> : icon}
      <Text style={{ color: palette.fg, fontFamily: FONT.semibold, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

/** Ô nhập kiểu gạch dưới, giống form của TH Clinic. */
export function Field({ label, error, ...input }: { label: string; error?: string | null } & TextInputProps) {
  const { colors } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <AppText kind="label">{label}</AppText>
      <TextInput {...input} placeholderTextColor={colors.muted} accessibilityLabel={label} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[{ fontSize: 15, fontFamily: FONT.regular, color: colors.text, paddingVertical: 8, borderBottomWidth: focus ? 2 : 1, borderBottomColor: error ? colors.danger : focus ? colors.primary : colors.border }, input.multiline && { minHeight: 64, textAlignVertical: "top" }]} />
      {error ? <AppText kind="small" style={{ color: colors.danger }}>{error}</AppText> : null}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }} style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: active ? colors.primary : colors.chip }}>
      <Text style={{ color: active ? colors.onPrimary : colors.text, fontSize: 13, fontFamily: FONT.semibold }}>{label}</Text>
    </Pressable>
  );
}

export function Tag({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "primary" | "danger" | "warning" }) {
  const { colors } = useTheme();
  const palette = { neutral: [colors.chip, colors.muted], primary: [colors.primaryTint, colors.primaryDark], danger: [colors.dangerTint, colors.danger], warning: [colors.warningTint, colors.warning] }[tone];
  return <View style={{ alignSelf: "flex-start", backgroundColor: palette[0], borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: palette[1], fontSize: 12, fontFamily: FONT.semibold }}>{label}</Text></View>;
}

export function Loading() {
  const { colors } = useTheme();
  return <View style={{ padding: 32, alignItems: "center" }}><ActivityIndicator color={colors.primary} /></View>;
}

/** Thông báo lỗi và gợi ý dạng chữ ngắn (không dùng khối tô màu). */
export function Hint({ children, tone = "muted" }: PropsWithChildren<{ tone?: "muted" | "danger" }>) {
  const { colors } = useTheme();
  return <Text style={{ fontSize: 13, lineHeight: 18, color: tone === "danger" ? colors.danger : colors.muted }}>{children}</Text>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return <View style={{ padding: 32, alignItems: "center", gap: 6 }}><AppText kind="heading">{title}</AppText>{hint ? <AppText kind="muted" style={{ textAlign: "center" }}>{hint}</AppText> : null}</View>;
}
