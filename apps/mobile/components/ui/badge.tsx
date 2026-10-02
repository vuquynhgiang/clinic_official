import { StyleSheet, Text } from "react-native";
import { useTheme } from "../../lib/theme";

export type BadgeTone = "neutral" | "success" | "danger" | "primary";

export function Badge({ label, tone }: { label: string; tone: BadgeTone }) {
  const { tokens } = useTheme();
  const colors: Record<BadgeTone, { color: string; backgroundColor: string }> = {
    neutral: { color: tokens.muted, backgroundColor: `${tokens.muted}1A` },
    success: { color: tokens.success, backgroundColor: tokens.successSurface },
    danger: { color: tokens.danger, backgroundColor: tokens.dangerSurface },
    primary: { color: tokens.primary, backgroundColor: `${tokens.primary}1A` },
  };
  return <Text style={[styles.badge, colors[tone]]}>{label}</Text>;
}

const styles = StyleSheet.create({
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 11, fontWeight: "700", overflow: "hidden" },
});
