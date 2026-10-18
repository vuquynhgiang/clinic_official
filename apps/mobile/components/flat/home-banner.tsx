import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../../lib/theme";
import { HeaderActions } from "./header-actions";

const BANNER_LIGHT = require("../../assets/homecare/home-banner.png");
const BANNER_DARK = require("../../assets/homecare/home-banner-dark.png");
const BASE_WIDTH = 941;
const BASE_HEIGHT = 385;
const PAGE_LIGHT = "#FDFAF5";
const PAGE_DARK = "#0B0F19";
const TYPE_DELAY_MS = 95;
const HOLD_MS = 2600;

/** "Xin chào! Tôi là <tên>" gõ từng chữ, giữ một lúc rồi gõ lại. */
function useTypewriter(total: number) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setCount((current) => (current >= total ? 0 : current + 1)), count >= total ? HOLD_MS : TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [count, total]);
  return count;
}

/** Banner đầu Home (cổng từ homecare): minh hoạ + bong bóng chào gõ chữ, kèm chuông và menu. */
export function HomeBanner({ name }: { name: string }) {
  const { mode } = useTheme();
  const isDark = mode === "dark";
  const [width, setWidth] = useState(BASE_WIDTH);
  const scale = width / BASE_WIDTH;
  const textColor = isDark ? "#E6F4EE" : "#173D36";
  const subtitleColor = isDark ? "#9FB5B0" : "#8A8F8C";
  const page = isDark ? PAGE_DARK : PAGE_LIGHT;

  const first = "Xin chào!";
  const second = name ? `Tôi là ${name.replace(/,/g, "")}` : "";
  const typed = useTypewriter(first.length + second.length);
  const firstTyped = first.slice(0, typed);
  const secondTyped = second.slice(0, Math.max(typed - first.length, 0));

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ width: "100%", aspectRatio: BASE_WIDTH / BASE_HEIGHT, backgroundColor: page }}>
      <Image source={isDark ? BANNER_DARK : BANNER_LIGHT} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
      <LinearGradient pointerEvents="none" colors={isDark ? ["rgba(11,15,25,0)", page] : ["rgba(253,250,245,0)", page]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 36 * scale }} />
      <Text numberOfLines={1} style={{ position: "absolute", left: 430 * scale, top: 100 * scale, fontSize: 54 * scale, lineHeight: 72 * scale, color: textColor, fontWeight: "900" }}>{firstTyped}</Text>
      <View style={{ position: "absolute", left: 450 * scale, top: 172 * scale, width: 250 * scale }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: 32 * scale, lineHeight: 44 * scale, color: textColor, fontWeight: "800" }}>{secondTyped}</Text>
      </View>
      <View style={{ position: "absolute", left: 445 * scale, top: 262 * scale, width: 225 * scale }}>
        <Text style={{ fontSize: 25 * scale, lineHeight: 34 * scale, color: subtitleColor }}>Chúc bạn một ngày làm việc tốt lành!</Text>
      </View>
      <View style={{ position: "absolute", right: 20, top: 44 * scale }}>
        <HeaderActions />
      </View>
    </View>
  );
}
