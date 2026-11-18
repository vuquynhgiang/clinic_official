import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { HeartPulse } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeaderActions } from "@/components/header-actions";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

const TYPE_DELAY_MS = 95;
const HOLD_MS = 2600;

/** "Xin chào! Tôi là <tên>" gõ từng chữ, giữ một lúc rồi gõ lại (như banner Home của app TH Clinic). */
function useTypewriter(total: number) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setCount((current) => (current >= total ? 0 : current + 1)), count >= total ? HOLD_MS : TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [count, total]);
  return count;
}

/** Banner đầu Home: bong bóng chào gõ chữ trên nền xanh ngọc nhạt, kèm chuông thông báo và logo mở menu. */
export function HomeBanner({ name }: { name: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const first = "Xin chào!";
  const second = name ? name.replace(/,/g, "") : "";
  const typed = useTypewriter(first.length + second.length);
  const firstTyped = first.slice(0, typed);
  const secondTyped = second.slice(0, Math.max(typed - first.length, 0));
  return (
    <LinearGradient colors={[colors.primarySoft, colors.background]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 20 }}>
      <View style={{ alignItems: "flex-end" }}><HeaderActions /></View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 4 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
          <HeartPulse size={40} color={colors.primary} />
        </View>
        <View style={{ flex: 1, minHeight: 96, borderRadius: 24, borderBottomLeftRadius: 6, paddingHorizontal: 18, paddingVertical: 12, justifyContent: "center", backgroundColor: colors.primaryTint }}>
          <Text numberOfLines={1} style={{ fontSize: 28, lineHeight: 36, fontFamily: FONT.bold, color: colors.text }}>{firstTyped}</Text>
          {second ? <Text numberOfLines={1} style={{ fontSize: 18, lineHeight: 26, fontFamily: FONT.semibold, color: colors.primaryDark, minHeight: 26 }}>{secondTyped}</Text> : null}
          <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, fontFamily: FONT.regular, color: colors.muted, marginTop: 2 }}>Chúc bạn nhiều sức khỏe!</Text>
        </View>
      </View>
    </LinearGradient>
  );
}
