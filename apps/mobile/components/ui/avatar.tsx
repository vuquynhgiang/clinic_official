import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../lib/theme";

function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed[0].toUpperCase() : "?";
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: tokens.primary }]}>
      <Text style={[styles.letter, { fontSize: size * 0.42, color: tokens.buttonText }]}>{initialOf(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center" },
  letter: { fontWeight: "700" },
});
