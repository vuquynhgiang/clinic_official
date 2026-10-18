import { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useTheme } from "../../lib/theme";

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function toDateOnly(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDateOnly(value: string): Date {
  if (DATE_ONLY_PATTERN.test(value)) return new Date(`${value}T00:00:00`);
  return new Date();
}

export function formatDateOnlyDisplay(value: string): string {
  if (!DATE_ONLY_PATTERN.test(value)) return "";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export function DateField({ value, onChange, editable = true, placeholder = "Chọn ngày", variant = "box" }: {
  value: string;
  onChange: (value: string) => void;
  editable?: boolean;
  placeholder?: string;
  variant?: "box" | "underline";
}) {
  const { tokens } = useTheme();
  const [visible, setVisible] = useState(false);

  function handleValueChange(_event: unknown, selected: Date) {
    if (Platform.OS === "android") setVisible(false);
    onChange(toDateOnly(selected));
  }

  function handleDismiss() {
    if (Platform.OS === "android") setVisible(false);
  }

  return (
    <>
      <Pressable
        disabled={!editable}
        onPress={() => setVisible(true)}
        style={variant === "underline" ? [styles.underline, { borderBottomColor: tokens.inputBorder }] : [styles.field, { backgroundColor: editable ? tokens.surface : tokens.border, borderColor: tokens.inputBorder }]}
      >
        <Text style={[styles.text, variant === "underline" && styles.textLarge, { color: value ? tokens.text : tokens.muted }]}>{value ? formatDateOnlyDisplay(value) : placeholder}</Text>
      </Pressable>
      {visible && Platform.OS === "android" ? (
        <DateTimePicker value={parseDateOnly(value)} mode="date" display="default" onValueChange={handleValueChange} onDismiss={handleDismiss} />
      ) : null}
      {visible && Platform.OS === "ios" ? (
        <Modal visible transparent animationType="slide" onRequestClose={() => setVisible(false)}>
          <Pressable style={styles.backdrop} onPress={() => setVisible(false)} />
          <View style={[styles.sheet, { backgroundColor: tokens.background }]}>
            <View style={styles.sheetHeader}>
              <Pressable onPress={() => setVisible(false)}><Text style={{ color: tokens.primary, fontWeight: "700" }}>Xong</Text></Pressable>
            </View>
            <DateTimePicker value={parseDateOnly(value)} mode="date" display="spinner" onValueChange={handleValueChange} />
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, justifyContent: "center" },
  underline: { minHeight: 40, borderBottomWidth: 1, justifyContent: "center" },
  text: { fontSize: 14 },
  textLarge: { fontSize: 16 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 16 },
  sheetHeader: { flexDirection: "row", justifyContent: "flex-end", padding: 12 },
});
