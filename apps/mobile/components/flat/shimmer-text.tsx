import { useEffect, useRef } from "react";
import { Animated, Easing, Text, type TextStyle } from "react-native";

const SWEEP_MS = 1400;
const BAND = 0.28; // chiều rộng dải sáng, tính theo tỉ lệ chiều dài chữ

/** Dải sáng xanh bạc hà lướt qua từng chữ rồi nghỉ tới lượt quét kế tiếp (cổng từ homecare). */
export function ShimmerText({ children, color, glow = "#2BD4A3", intervalMs = 4000, style }: {
  children: string; color: string; glow?: string; intervalMs?: number; style?: TextStyle;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const letters = Array.from(children);
  const last = Math.max(letters.length - 1, 1);

  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: SWEEP_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      Animated.delay(Math.max(intervalMs - SWEEP_MS, 0)),
      Animated.timing(progress, { toValue: 0, duration: 0, useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [progress, intervalMs]);

  return (
    <Text style={[{ color }, style]}>
      {letters.map((letter, index) => {
        const f = index / last;
        const peak = (f + BAND) / (1 + 2 * BAND);
        const width = BAND / (1 + 2 * BAND);
        const start = Math.max(peak - width, 0);
        const end = Math.min(peak + width, 1);
        const inputRange = [0, start, peak, end, 1].filter((value, i, all) => i === 0 || value > all[i - 1]);
        const outputRange = inputRange.map((value) => (value === peak ? glow : color));
        return <Animated.Text key={`${letter}-${index}`} style={{ color: progress.interpolate({ inputRange, outputRange, extrapolate: "clamp" }) }}>{letter}</Animated.Text>;
      })}
    </Text>
  );
}
