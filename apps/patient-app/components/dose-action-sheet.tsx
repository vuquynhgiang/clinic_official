import { useEffect, useState } from "react";
import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";
import { BellRing, Check } from "lucide-react-native";
import { ACTION_SNOOZE, ACTION_TAKEN, type DoseData } from "@/lib/dose-actions";
import { FONT } from "@/lib/fonts";
import { runDoseAction } from "@/lib/notifications";
import { useOverview } from "@/lib/overview";
import { loadSettings } from "@/lib/reminder-store";
import { deviceStore } from "@/lib/storage";
import { useTheme } from "@/lib/theme";

/**
 * Hộp hiện khi bấm vào thông báo uống thuốc: tên buổi, các thuốc cần uống và hai nút "Đã uống" / "Nhắc lại sau N phút".
 * Nút của hệ điều hành trên thông báo chỉ hiện khi giữ hoặc vuốt xuống thông báo nên nhiều người không thấy; hộp này đưa chúng ra ngay trong app.
 * Bấm ra ngoài hoặc "Để sau" thì đóng, không ghi nhận gì.
 */
export function DoseActionSheet({ data, onClose }: { data: DoseData; onClose: () => void }) {
  const { colors } = useTheme();
  const { markDose } = useOverview();
  const [minutes, setMinutes] = useState(10);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadSettings(deviceStore).then((saved) => setMinutes(saved.medication.snoozeMinutes)); }, []);

  async function act(action: string) {
    setBusy(true);
    try {
      await runDoseAction(deviceStore, action, data);
      if (action === ACTION_TAKEN) markDose(data.noticeId, true);
    } finally { setBusy(false); onClose(); }
  }
  const title = data.title.replace("Đến giờ uống thuốc ", "Uống thuốc ");
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.5)" }} />
        <View style={{ borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, gap: 12, backgroundColor: colors.surface }}>
          <Text style={{ fontSize: 18, fontFamily: FONT.bold, color: colors.text }}>{title}</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, fontFamily: FONT.regular, color: colors.muted }}>{data.body}</Text>
          <TouchableOpacity activeOpacity={0.8} disabled={busy} onPress={() => void act(ACTION_TAKEN)} accessibilityRole="button" accessibilityLabel="Đã uống" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24, backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }}>
            <Check size={18} color={colors.onPrimary} />
            <Text style={{ fontSize: 15, fontFamily: FONT.semibold, color: colors.onPrimary }}>Đã uống</Text>
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.8} disabled={busy} onPress={() => void act(ACTION_SNOOZE)} accessibilityRole="button" accessibilityLabel={`Nhắc lại sau ${minutes} phút`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24, backgroundColor: colors.primaryTint, opacity: busy ? 0.6 : 1 }}>
            <BellRing size={18} color={colors.primaryDark} />
            <Text style={{ fontSize: 15, fontFamily: FONT.semibold, color: colors.primaryDark }}>Nhắc lại sau {minutes} phút</Text>
          </TouchableOpacity>
          <Pressable onPress={onClose} accessibilityRole="button" style={{ alignItems: "center", paddingVertical: 6 }}><Text style={{ fontSize: 14, fontFamily: FONT.regular, color: colors.muted }}>Để sau</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}
