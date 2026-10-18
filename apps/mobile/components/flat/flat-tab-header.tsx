import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import { ShimmerText } from "./shimmer-text";
import { useFlatColors } from "./flat-ui";

export type HeaderCounter = { key: string; Icon: LucideIcon; label: string; value: number | string; color: string; onPress?: () => void; /** Dòng phụ dưới nhãn, ví dụ mức tăng/giảm so với kỳ trước. */ sub?: { text: string; color: string } };
export type HeaderAction = { key: string; Icon: LucideIcon; label: string; active?: boolean; dot?: boolean; onPress: () => void };

/** Đầu tab: tiêu đề có hiệu ứng ánh sáng + phụ đề, icon hành động bên phải, rồi dải chỉ số bấm được (cổng từ homecare). */
export function FlatTabHeader({ title, subtitle, actions = [], counters = [], trailing, onBack, titleIcon: TitleIcon }: {
  title: string; subtitle?: string; actions?: HeaderAction[]; counters?: HeaderCounter[]; trailing?: ReactNode; onBack?: () => void; titleIcon?: LucideIcon;
}) {
  const c = useFlatColors();
  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        {onBack ? (
          <Pressable hitSlop={10} onPress={onBack} accessibilityLabel="Quay lại" style={styles.back}>
            <ArrowLeft size={22} color={c.text} />
          </Pressable>
        ) : null}
        <View style={styles.titleBox}>
          {TitleIcon ? (
            <View style={styles.titleRow}>
              <TitleIcon size={24} color={c.accent} />
              <ShimmerText color={c.text} glow="#2BD4A3" style={styles.title}>{title}</ShimmerText>
            </View>
          ) : <ShimmerText color={c.text} glow="#2BD4A3" style={styles.title}>{title}</ShimmerText>}
          {subtitle ? <Text style={[styles.subtitle, { color: c.label }]}>{subtitle}</Text> : null}
        </View>
        <View style={styles.actions}>
          {actions.map(({ key, Icon, label, active, dot, onPress }) => (
            <Pressable key={key} hitSlop={10} onPress={onPress} accessibilityLabel={label}>
              <Icon size={22} color={active ? c.accent : c.text} />
              {dot ? <View style={[styles.dot, { backgroundColor: c.accent }]} /> : null}
            </Pressable>
          ))}
          {trailing}
        </View>
      </View>
      {counters.length > 0 ? <CounterStrip counters={counters} /> : null}
    </View>
  );
}

/** Dải chỉ số phẳng: icon + số cùng một dòng, nhãn bên dưới, vạch mảnh ngăn cách. */
export function CounterStrip({ counters, style }: { counters: HeaderCounter[]; style?: object }) {
  const c = useFlatColors();
  return (
    <View style={[styles.counters, { borderColor: c.line }, style]}>
      {counters.map(({ key, Icon, label, value, color, onPress, sub }, index) => (
        <TouchableOpacity key={key} activeOpacity={0.6} disabled={!onPress} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}${sub ? `, ${sub.text}` : ""}`} style={[styles.counter, index > 0 && { borderLeftWidth: 1, borderColor: c.line }]}>
          <View style={styles.counterValue}>
            <Icon size={17} color={color} />
            <Text style={[styles.counterNumber, { color }]}>{value}</Text>
          </View>
          <Text style={[styles.counterLabel, { color: c.label }]} numberOfLines={2}>{label}</Text>
          {sub ? <Text style={[styles.counterSub, { color: sub.color }]} numberOfLines={1}>{sub.text}</Text> : null}
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  back: { paddingTop: 5, paddingRight: 12 },
  titleBox: { flex: 1, paddingRight: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "800" },
  subtitle: { fontSize: 13, marginTop: 2 },
  actions: { flexDirection: "row", alignItems: "center", gap: 16, paddingTop: 6 },
  dot: { position: "absolute", top: -2, right: -2, width: 8, height: 8, borderRadius: 4 },
  counters: { flexDirection: "row", paddingVertical: 8, marginTop: 12, borderTopWidth: 1, borderBottomWidth: 1 },
  counter: { flex: 1, alignItems: "center", paddingVertical: 4 },
  counterValue: { flexDirection: "row", alignItems: "center", gap: 6 },
  counterNumber: { fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] },
  counterSub: { fontSize: 11, fontWeight: "700", marginTop: 1 },
  counterLabel: { fontSize: 12, fontWeight: "600", textAlign: "center" },
});
