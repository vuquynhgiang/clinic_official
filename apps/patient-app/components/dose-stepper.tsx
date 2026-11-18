import { Pressable, Text, View } from "react-native";
import { Circle, CircleCheck } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import type { Notice } from "@/lib/reminders";
import { useTheme } from "@/lib/theme";

const NODE = 28;
const MAX_ROWS = 2;
const NODE_TOP = 12; // nút ngang dòng tiêu đề thẻ (cách mép trên 10)

/**
 * Các buổi uống thuốc hôm nay dạng stepper dọc: nút tròn phía trước mỗi thẻ, nối bằng đường kẻ; bấm nút để tick "đã uống".
 * Đường nối giữa hai buổi chuyển màu chủ đạo khi cả hai buổi đã uống, nên nhìn là biết tiến trình đã tới đâu.
 * Trong thẻ, thuốc xếp theo thời điểm uống (trước, trong, sau ăn...), mỗi toa một dòng gạch đầu dòng, thuốc cùng toa cách nhau dấu phẩy; tối đa 2 dòng toa, nhiều hơn thì "…".
 * Bấm vào thẻ để mở tab Toa thuốc, lọc đúng các toa của buổi đó.
 */
export function DoseStepper({ doses, taken, onToggle, onOpen }: { doses: Notice[]; taken: ReadonlySet<string>; onToggle: (id: string, taken: boolean) => void; onOpen: (dose: Notice) => void }) {
  const { colors } = useTheme();
  const linked = (a: number, b: number) => taken.has(doses[a].id) && taken.has(doses[b].id);
  return (
    <View>
      {doses.map((dose, index) => {
        const checked = taken.has(dose.id);
        const Icon = checked ? CircleCheck : Circle;
        // Dàn các nhóm thành dòng; chỉ giữ 2 dòng toa đầu, nhóm không còn dòng nào thì ẩn luôn nhãn nhóm.
        const rows = (dose.groups ?? []).flatMap((group) => group.items.map((item, i) => ({ header: i === 0 ? group.label : null, text: `${item.rxLabel}: ${item.meds.join(", ")}` })));
        const shownRows = rows.slice(0, MAX_ROWS);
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
            <Pressable onPress={() => onOpen(dose)} accessibilityRole="button" accessibilityLabel={`${title}, xem các toa thuốc`} style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "flex-start", paddingVertical: 10, opacity: pressed ? 0.85 : 1 })}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{title}</Text>
                {shownRows.map((row, i) => (
                  <View key={i}>
                    {row.header ? <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.primaryDark, marginTop: 4 }}>{row.header}</Text> : null}
                    <Text numberOfLines={2} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted, marginTop: 1 }}>• {row.text}</Text>
                  </View>
                ))}
                {rows.length > MAX_ROWS ? <Text style={{ fontSize: 14, fontFamily: FONT.semibold, color: colors.primary, marginTop: 2 }}>…</Text> : null}
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
