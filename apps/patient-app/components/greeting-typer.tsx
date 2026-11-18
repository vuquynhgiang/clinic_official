import { useEffect, useState } from "react";
import { Text } from "react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

const TYPE_MS = 95;
const HOLD_MS = 2600;
const BLANK_MS = 700;

/** Lời chào hiện từng chữ, giữ một lúc rồi tắt hết (trống một nhịp) và hiện lại từ đầu, lặp mãi như lời chào gõ chữ cũ của Home. */
export function GreetingTyper({ text }: { text: string }) {
  const { colors } = useTheme();
  const [count, setCount] = useState(0);

  useEffect(() => {
    const delay = count >= text.length ? HOLD_MS : count === 0 ? BLANK_MS : TYPE_MS;
    const timer = setTimeout(() => setCount((current) => (current >= text.length ? 0 : current + 1)), delay);
    return () => clearTimeout(timer);
  }, [count, text.length]);

  return <Text numberOfLines={1} accessibilityLabel={text} style={{ fontSize: 20, fontFamily: FONT.bold, letterSpacing: -0.3, color: colors.primaryDark }}>{text.slice(0, count)}</Text>;
}
