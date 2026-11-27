import { useCallback, useEffect, useState } from "react";
import { clinicLabel } from "@/lib/records";
import { Pressable, ScrollView, Switch, Text, TouchableOpacity, View } from "react-native";
import { Circle, CircleCheck, CirclePause, CircleSlash, Play, QrCode } from "lucide-react-native";
import { router, useLocalSearchParams } from "expo-router";
import { DateField } from "@/components/date-time-field";
import { MedicineThumb } from "@/components/medicine-thumb";
import { GroupTitle } from "@/components/flat-ui";
import { TabStrip } from "@/components/tab-strip";
import { Chip, confirmAction, Hint, Loading, Screen, Tag } from "@/components/ui";
import { loadTaken, setTaken } from "@/lib/dose-actions";
import { FONT } from "@/lib/fonts";
import { formatDate, formatDateTime } from "@/lib/format";
import { nativeScheduler, remindersSupported, requestPermission } from "@/lib/notifications";
import { lineImages, type TimelineItem } from "@/lib/patient-api";
import { loadPlan, loadSettings, savePlan } from "@/lib/reminder-store";
import { syncReminders } from "@/lib/reminder-sync";
import { courseSchedule, DEFAULT_SETTINGS, doseId, doseTimes, prescriptionNotices, resolvePlan, SLOTS, slotMedicines, todayLocal, trackingPlan, type PrescriptionPlan, type ReminderSettings } from "@/lib/reminders";
import { useOverview } from "@/lib/overview";
import { loadStopped, RX_STATUS_LABEL, rxStatus, setStopped, type RxStatus } from "@/lib/rx-status";
import { useSession } from "@/lib/session";
import { deviceStore } from "@/lib/storage";
import { useTheme } from "@/lib/theme";
import { useLoad } from "@/lib/use-load";

/** Mã đơn thuốc quốc gia 14 ký tự, chia nhóm cho dễ đọc. */
const groupCode = (code: string) => code.replace(/(.{5})(.{5})(.*)/, "$1 $2 $3").trim();
/** Chữ cái đầu của tối đa hai từ đầu trong tên phòng khám, thay cho logo khi chưa có logo. */
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join("");

type Rx = Extract<TimelineItem, { type: "PRESCRIPTION" }>;

/** Tab trong chi tiết toa: toàn bộ thuốc của toa (như trước) hoặc chỉ thuốc có lịch uống vào một buổi, xếp theo thời điểm uống. */
const TABS = [{ key: "all", label: "Toa thuốc" }, ...SLOTS.map((slot) => ({ key: slot.key, label: slot.label[0].toUpperCase() + slot.label.slice(1) }))] as const;
type TabKey = (typeof TABS)[number]["key"];
const doseText = (dose: number) => String(Math.round(dose * 100) / 100).replace(".", ",");

/** Nhóm "Nhắc uống thuốc" của riêng toa này: công tắc ở góc phải tiêu đề, chọn ngày bắt đầu đợt dùng thuốc, xem trước lần nhắc kế tiếp. Toa đã dừng dùng thì không cho bật. */
function ReminderSection({ item, stopped, onChanged }: { item: Rx; stopped: boolean; onChanged: () => void }) {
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
      await savePlan(deviceStore, item.id, next); setPlan(next); onChanged();
      await syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler });
      void reloadOverview("refresh");
    } catch { setMessage("Chưa cập nhật được lịch nhắc, vui lòng thử lại."); }
    finally { setBusy(false); }
  }, [item.id, patient, profiles, reloadOverview, onChanged]);

  if (stopped) return <><GroupTitle title="Nhắc uống thuốc" /><Hint>Toa này đã dừng dùng nên nhắc uống thuốc được tắt. Bấm "Dùng lại toa này" ở cuối trang nếu bạn dùng tiếp.</Hint></>;
  if (!possible) return <><GroupTitle title="Nhắc uống thuốc" /><Hint>Toa này chưa có liều và số ngày dùng rõ ràng nên không tạo được nhắc. Hãy hỏi bác sĩ hoặc dược sĩ.</Hint></>;
  const resolved = resolvePlan({ payload: item.payload }, plan, false, new Date());
  const start = resolved.startDate;
  const owner = profile && profile.relation !== "SELF" ? profile.fullName : null;
  const upcoming = resolved.enabled ? prescriptionNotices({ id: item.id, profileId: profile?.id ?? "", profileName: owner, payload: item.payload }, resolved, settings, new Date()) : [];
  const today = todayLocal(new Date());
  return (
    <>
      <GroupTitle title="Nhắc uống thuốc" right={<Switch trackColor={{ true: colors.primary }} value={resolved.enabled} disabled={busy || !remindersSupported} onValueChange={(on) => void apply({ enabled: on, startDate: start })} accessibilityLabel="Nhắc uống thuốc" />} />
      {!remindersSupported ? <Hint>Nhắc uống thuốc chỉ chạy trên ứng dụng cài trên điện thoại.</Hint> : null}
      {resolved.enabled ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontFamily: FONT.regular, color: colors.muted }}>Bắt đầu từ</Text>
            <Chip label="Ngày kê toa" active={resolved.startDate === visitDate} onPress={() => void apply({ enabled: true, startDate: visitDate })} />
            <Chip label="Hôm nay" active={resolved.startDate === today && visitDate !== today} onPress={() => void apply({ enabled: true, startDate: today })} />
          </View>
          <DateField label="Hoặc chọn ngày bắt đầu cụ thể" value={resolved.startDate} onChange={(iso) => void apply({ enabled: true, startDate: iso ?? visitDate })} />
          <Hint>{upcoming.length > 0 ? `Còn ${upcoming.length} lần nhắc. Lần kế tiếp: ${formatDateTime(upcoming[0].at.toISOString())}.` : "Không còn lần nhắc nào sắp tới. Nếu bạn mua thuốc muộn, chọn \"Hôm nay\"."}</Hint>
        </View>
      ) : <Hint>Bật để nhận thông báo đúng giờ từng buổi uống. Chỉnh giờ trong menu: Cài đặt, Hẹn giờ.</Hint>}
      {resolved.enabled && !settings.medication.enabled ? <Hint>Nhắc uống thuốc đang tắt chung trong Cài đặt, Hẹn giờ nên chưa có thông báo nào.</Hint> : null}
      {message ? <Hint tone="danger">{message}</Hint> : null}
    </>
  );
}

