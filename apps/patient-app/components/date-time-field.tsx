import { useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { CalendarDays, Clock, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatDate } from "@/lib/format";
import { isValidTime, todayLocal } from "@/lib/reminders";
import { useTheme } from "@/lib/theme";

const two = (n: number) => String(n).padStart(2, "0");
/** "2001-05-02" thành Date theo giờ máy (12:00 để không lệch ngày theo múi giờ). */
const isoToDate = (iso: string | null, fallback: Date) => { if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fallback; const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const dateToIso = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const timeToDate = (time: string) => { const [h, m] = (isValidTime(time) ? time : "00:00").split(":").map(Number); const date = new Date(); date.setHours(h, m, 0, 0); return date; };
const dateToTime = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;

type PickerMode = "date" | "time";

/** Hàng chọn kiểu ô gạch dưới: nhãn nhỏ phía trên, giá trị ở dưới, bấm để mở bộ chọn của hệ điều hành. */
function PickerRow({ label, display, placeholder, Icon, onOpen, onClear, error }: { label: string; display: string | null; placeholder: string; Icon: typeof CalendarDays; onOpen: () => void; onClear?: () => void; error?: string | null }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <AppText kind="label">{label}</AppText>
      <View style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: error ? colors.danger : colors.border }}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${label}: ${display ?? "chưa chọn"}. Bấm để chọn`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 }}>
          <Icon size={18} color={colors.primary} />
          <Text style={{ flex: 1, fontSize: 16, fontFamily: FONT.regular, color: display ? colors.text : colors.muted }}>{display ?? placeholder}</Text>
        </Pressable>
        {display && onClear ? <Pressable onPress={onClear} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Xóa ${label.toLowerCase()}`} style={{ padding: 4 }}><X size={16} color={colors.muted} /></Pressable> : null}
      </View>
      {error ? <AppText kind="small" style={{ color: colors.danger }}>{error}</AppText> : null}
    </View>
  );
}

/** Bộ chọn: Android mở hộp thoại hệ thống; iOS mở bảng trượt từ dưới lên có bánh xe chọn và nút Xong. */
function usePicker(mode: PickerMode, current: Date, onPick: (date: Date) => void, limits?: { min?: Date; max?: Date }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(current);

  function show() {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({ value: current, mode, is24Hour: true, minimumDate: limits?.min, maximumDate: limits?.max, onChange: (event: DateTimePickerEvent, date?: Date) => { if (event.type === "set" && date) onPick(date); } });
      return;
    }
    setDraft(current); setOpen(true);
  }

  const sheet = Platform.OS === "ios" ? (
    <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)" }} onPress={() => setOpen(false)} accessibilityLabel="Đóng" />
        <SafeAreaView edges={["bottom"]} style={{ backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" hitSlop={8}><Text style={{ fontSize: 15, fontFamily: FONT.semibold, color: colors.muted }}>Hủy</Text></Pressable>
            <Pressable onPress={() => { onPick(draft); setOpen(false); }} accessibilityRole="button" accessibilityLabel="Xong" hitSlop={8}><Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.primary }}>Xong</Text></Pressable>
          </View>
          <DateTimePicker value={draft} mode={mode} display="spinner" locale="vi-VN" is24Hour minimumDate={limits?.min} maximumDate={limits?.max} themeVariant={colors.background === "#FFFFFF" ? "light" : "dark"} textColor={colors.text}
            onChange={(_: DateTimePickerEvent, date?: Date) => { if (date) setDraft(date); }} />
        </SafeAreaView>
      </View>
    </Modal>
  ) : null;
  return { show, sheet };
}

/** Chọn ngày (ví dụ ngày sinh): hiện dd/mm/yyyy, lưu YYYY-MM-DD; không cho chọn ngày trong tương lai. */
export function DateField({ label, value, onChange, placeholder = "Chọn ngày" }: { label: string; value: string | null; onChange: (iso: string | null) => void; placeholder?: string }) {
  const today = new Date();
  const picker = usePicker("date", isoToDate(value, new Date(1990, 0, 1, 12)), (date) => onChange(dateToIso(date)), { min: new Date(1900, 0, 1), max: isoToDate(todayLocal(today), today) });
  return (
    <>
      <PickerRow label={label} display={value ? formatDate(value) : null} placeholder={placeholder} Icon={CalendarDays} onOpen={picker.show} onClear={() => onChange(null)} />
      {picker.sheet}
    </>
  );
}

/** Chọn giờ: hiện và lưu HH:mm (24 giờ). */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const picker = usePicker("time", timeToDate(value), (date) => onChange(dateToTime(date)));
  return (
    <>
      <PickerRow label={label} display={value} placeholder="Chọn giờ" Icon={Clock} onOpen={picker.show} />
      {picker.sheet}
    </>
  );
}
