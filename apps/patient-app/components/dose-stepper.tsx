import { Pressable, Text, View } from "react-native";
import { Circle, CircleCheck } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import type { Notice } from "@/lib/reminders";
import { useTheme } from "@/lib/theme";

const NODE = 28;
const NODE_TOP = 12; // nút ngang dòng tiêu đề thẻ (cách mép trên 10)

/**
 * Các buổi uống thuốc hôm nay dạng stepper dọc: nút tròn phía trước mỗi thẻ, nối bằng đường kẻ; bấm nút để tick "đã uống".
 * Đường nối giữa hai buổi chuyển màu chủ đạo khi cả hai buổi đã uống, nên nhìn là biết tiến trình đã tới đâu.
 * Bấm vào thẻ để mở tab Toa thuốc; mỗi thẻ ghi tên buổi và tối đa 2 thuốc, nhiều hơn thì "… Xem thêm".
 */
export function DoseStepper({ doses, taken, onToggle, onOpen }: { doses: Notice[]; taken: ReadonlySet<string>; onToggle: (id: string, taken: boolean) => void; onOpen: () => void }) {
  const { colors } = useTheme();
  const linked = (a: number, b: number) => taken.has(doses[a].id) && taken.has(doses[b].id);
  return (
    <View>
      {doses.map((dose, index) => {
        const checked = taken.has(dose.id);
        const Icon = checked ? CircleCheck : Circle;
        const lines = dose.lines ?? [dose.body];
        const title = dose.title.replace("Đến giờ uống thuốc ", "Uống thuốc ").replace(/ của .*$/, "");
        return (
          <View key={dose.id} style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: NODE, alignItems: "center" }}>
              <View style={{ width: 2, height: NODE_TOP - 2, backgroundColor: index > 0 && linked(index - 1, index) ? colors.primary : index > 0 ? colors.border : "transparent" }} />
              <Pressable onPress={() => onToggle(dose.id, !checked)} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={`${title}, ${checked ? "đã uống" : "chưa uống"}`}>
                <Icon size={NODE} color={checked ? colors.primary : colors.muted} />
              </Pressable>
              <View style={{ width: 2, flex: 1, marginTop: 2, backgroundColor: index < doses.length - 1 ? (linked(index, index + 1) ? colors.primary : colors.border) : "transparent" }} />
            </View>
            <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}, xem các toa thuốc`} style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "flex-start", paddingVertical: 10, opacity: pressed ? 0.85 : 1 })}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{title}</Text>
                {lines.slice(0, 2).map((text, i) => <Text key={i} numberOfLines={2} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted, marginTop: 2 }}>{text}</Text>)}
                {lines.length > 2 ? <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.primary, marginTop: 2 }}>… Xem thêm ({lines.length - 2})</Text> : null}
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