/** Lưới theo dõi uống thuốc của toa: mỗi ngày của đợt dùng thuốc một dòng, mỗi buổi một cột; bấm ô (đến hôm nay) để tick hoặc bỏ tick "đã uống". Dấu tick tính theo buổi nên cũng áp dụng cho các toa khác cùng buổi. */
function DoseTracker({ item }: { item: Rx }) {
  const { profile } = useSession();
  const { colors } = useTheme();
  const { reload: reloadOverview } = useOverview();
  const [plan, setPlan] = useState<PrescriptionPlan | null>(null);
  const [stoppedFlag, setStoppedFlag] = useState(false);
  const [taken, setTakenIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { void (async () => {
    const [saved, flags, log] = await Promise.all([loadPlan(deviceStore, item.id), loadStopped(deviceStore, [item.id]), loadTaken(deviceStore)]);
    setPlan(saved); setStoppedFlag(flags.has(item.id)); setTakenIds(new Set(log.map((entry) => entry.id)));
  })(); }, [item.id]);

  const today = todayLocal(new Date());
  const start = trackingPlan({ payload: item.payload }, plan, stoppedFlag, new Date()).startDate;
  const days = courseSchedule(item, start);
  const columns = SLOTS.filter((slot) => days.some((day) => day.slots.includes(slot.key)));
  if (days.length === 0) return null;
  const profileId = profile?.id ?? "";
  const total = days.reduce((sum, day) => sum + day.slots.length, 0);
  const done = days.reduce((sum, day) => sum + day.slots.filter((slot) => taken.has(doseId(profileId, day.date, slot))).length, 0);

  function toggle(id: string, on: boolean) {
    setTakenIds((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
    void setTaken(deviceStore, id, on, new Date()).then(() => reloadOverview("quiet"));
  }
  const cell = { width: 52, alignItems: "center" as const };
  return (
    <>
      <GroupTitle title={`Theo dõi uống thuốc (${done}/${total} buổi)`} />
      <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6 }}>
        <Text style={{ flex: 1, fontSize: 12, fontFamily: FONT.semibold, color: colors.muted }}>Ngày</Text>
        {columns.map((slot) => <Text key={slot.key} style={[cell, { textAlign: "center", fontSize: 12, fontFamily: FONT.semibold, color: colors.muted }]}>{slot.label[0].toUpperCase() + slot.label.slice(1)}</Text>)}
      </View>
      {days.map((day) => {
        const isToday = day.date === today;
        const [, month, dayOfMonth] = day.date.split("-");
        return (
          <View key={day.date} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ flex: 1, fontSize: 14, fontFamily: isToday ? FONT.bold : FONT.regular, color: isToday ? colors.primary : colors.text }}>{dayOfMonth}/{month}{isToday ? "  · hôm nay" : ""}</Text>
            {columns.map((slot) => {
              // Ngày/buổi này toa không có liều: nút bị vô hiệu hóa.
              if (!day.slots.includes(slot.key)) return <Pressable key={slot.key} disabled accessibilityRole="checkbox" accessibilityState={{ disabled: true }} accessibilityLabel={`Buổi ${slot.label} ngày ${dayOfMonth}/${month}, toa không có liều`} style={[cell, { paddingVertical: 4, opacity: 0.3 }]}><CircleSlash size={24} color={colors.muted} /></Pressable>;
              const id = doseId(profileId, day.date, slot.key);
              const checked = taken.has(id);
              const future = day.date > today;
              const Icon = checked ? CircleCheck : Circle;
              return (
                <Pressable key={slot.key} disabled={future} onPress={() => toggle(id, !checked)} hitSlop={4} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: future }} accessibilityLabel={`Buổi ${slot.label} ngày ${dayOfMonth}/${month}, ${checked ? "đã uống" : "chưa uống"}`} style={[cell, { paddingVertical: 4, opacity: future ? 0.35 : 1 }]}>
                  <Icon size={24} color={checked ? colors.primary : colors.muted} />
                </Pressable>
              );
            })}
          </View>
        );
      })}
      <Hint>Đánh dấu theo buổi, áp dụng cho mọi toa cùng buổi và đồng bộ với nút "Đã uống" trên thông báo.</Hint>
    </>
  );
}

