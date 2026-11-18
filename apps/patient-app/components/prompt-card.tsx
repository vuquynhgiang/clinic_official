import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { ArrowRight, type LucideIcon } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

/** Thẻ nhắc việc trên Home (hoàn thiện hồ sơ, xác nhận hồ sơ trùng số): icon tròn, tiêu đề, mô tả, nội dung thêm và một nút hành động. */
export function PromptCard({ Icon, title, description, actionLabel, onAction, children }: { Icon: LucideIcon; title: string; description: string; actionLabel: string; onAction: () => void; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginTop: 12, borderRadius: 20, backgroundColor: colors.primaryTint, borderWidth: 1, borderColor: `${colors.primary}33`, padding: 16, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }}>
          <Icon size={22} color={colors.onPrimary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, lineHeight: 22, fontFamily: FONT.bold, color: colors.text }}>{title}</Text>
          <Text style={{ fontSize: 13, lineHeight: 18, fontFamily: FONT.regular, color: colors.muted }}>{description}</Text>
        </View>
      </View>
      {children}
      <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 46, borderRadius: 23, backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 })}>
        <Text style={{ fontSize: 15, fontFamily: FONT.semibold, color: colors.onPrimary }}>{actionLabel}</Text>
        <ArrowRight size={18} color={colors.onPrimary} />
      </Pressable>
    </View>
  );
}

/** Thanh tiến độ và các mục cần điền (đã có thì tô xanh có dấu tích). */
export function ProgressSteps({ steps, done }: { steps: Array<{ key: string; label: string; done: boolean }>; done: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: `${colors.primary}26` }}>
          <View style={{ width: `${Math.round((done / steps.length) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: colors.primary }} />
        </View>
        <Text style={{ fontSize: 12, fontFamily: FONT.bold, color: colors.primaryDark }}>{done}/{steps.length}</Text>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {steps.map((step) => (
          <View key={step.key} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: step.done ? colors.primary : colors.surface, borderWidth: 1, borderColor: step.done ? colors.primary : colors.border }}>
            <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: step.done ? colors.onPrimary : colors.muted }}>{step.done ? "✓" : "○"}  {step.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
