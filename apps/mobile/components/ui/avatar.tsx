import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../lib/theme";

function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0].toUpperCase() : "?";
}

export function Avatar({ name, size = 40, soft = false }: { name: string; size?: number; soft?: boolean }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: soft ? `${tokens.primary}1F` : tokens.primary }]}>
      <Text style={[styles.letter, { fontSize: size * 0.42, color: soft ? tokens.primary : tokens.buttonText }]}>{initialOf(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center" },
  letter: { fontWeight: "700" },
});
