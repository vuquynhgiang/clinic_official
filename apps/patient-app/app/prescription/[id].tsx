import { useCallback, useEffect, useState } from "react";
import { Switch, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { AppText, Card, Chip, Hint, Loading, Screen } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/format";
import { nativeScheduler, remindersSupported, requestPermission } from "@/lib/notifications";
import type { TimelineItem } from "@/lib/patient-api";
import { loadPlan, loadSettings, savePlan } from "@/lib/reminder-store";
import { syncReminders } from "@/lib/reminder-sync";
import { DEFAULT_SETTINGS, doseTimes, prescriptionNotices, todayLocal, type PrescriptionPlan, type ReminderSettings } from "@/lib/reminders";
import { useOverview } from "@/lib/overview";
import { useSession } from "@/lib/session";
import { deviceStore } from "@/lib/storage";
import { useTheme } from "@/lib/theme";
import { useLoad } from "@/lib/use-load";

/** Mã đơn thuốc quốc gia 14 ký tự, chia nhóm cho dễ đọc. */
const groupCode = (code: string) => code.replace(/(.{5})(.{5})(.*)/, "$1 $2 $3").trim();

type Rx = Extract<TimelineItem, { type: "PRESCRIPTION" }>;

/** Bật nhắc uống thuốc cho riêng toa này: chọn ngày bắt đầu đợt dùng thuốc, xem trước lần nhắc kế tiếp. */
function ReminderCard({ item }: { item: Rx }) {
  const { patient, profile, profiles } = useSession();
  const { colors } = useTheme();
  const { reload: reloadOverview } = useOverview();
  const [plan, setPlan] = useState<PrescriptionPlan | null>(null);
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_SETTINGS);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const visitDate = item.payload.visitDate || item.occurredAt.slice(0, 10);
  const possible = item.payload.lines.some((line) => doseTimes(line).length > 0);

  useEffect(() => { void (async () => { setPlan(await loadPlan(deviceStore, item.id)); setSettings(await loadSettings(deviceStore)); })(); }, [item.id]);

  const apply = useCallback(async (next: PrescriptionPlan) => {
    setBusy(true); setMessage(null);
    try {
      if (next.enabled && !(await requestPermission())) { setMessage("Chưa được phép gửi thông báo. Hãy bật thông báo cho ứng dụng trong Cài đặt của điện thoại rồi thử lại."); return; }
      await savePlan(deviceStore, item.id, next); setPlan(next);
      await syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler });
      void reloadOverview("refresh");
    } catch { setMessage("Chưa cập nhật được lịch nhắc, vui lòng thử lại."); }
    finally { setBusy(false); }
  }, [item.id, patient, profiles, reloadOverview]);

  if (!possible) return (
    <Card><AppText kind="heading">Nhắc uống thuốc</AppText><Hint>Toa này chưa có liều và số ngày dùng rõ ràng nên không tạo được nhắc. Hãy hỏi bác sĩ hoặc dược sĩ.</Hint></Card>
  );
  const start = plan?.startDate ?? visitDate;
  const owner = profile && profile.relation !== "SELF" ? profile.fullName : null;
  const upcoming = plan?.enabled ? prescriptionNotices({ id: item.id, profileId: profile?.id ?? "", profileName: owner, payload: item.payload }, plan, settings, new Date()) : [];
  const today = todayLocal(new Date());
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <View style={{ flex: 1 }}><AppText kind="heading">Nhắc uống thuốc</AppText></View>
        <Switch trackColor={{ true: colors.primary }} value={plan?.enabled === true} disabled={busy || !remindersSupported} onValueChange={(on) => void apply({ enabled: on, startDate: start })} accessibilityLabel="Nhắc uống thuốc" />
      </View>
      {!remindersSupported ? <Hint>Nhắc uống thuốc chỉ chạy trên ứng dụng cài trên điện thoại.</Hint> : null}
      {plan?.enabled ? (
        <>
          <AppText kind="label">Bắt đầu từ</AppText>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Chip label="Ngày kê toa" active={plan.startDate === visitDate} onPress={() => void apply({ enabled: true, startDate: visitDate })} />
            <Chip label="Hôm nay" active={plan.startDate === today && visitDate !== today} onPress={() => void apply({ enabled: true, startDate: today })} />
          </View>
          <Hint>{upcoming.length > 0 ? `Còn ${upcoming.length} lần nhắc. Lần kế tiếp: ${formatDateTime(upcoming[0].at.toISOString())}.` : "Không còn lần nhắc nào sắp tới. Nếu bạn mua thuốc muộn, chọn \"Hôm nay\"."}</Hint>
        </>
      ) : <Hint>Bật để nhận thông báo đúng giờ từng buổi uống. Chỉnh giờ trong menu: Cài đặt, Hẹn giờ.</Hint>}
      {plan?.enabled && !settings.medication.enabled ? <Hint>Nhắc uống thuốc đang tắt chung trong Cài đặt, Hẹn giờ nên chưa có thông báo nào.</Hint> : null}
      {message ? <Hint tone="danger">{message}</Hint> : null}
    </Card>
  );
}

/** Chi tiết một toa: từng thuốc, cách dùng, số lượng, và mã QR để xuất trình khi mua thuốc. */
export default function PrescriptionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { patient } = useSession();
  const { colors } = useTheme();
  const { data, error, loading } = useLoad(() => patient.prescription(String(id)), [id]);

  if (loading && !data) return <Screen title="Toa thuốc"><Loading /></Screen>;
  if (!data) return <Screen title="Toa thuốc"><Hint tone="danger">{error ?? "Không tìm thấy toa thuốc."}</Hint></Screen>;
  const p = data.payload;
  return (
    <Screen title="Toa thuốc">
      <View style={{ gap: 2 }}>
        <AppText kind="title">Toa ngày {formatDate(p.visitDate || data.occurredAt)}</AppText>
        {data.clinicName ? <AppText kind="muted">{data.clinicName}</AppText> : null}
      </View>
      {p.lines.map((line, index) => (
        <Card key={index}>
          <AppText kind="heading">{line.medicineName}</AppText>
          {line.activeIngredient ? <AppText kind="small">{[line.activeIngredient, line.strength].filter(Boolean).join(" · ")}</AppText> : null}
          {line.usage ? <AppText kind="body">{line.usage}</AppText> : <AppText kind="muted">Chưa có hướng dẫn liều, hỏi bác sĩ hoặc dược sĩ.</AppText>}
          <AppText kind="muted">Số lượng: {line.quantity} {line.unit.toLowerCase()}</AppText>
          {line.notes ? <AppText kind="muted">Ghi chú: {line.notes}</AppText> : null}
        </Card>
      ))}
      <ReminderCard item={data} />
      {p.nationalCodes.length > 0 ? (
        <Card>
          <AppText kind="heading">Mã đơn thuốc quốc gia</AppText>
          <Hint>Đưa mã này cho nhà thuốc khi mua thuốc theo toa.</Hint>
          {p.nationalCodes.map((code) => (
            <View key={code} style={{ alignItems: "center", gap: 8, paddingVertical: 8 }}>
              <View style={{ backgroundColor: "#FFFFFF", padding: 10, borderRadius: 8 }}><QRCode value={code} size={160} /></View>
              <AppText kind="mono" selectable style={{ letterSpacing: 1, fontSize: 16 }}>{groupCode(code)}</AppText>
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
