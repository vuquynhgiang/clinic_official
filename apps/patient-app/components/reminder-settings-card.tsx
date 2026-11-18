import { useEffect, useState } from "react";
import { Switch, View } from "react-native";
import { TimeField } from "@/components/date-time-field";
import { SingleSelectDropdown } from "@/components/filter-sheet";
import { AppText, Card, Field, Hint } from "@/components/ui";
import { nativeScheduler, remindersSupported, requestPermission } from "@/lib/notifications";
import { useOverview } from "@/lib/overview";
import { loadSettings, saveSettings } from "@/lib/reminder-store";
import { syncReminders } from "@/lib/reminder-sync";
import { DEFAULT_SETTINGS, MAX_REVISIT_DAYS, REVISIT_OFFSETS, SLOTS, SNOOZE_OPTIONS, type ReminderSettings } from "@/lib/reminders";
import { useSession } from "@/lib/session";
import { deviceStore } from "@/lib/storage";
import { useTheme } from "@/lib/theme";

/** Hẹn giờ gồm hai nhóm: nhắc uống thuốc (bật thì chọn giờ từng buổi) và nhắc tái khám (bật thì chọn nhắc trước mấy ngày và giờ nhắc). */
export function ReminderSettingsCard() {
  const { colors } = useTheme();
  const { patient, profiles } = useSession();
  const { reload: reloadOverview } = useOverview();
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_SETTINGS);
  const [message, setMessage] = useState<string | null>(null);
  const [customMode, setCustomMode] = useState(false);
  const [daysText, setDaysText] = useState("");
  useEffect(() => { void loadSettings(deviceStore).then((saved) => { setSettings(saved); setDaysText(String(saved.revisit.daysBefore)); setCustomMode(!REVISIT_OFFSETS.some((item) => item.days === saved.revisit.daysBefore)); }); }, []);

  async function apply(next: ReminderSettings, needsPermission = false) {
    setMessage(null);
    try {
      if (needsPermission && next.notifications && !(await requestPermission())) { setMessage("Chưa được phép gửi thông báo. Hãy bật thông báo cho ứng dụng trong Cài đặt của điện thoại."); return; }
      setSettings(next);
      await saveSettings(deviceStore, next);
      await syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler });
      void reloadOverview("refresh");
    } catch { setMessage("Chưa cập nhật được lịch nhắc, vui lòng thử lại."); }
  }

  const { medication, revisit } = settings;
  const CUSTOM = "custom";
  const custom = customMode || !REVISIT_OFFSETS.some((item) => item.days === revisit.daysBefore);
  const revisitChoice = custom ? CUSTOM : String(revisit.daysBefore);
  function chooseOffset(value: string) {
    if (value === CUSTOM) { setCustomMode(true); setDaysText(String(revisit.daysBefore)); return; }
    setCustomMode(false);
    void apply({ ...settings, revisit: { ...revisit, daysBefore: Number(value) } });
  }
  /** Chốt số ngày tự nhập khi xong ô nhập: rỗng hoặc quá giới hạn thì giữ giá trị đang lưu. */
  function commitDays() {
    const n = Number(daysText);
    if (daysText === "" || !Number.isInteger(n) || n < 0 || n > MAX_REVISIT_DAYS) { setDaysText(String(revisit.daysBefore)); return; }
    if (n !== revisit.daysBefore) void apply({ ...settings, revisit: { ...revisit, daysBefore: n } });
  }
  const header = (title: string, description: string, value: boolean, onChange: (on: boolean) => void) => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <View style={{ flex: 1 }}><AppText kind="heading">{title}</AppText><AppText kind="small">{description}</AppText></View>
      <Switch trackColor={{ true: colors.primary }} value={value} onValueChange={onChange} accessibilityLabel={title} />
    </View>
  );
  const example = revisit.daysBefore === 0 ? `Nhắc lúc ${revisit.time} đúng ngày hẹn tái khám.` : `Nhắc lúc ${revisit.time}, trước ngày hẹn tái khám ${revisit.daysBefore} ngày.`;

  return (
    <>
      {!remindersSupported ? <Hint>Nhắc chỉ chạy trên ứng dụng cài trên điện thoại.</Hint> : null}
      {!settings.notifications ? <Hint>Thông báo ngoài màn hình đang tắt (menu, Cài đặt, Thông báo). Các nhắc dưới đây chỉ có hiệu lực khi bật lại.</Hint> : null}
      <Card>
        {header("Nhắc uống thuốc", "Thông báo đúng giờ từng buổi uống theo toa đã bật nhắc.", medication.enabled, (on) => void apply({ ...settings, medication: { ...medication, enabled: on } }, on))}
        {medication.enabled ? (
          <>
            {SLOTS.map((slot) => (
              <TimeField key={slot.key} label={`Giờ nhắc buổi ${slot.label}`} value={medication.times[slot.key]} onChange={(time) => void apply({ ...settings, medication: { ...medication, times: { ...medication.times, [slot.key]: time } } })} />
            ))}
            <AppText kind="label">Nút "Nhắc lại" hẹn lại sau</AppText>
            <SingleSelectDropdown label="Nhắc lại sau" value={String(medication.snoozeMinutes)} onSelect={(value) => void apply({ ...settings, medication: { ...medication, snoozeMinutes: Number(value) } })}
              options={SNOOZE_OPTIONS.map((minutes) => ({ value: String(minutes), label: minutes === 60 ? "1 giờ" : `${minutes} phút` }))} />
            <Hint>Thông báo uống thuốc có nút "Đã uống" và "Nhắc lại sau {medication.snoozeMinutes} phút" (giữ hoặc vuốt xuống thông báo để thấy nút).</Hint>
          </>
        ) : null}
      </Card>
      <Card>
        {header("Nhắc tái khám", "Thông báo trước ngày hẹn tái khám của bác sĩ.", revisit.enabled, (on) => void apply({ ...settings, revisit: { ...revisit, enabled: on } }, on))}
        {revisit.enabled ? (
          <>
            <AppText kind="label">Nhắc vào thời điểm</AppText>
            <SingleSelectDropdown label="Nhắc vào thời điểm" value={revisitChoice} onSelect={chooseOffset}
              options={[...REVISIT_OFFSETS.map((item) => ({ value: String(item.days), label: item.label })), { value: CUSTOM, label: custom ? `Tùy chỉnh: trước ${revisit.daysBefore} ngày` : "Tùy chỉnh" }]} />
            {custom ? (
              <Field label={`Số ngày nhắc trước ngày hẹn (0 đến ${MAX_REVISIT_DAYS})`} value={daysText} onChangeText={(text) => setDaysText(text.replace(/\D/g, "").slice(0, 3))} keyboardType="number-pad" maxLength={3}
                onEndEditing={commitDays} onSubmitEditing={commitDays} error={daysText !== "" && Number(daysText) > MAX_REVISIT_DAYS ? `Tối đa ${MAX_REVISIT_DAYS} ngày.` : null} />
            ) : null}
            <TimeField label="Giờ nhắc" value={revisit.time} onChange={(time) => void apply({ ...settings, revisit: { ...revisit, time } })} />
            <Hint>{example}</Hint>
          </>
        ) : null}
      </Card>
      {message ? <Hint tone="danger">{message}</Hint> : null}
    </>
  );
}
