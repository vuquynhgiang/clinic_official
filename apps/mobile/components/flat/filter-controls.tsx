import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Calendar, type DateData } from "react-native-calendars";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react-native";
import { useTheme } from "../../lib/theme";
import { addCalendarDays, formatDateOnly } from "../../lib/dates";

/** Bảng lọc trượt từ dưới lên: tiêu đề, "Xóa lọc", nội dung các bộ lọc và nút "Hiện N kết quả". */
export function FilterSheet({ visible, hasFilter, resultCount, onClear, onClose, children }: {
  visible: boolean; hasFilter: boolean; resultCount: number; onClear: () => void; onClose: () => void; children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Đóng bộ lọc" />
        <SafeAreaView edges={["bottom"]} style={[styles.sheet, { backgroundColor: tokens.background }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: tokens.text }]}>Bộ lọc</Text>
            {hasFilter ? <Pressable onPress={onClear}><Text style={{ color: tokens.primary, fontWeight: "700" }}>Xóa lọc</Text></Pressable> : null}
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
          <Pressable onPress={onClose} style={({ pressed }) => [styles.apply, { backgroundColor: tokens.primary }, pressed && { opacity: 0.9 }]}>
            <Text style={[styles.applyText, { color: tokens.buttonText }]}>Hiện {resultCount} kết quả</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function FilterLabel({ children }: { children: ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={[styles.label, { color: tokens.muted }]}>{children}</Text>;
}

/** Dropdown chọn nhiều: ô tóm tắt, bấm để mở danh sách có ô tick. */
export function MultiSelectDropdown<T extends string>({ options, selected, onToggle, placeholder }: {
  options: { value: T; label: string }[]; selected: T[]; onToggle: (value: T) => void; placeholder: string;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const summary = selected.length === 0 ? placeholder : selected.length === 1 ? (options.find((option) => option.value === selected[0])?.label ?? placeholder) : `${selected.length} đã chọn`;
  return (
    <View>
      <Pressable onPress={() => setOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[styles.dropdown, { borderColor: open ? tokens.primary : tokens.border, backgroundColor: tokens.surface }]}>
        <Text style={[styles.dropdownText, { color: selected.length === 0 ? tokens.muted : tokens.text }]} numberOfLines={1}>{summary}</Text>
        {open ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
      </Pressable>
      {open ? (
        <View style={[styles.options, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
          {options.map((option, index) => {
            const checked = selected.includes(option.value);
            return (
              <Pressable key={option.value} onPress={() => onToggle(option.value)} accessibilityRole="checkbox" accessibilityState={{ checked }} style={[styles.option, index > 0 && { borderTopWidth: 1, borderTopColor: tokens.border }]}>
                <View style={[styles.checkbox, { borderColor: checked ? tokens.primary : tokens.inputBorder, backgroundColor: checked ? tokens.primary : "transparent" }]}>
                  {checked ? <Check size={14} color={tokens.buttonText} strokeWidth={3} /> : null}
                </View>
                <Text style={[styles.optionText, { color: tokens.text }]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export type DateRange = { from: string | null; to: string | null };

/** Chọn khoảng ngày trên lịch: bấm ngày đầu rồi ngày cuối (bấm lại để chọn khoảng mới). */
export function DateRangePicker({ value, onChange }: { value: DateRange; onChange: (next: DateRange) => void }) {
  const { tokens, mode } = useTheme();
  const [open, setOpen] = useState(false);
  const summary = value.from ? `${formatDateOnly(value.from)}${value.to ? ` – ${formatDateOnly(value.to)}` : " – …"}` : "Chọn khoảng ngày";

  const marked = useMemo(() => {
    const marks: Record<string, { startingDay?: boolean; endingDay?: boolean; color: string; textColor: string }> = {};
    if (!value.from) return marks;
    const end = value.to ?? value.from;
    for (let day = value.from, guard = 0; day <= end && guard < 800; day = addCalendarDays(day, 1), guard += 1) {
      marks[day] = { color: tokens.primary, textColor: tokens.buttonText, startingDay: day === value.from, endingDay: day === end };
    }
    return marks;
  }, [value, tokens]);

  function pressDay(day: DateData) {
    const date = day.dateString;
    if (!value.from || value.to) onChange({ from: date, to: null });
    else if (date < value.from) onChange({ from: date, to: value.from });
    else onChange({ from: value.from, to: date });
  }

  return (
    <View>
      <View style={[styles.dropdown, { borderColor: open ? tokens.primary : tokens.border, backgroundColor: tokens.surface }]}>
        <Pressable onPress={() => setOpen((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.rangeMain}>
          <Text style={[styles.dropdownText, { color: value.from ? tokens.text : tokens.muted }]} numberOfLines={1}>{summary}</Text>
          {open ? <ChevronUp size={18} color={tokens.muted} /> : <ChevronDown size={18} color={tokens.muted} />}
        </Pressable>
        {value.from ? (
          <Pressable onPress={() => onChange({ from: null, to: null })} hitSlop={8} accessibilityLabel="Xóa khoảng ngày" style={styles.rangeClear}>
            <X size={16} color={tokens.muted} />
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <View style={[styles.calendarBox, { borderColor: tokens.border, backgroundColor: tokens.surface }]}>
          <Calendar
            key={mode}
            markingType="period"
            markedDates={marked}
            onDayPress={pressDay}
            firstDay={1}
            theme={{
              calendarBackground: tokens.surface, dayTextColor: tokens.text, monthTextColor: tokens.text, textSectionTitleColor: tokens.muted,
              todayTextColor: tokens.primary, arrowColor: tokens.primary, textDisabledColor: tokens.muted, selectedDayTextColor: tokens.buttonText,
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Trong khoảng [from, to] (thiếu đầu nào thì không chặn đầu đó); ngày dạng YYYY-MM-DD hoặc ISO. */
export function inDateRange(dateValue: string, range: DateRange): boolean {
  const day = dateValue.slice(0, 10);
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12, maxHeight: "88%" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 20, fontWeight: "800" },
  body: { flexGrow: 0 },
  bodyContent: { gap: 8, paddingBottom: 4 },
  label: { fontSize: 12, fontWeight: "700", marginTop: 8 },
  apply: { borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  applyText: { fontSize: 15, fontWeight: "700" },
  dropdown: { flexDirection: "row", alignItems: "center", minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, gap: 8 },
  dropdownText: { flex: 1, fontSize: 15 },
  rangeMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46 },
  rangeClear: { padding: 4 },
  options: { borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  optionText: { flex: 1, fontSize: 15 },
  calendarBox: { borderWidth: 1, borderRadius: 14, overflow: "hidden", marginTop: 8, padding: 4 },
});