/** Nút Dừng dùng (có xác nhận) hoặc Dùng lại ở cuối màn, cùng kiểu nút Đăng xuất ở menu. Dừng dùng tắt luôn nhắc uống thuốc của toa này. */
function StatusAction({ status, onChange }: { status: RxStatus; onChange: (stopped: boolean) => Promise<void> }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  if (status === "DONE") return <Hint>Đã hết số ngày dùng ghi trên toa.</Hint>;
  const stop = status === "ACTIVE";
  const tint = stop ? colors.dangerTint : colors.primaryTint;
  const ink = stop ? colors.danger : colors.primaryDark;
  async function change() {
    if (stop && !(await confirmAction("Dừng dùng toa thuốc này?", "Toa được đánh dấu là dừng dùng và các nhắc uống thuốc của toa sẽ tắt. Bạn có thể bấm Dùng lại bất cứ lúc nào.", "Dừng dùng"))) return;
    setBusy(true);
    try { await onChange(stop); } finally { setBusy(false); }
  }
  return (
    <TouchableOpacity activeOpacity={0.8} disabled={busy} onPress={() => void change()} accessibilityRole="button" accessibilityLabel={stop ? "Dừng dùng toa này" : "Dùng lại toa này"}
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24, backgroundColor: tint, marginTop: 24, opacity: busy ? 0.5 : 1 }}>
      {stop ? <CirclePause size={18} color={ink} /> : <Play size={18} color={ink} />}
      <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: ink }}>{stop ? "Dừng dùng toa này" : "Dùng lại toa này"}</Text>
    </TouchableOpacity>
  );
}

