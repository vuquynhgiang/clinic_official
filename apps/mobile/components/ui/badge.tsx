import { StyleSheet, Text } from "react-native";
import { useTheme } from "../../lib/theme";

export type BadgeTone = "neutral" | "success" | "danger" | "primary";

// Trạng thái hiển thị bằng chữ màu, không dùng tag nền.
export function Badge({ label, tone }: { label: string; tone: BadgeTone }) {
  const { tokens } = useTheme();
  const colors: Record<BadgeTone, string> = { neutral: tokens.muted, success: tokens.success, danger: tokens.danger, primary: tokens.primary };
  return <Text style={[styles.badge, { color: colors[tone] }]}>{label}</Text>;
}

const styles = StyleSheet.create({
  badge: { fontSize: 12, fontWeight: "700" },
});
