import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Calendar, LocaleConfig, type DateData } from "react-native-calendars";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import { formatDate } from "@/lib/format";
import type { DateRange } from "@/lib/records";
import { useTheme } from "@/lib/theme";

LocaleConfig.locales.vi = {
  monthNames: ["Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4", "Tháng 5", "Tháng 6", "Tháng 7", "Tháng 8", "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12"],
  monthNamesShort: ["Th1", "Th2", "Th3", "Th4", "Th5", "Th6", "Th7", "Th8", "Th9", "Th10", "Th11", "Th12"],
  dayNames: ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"],
  dayNamesShort: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"],
  today: "Hôm nay",
};
LocaleConfig.defaultLocale = "vi";

/** Bảng lọc trượt từ dưới lên: tiêu đề, "Xóa lọc", nội dung các bộ lọc và nút "Hiện N kết quả" (cùng kiểu app TH Clinic). */
export function FilterSheet({ visible, hasFilter, resultCount, onClear, onClose, children }: { visible: boolean; hasFilter: boolean; resultCount: number; onClear: () => void; onClose: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" }} onPress={onClose} accessibilityLabel="Đóng bộ lọc" />
        <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12, maxHeight: "88%" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontFamily: FONT.bold, fontSize: 20, color: colors.text }}>Bộ lọc</Text>
            {hasFilter ? <Pressable onPress={onClear} accessibilityRole="button"><Text style={{ color: colors.primary, fontFamily: FONT.semibold }}>Xóa lọc</Text></Pressable> : null}
          </View>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingBottom: 4 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView>
          <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => ({ borderRadius: 14, paddingVertical: 15, alignItems: "center", backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 })}>
            <Text style={{ color: colors.onPrimary, fontFamily: FONT.semibold, fontSize: 15 }}>Hiện {resultCount} kết quả</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function FilterLabel({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ fontSize: 12, fontFamily: FONT.bold, color: colors.muted, marginTop: 8 }}>{children}</Text>;
}

/** Dropdown chọn nhiều: ô tóm tắt, bấm để mở danh sách có ô tick. */
export function MultiSelectDropdown({ options, selected, onToggle, placeholder }: { options: string[]; selected: string[]; onToggle: (value: string) => void; placeholder: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const summary = selected.length === 0 ? placeholder : selected.length === 1 ? selected[0] : `${selected.length} đã chọn`;
  return (
    <View>
      <Pressable onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: "row", alignItems: "center", minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, gap: 8, borderColor: open ? colors.primary : colors.border, backgroundColor: colors.surface }}>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: selected.length === 0 ? colors.muted : colors.text }}>{summary}</Text>
        {open ? <ChevronUp size={18} color={colors.muted} /> : <ChevronDown size={18} color={colors.muted} />}
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8, borderColor: colors.border, backgroundColor: colors.surface }}>
          {options.length === 0 ? <Text style={{ padding: 14, fontFamily: FONT.regular, color: colors.muted }}>Chưa có dữ liệu.</Text> : options.map((option, index) => {
            const checked = selected.includes(option);
            return (
              <Pressable key={option} onPress={() => onToggle(option)} accessibilityRole="checkbox" accessibilityState={{ checked }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: colors.border }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center", borderColor: checked ? colors.primary : colors.border, backgroundColor: checked ? colors.primary : "transparent" }}>
                  {checked ? <Check size={14} color={colors.onPrimary} strokeWidth={3} /> : null}
                </View>
                <Text style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: colors.text }}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Dropdown chọn một giá trị: ô hiện giá trị đang chọn, bấm để mở danh sách và chọn (chọn xong tự đóng). */
export function SingleSelectDropdown<T extends string>({ options, value, onSelect, label }: { options: Array<{ value: T; label: string }>; value: T; onSelect: (value: T) => void; label: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <View>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={`${label}: ${current?.label ?? ""}`} accessibilityState={{ expanded: open }} style={{ flexDirection: "row", alignItems: "center", minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, gap: 8, borderColor: open ? colors.primary : colors.border, backgroundColor: colors.surface }}>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: colors.text }}>{current?.label ?? "Chọn"}</Text>
        {open ? <ChevronUp size={18} color={colors.muted} /> : <ChevronDown size={18} color={colors.muted} />}
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8, borderColor: colors.border, backgroundColor: colors.surface }}>
          {options.map((option, index) => {
            const selected = option.value === value;
            return (
              <Pressable key={option.value} onPress={() => { onSelect(option.value); setOpen(false); }} accessibilityRole="radio" accessibilityState={{ selected }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: colors.border, backgroundColor: selected ? `${colors.primary}14` : "transparent" }}>
                <Text style={{ flex: 1, fontSize: 15, fontFamily: selected ? FONT.semibold : FONT.regular, color: colors.text }}>{option.label}</Text>
                {selected ? <Check size={16} color={colors.primary} strokeWidth={3} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const addDays = (day: string, days: number) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); };

/** Chọn khoảng ngày trên lịch: bấm ngày đầu rồi ngày cuối (bấm lại để chọn khoảng mới). */
export function DateRangePicker({ value, onChange }: { value: DateRange; onChange: (next: DateRange) => void }) {
  const { colors, dark } = useTheme();
  const [open, setOpen] = useState(false);
  const summary = value.from || value.to ? `${value.from ? formatDate(value.from) : "…"} – ${value.to ? formatDate(value.to) : "…"}` : "Chọn khoảng ngày";

  const marked = useMemo(() => {
    const marks: Record<string, { startingDay?: boolean; endingDay?: boolean; color: string; textColor: string }> = {};
    if (!value.from) return marks;
    const end = value.to ?? value.from;
    for (let day = value.from, guard = 0; day <= end && guard < 800; day = addDays(day, 1), guard += 1) marks[day] = { color: colors.primary, textColor: colors.onPrimary, startingDay: day === value.from, endingDay: day === end };
    return marks;
  }, [value, colors]);

  function pressDay(day: DateData) {
    const date = day.dateString;
    if (!value.from || value.to) onChange({ from: date, to: null });
    else if (date < value.from) onChange({ from: date, to: value.from });
    else onChange({ from: value.from, to: date });
  }

  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, gap: 8, borderColor: open ? colors.primary : colors.border, backgroundColor: colors.surface }}>
        <Pressable onPress={() => setOpen((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: value.from ? colors.text : colors.muted }}>{summary}</Text>
          {open ? <ChevronUp size={18} color={colors.muted} /> : <ChevronDown size={18} color={colors.muted} />}
        </Pressable>
        {value.from || value.to ? <Pressable onPress={() => onChange({ from: null, to: null })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Xóa khoảng ngày" style={{ padding: 4 }}><X size={16} color={colors.muted} /></Pressable> : null}
      </View>
      {open ? (
        <View style={{ borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8, padding: 4, borderColor: colors.border, backgroundColor: colors.surface }}>
          <Calendar key={dark ? "dark" : "light"} markingType="period" markedDates={marked} onDayPress={pressDay} firstDay={1}
            theme={{ calendarBackground: colors.surface, dayTextColor: colors.text, monthTextColor: colors.text, textSectionTitleColor: colors.muted, todayTextColor: colors.primary, arrowColor: colors.primary, textDisabledColor: colors.muted, selectedDayTextColor: colors.onPrimary }} />
        </View>
      ) : null}
    </View>
  );
}