/** Chi tiết một toa, dựng phẳng như Home: đầu toa (ngày, đơn vị, mã phiếu khám, trạng thái), danh sách thuốc, nhắc uống thuốc và mã QR để xuất trình khi mua thuốc. */
export default function PrescriptionDetail() {
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const { patient, profiles } = useSession();
  const { colors } = useTheme();
  const { reload: reloadOverview } = useOverview();
  const { data, error, loading } = useLoad(() => patient.prescription(String(id)), [id]);
  // Mở từ danh sách đang lọc theo một buổi thì vào thẳng tab buổi đó.
  const [tab, setTab] = useState<TabKey>(() => (SLOTS.some((slot) => slot.key === tabParam) ? (tabParam as TabKey) : "all"));
  // Đổi ngày bắt đầu/bật nhắc ở khối Nhắc uống thuốc thì lưới theo dõi phía trên tải lại theo kế hoạch mới.
  const [planVersion, setPlanVersion] = useState(0);
  const onPlanChanged = useCallback(() => setPlanVersion((version) => version + 1), []);
  const [stopped, setStoppedState] = useState(false);
  useEffect(() => { void loadStopped(deviceStore, [String(id)]).then((set) => setStoppedState(set.has(String(id)))); }, [id]);

  /** Lưu trạng thái dừng/dùng lại rồi tính lại lịch thông báo (toa dừng dùng không được nhắc). */
  async function changeStopped(next: boolean) {
    await setStopped(deviceStore, String(id), next);
    setStoppedState(next);
    await syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler });
    void reloadOverview("refresh");
  }

  if (loading && !data) return <Screen title="Toa thuốc"><Loading /></Screen>;
  if (!data) return <Screen title="Toa thuốc"><Hint tone="danger">{error ?? "Không tìm thấy toa thuốc."}</Hint></Screen>;
  const p = data.payload;
  const date = p.visitDate || data.occurredAt.slice(0, 10);
  const [, month, day] = date.split("-");
  const status = rxStatus(data, new Date(), stopped);
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border };
  const slotGroups = tab === "all" ? [] : slotMedicines(p, tab);
  const clinicName = clinicLabel(data.clinicName, p.clinicName);
  const openQr = () => router.push({ pathname: "/prescription-qr", params: { id: data.id } });
  const slotLabel = SLOTS.find((slot) => slot.key === tab)?.label ?? "";
  return (
    <Screen title={p.visitCode ?? `Toa ngày ${formatDate(date)}`} scroll={false}
      right={status ? <Tag label={RX_STATUS_LABEL[status]} tone={status === "ACTIVE" ? "primary" : status === "STOPPED" ? "danger" : "neutral"} /> : undefined}>
      {/* Đầu toa và thanh tab đứng yên, chỉ phần thuốc bên dưới cuộn. */}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        {p.nationalCodes.length > 0 ? (
          <Pressable onPress={openQr} accessibilityRole="button" accessibilityLabel="Mở mã QR đơn thuốc quốc gia" hitSlop={6} style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryTint, opacity: pressed ? 0.85 : 1 })}>
            <QrCode size={30} color={colors.primaryDark} />
          </Pressable>
        ) : (
          <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.primary}1F` }} accessibilityLabel={`Phòng khám ${clinicName}`}>
            <Text style={{ fontSize: 18, fontFamily: FONT.bold, color: colors.primary }}>{initials(clinicName)}</Text>
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, fontFamily: FONT.bold, color: colors.text }}>{clinicName}</Text>
            {p.nationalCodes.length > 0 ? <Pressable onPress={openQr} accessibilityRole="button" accessibilityLabel="Mở mã QR đơn thuốc quốc gia" hitSlop={6}><Text style={{ fontSize: 12, fontFamily: FONT.bold, color: colors.primaryDark }}>{groupCode(p.nationalCodes[0])}{p.nationalCodes.length > 1 ? ` +${p.nationalCodes.length - 1}` : ""}</Text></Pressable> : null}
          </View>
          <Text style={{ fontSize: 13, fontFamily: FONT.regular, color: colors.muted }}>Toa ngày {formatDate(date)}</Text>
        </View>
      </View>

      <TabStrip tabs={TABS} value={tab} onChange={setTab} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
      {tab === "all" ? p.lines.map((line, index) => (
        <View key={index} style={[{ flexDirection: "row", gap: 12, paddingVertical: 12 }, divider]}>
          <MedicineThumb uris={lineImages(line)} name={line.medicineName} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{line.medicineName}</Text>
            {line.activeIngredient ? <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{[line.activeIngredient, line.strength].filter(Boolean).join(" · ")}</Text> : null}
            <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: FONT.regular, color: line.usage ? colors.text : colors.muted }}>{line.usage || "Chưa có hướng dẫn liều, hỏi bác sĩ hoặc dược sĩ."}</Text>
            {line.notes ? <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>Ghi chú: {line.notes}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontSize: 17, fontFamily: FONT.bold, color: colors.primaryDark }}>{line.quantity.toLocaleString("vi-VN")}</Text>
            <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{line.unit.toLowerCase()}</Text>
          </View>
        </View>
      )) : slotGroups.length === 0 ? <Text style={{ fontSize: 13, paddingVertical: 8, fontFamily: FONT.regular, color: colors.muted }}>Toa này không có thuốc uống buổi {slotLabel}.</Text> : slotGroups.map((group) => (
        <View key={group.timing ?? "none"}>
          <Text style={{ fontSize: 13, fontFamily: FONT.semibold, color: colors.primaryDark, marginTop: 12 }}>{group.label}</Text>
          {group.entries.map(({ line, dose }, index) => (
            <View key={index} style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 }, divider]}>
              <MedicineThumb uris={lineImages(line)} name={line.medicineName} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{line.medicineName}</Text>
                {line.activeIngredient ? <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{[line.activeIngredient, line.strength].filter(Boolean).join(" · ")}</Text> : null}
              </View>
              <Text style={{ fontSize: 15, fontFamily: FONT.bold, color: colors.primaryDark }}>{doseText(dose)} {line.unit.toLowerCase()}</Text>
            </View>
          ))}
        </View>
      ))}

      <DoseTracker key={`track-${String(stopped)}-${planVersion}`} item={data} />
      <ReminderSection key={String(stopped)} item={data} stopped={stopped} onChanged={onPlanChanged} />

      {status ? <StatusAction status={status} onChange={changeStopped} /> : null}
      </ScrollView>
    </Screen>
  );
}
