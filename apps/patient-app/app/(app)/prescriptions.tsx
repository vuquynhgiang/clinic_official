import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Switch, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { CalendarDays, CircleCheck, Hospital, Pill, SlidersHorizontal } from "lucide-react-native";
import { DateRangePicker, FilterLabel, FilterSheet, MultiSelectDropdown } from "@/components/filter-sheet";
import { CounterStrip, FilterChip, FlatSearch, GroupTitle } from "@/components/flat-ui";
import { TAB_BAR_CLEARANCE } from "@/components/floating-tab-bar";
import { ScreenHeader } from "@/components/screen-header";
import { Hint, Loading } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { loadTaken } from "@/lib/dose-actions";
import { formatDate } from "@/lib/format";
import { loadPlans, loadSettings } from "@/lib/reminder-store";
import { DEFAULT_SETTINGS, doseProgress, SLOTS, todayLocal, trackingPlan, type PrescriptionPlan, type ReminderSettings } from "@/lib/reminders";
import { clinicLabel, EMPTY_RX_FILTER, filterPrescriptions, hasRxFilter, prescriptionCounters, presetRange, RANGE_PRESETS, rxClinicsOf, rxSheetCount, sameRange, type PrescriptionFilter, type PrescriptionItem } from "@/lib/records";
import { fetchAllTimeline } from "@/lib/records-fetch";
import { loadStopped, RX_STATUS_LABEL, rxStatus } from "@/lib/rx-status";
import { deviceStore } from "@/lib/storage";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { errorMessage } from "@/lib/use-load";

const SLOT_KEYS = SLOTS.map((slot) => slot.key);

/** Toa thuốc của hồ sơ đang chọn: dải thẻ chỉ số, tìm kiếm, bộ lọc (đơn vị, thời gian, mã đơn thuốc quốc gia) và danh sách toa, dựng cùng kiểu với Hồ sơ sức khoẻ. */
export default function Prescriptions() {
  const { colors } = useTheme();
  const { patient, profile } = useSession();
  const [items, setItems] = useState<PrescriptionItem[] | null>(null);
  const [stopped, setStopped] = useState<ReadonlySet<string>>(new Set());
  const [plans, setPlans] = useState<Record<string, PrescriptionPlan | undefined>>({});
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_SETTINGS);
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<PrescriptionFilter>(EMPTY_RX_FILTER);
  const [sheet, setSheet] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (mode: "first" | "refresh" | "quiet") => {
    if (!profile) return;
    const mine = ++seq.current;
    if (mode === "refresh") setRefreshing(true);
    try {
      const all = await fetchAllTimeline(patient, profile.id, "PRESCRIPTION");
      if (mine !== seq.current) return;
      const flags = await loadStopped(deviceStore, all.map((item) => item.id));
      if (mine !== seq.current) return;
      const [savedPlans, savedSettings, takenLog] = await Promise.all([loadPlans(deviceStore, all.map((item) => item.id)), loadSettings(deviceStore), loadTaken(deviceStore)]);
      if (mine !== seq.current) return;
      setPlans(savedPlans); setSettings(savedSettings); setTaken(new Set(takenLog.map((entry) => entry.id)));
      setStopped(flags); setItems(all); setError(null);
    } catch (caught) { if (mine === seq.current) setError(errorMessage(caught)); }
    finally { if (mine === seq.current) setRefreshing(false); }
  }, [patient, profile]);

  useEffect(() => { setItems(null); setFilter(EMPTY_RX_FILTER); void load("first"); }, [load]);
  // Mở từ thẻ buổi uống thuốc ở Home: lọc theo các toa của buổi đó (xóa tham số sau khi áp dụng để lần bấm sau vẫn có hiệu lực).
  const params = useLocalSearchParams<{ focus?: string; label?: string; slot?: string }>();
  useEffect(() => {
    if (!params.focus) return;
    setFilter({ ...EMPTY_RX_FILTER, focus: { label: params.label || "Buổi uống thuốc", ids: params.focus.split(",").filter(Boolean), slot: SLOT_KEYS.find((key) => key === params.slot) } });
    router.setParams({ focus: undefined, label: undefined, slot: undefined });
  }, [params.focus, params.label, params.slot]);
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { if (focused.current) void load("quiet"); else focused.current = true; }, [load]));

  const now = useMemo(() => new Date(), [items]);
  const shown = useMemo(() => filterPrescriptions(items ?? [], filter), [items, filter]);
  const clinics = useMemo(() => rxClinicsOf(items ?? []), [items]);
  const counters = useMemo(() => prescriptionCounters(items ?? [], now, stopped), [items, now, stopped]);
  const monthRange = presetRange("MONTH", now);
  const sheetCount = rxSheetCount(filter);
  const tint = `${colors.primary}1F`;
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top", "left", "right"]}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 }}><ScreenHeader title="Toa thuốc" /></View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, gap: 10, paddingBottom: TAB_BAR_CLEARANCE }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={colors.primary} />}>
        {error ? <Hint tone="danger">{error}</Hint> : null}
        <CounterStrip counters={[
          { key: "all", Icon: Pill, label: "Toa thuốc", value: counters.total, color: colors.primary, active: !hasRxFilter(filter), onPress: () => setFilter(EMPTY_RX_FILTER) },
          { key: "month", Icon: CalendarDays, label: "Tháng này", value: counters.thisMonth, color: colors.primaryDark, active: sameRange(filter.range, monthRange), onPress: () => setFilter((current) => ({ ...current, range: sameRange(current.range, monthRange) ? EMPTY_RX_FILTER.range : monthRange })) },
          { key: "code", Icon: CircleCheck, label: "Đang dùng", value: counters.active, color: colors.warning },
          { key: "clinic", Icon: Hospital, label: "Đơn vị", value: counters.clinics, color: colors.muted, active: filter.clinics.length > 0, onPress: () => setSheet(true) },
        ]} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}><FlatSearch value={filter.query} onChangeText={(query) => setFilter((current) => ({ ...current, query }))} placeholder="Tìm theo tên thuốc, hoạt chất, mã phiếu..." /></View>
          <Pressable onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={sheetCount > 0 ? `Bộ lọc, đang bật ${sheetCount}` : "Bộ lọc"} hitSlop={8} style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: sheetCount > 0 ? colors.primary : tint }}>
            <SlidersHorizontal size={18} color={sheetCount > 0 ? colors.onPrimary : colors.primary} />
          </Pressable>
        </View>
        {filter.focus ? <View style={{ flexDirection: "row" }}><FilterChip selected label={`${filter.focus.label}  ✕`} onPress={() => setFilter((current) => ({ ...current, focus: null }))} /></View> : null}
        {sheetCount > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            {filter.range.from || filter.range.to ? <FilterChip selected label={`${filter.range.from ? formatDate(filter.range.from) : "…"} – ${filter.range.to ? formatDate(filter.range.to) : "…"}  ✕`} onPress={() => setFilter((current) => ({ ...current, range: EMPTY_RX_FILTER.range }))} /> : null}
            {filter.clinics.map((clinic) => <FilterChip key={clinic} selected label={`${clinic}  ✕`} onPress={() => setFilter((current) => ({ ...current, clinics: current.clinics.filter((item) => item !== clinic) }))} />)}
            {filter.withCode ? <FilterChip selected label="Có mã đơn thuốc quốc gia  ✕" onPress={() => setFilter((current) => ({ ...current, withCode: false }))} /> : null}
          </ScrollView>
        ) : null}
        {hasRxFilter(filter) ? <GroupTitle title={`Kết quả (${shown.length}/${items?.length ?? 0})`} first right={<Pressable onPress={() => setFilter(EMPTY_RX_FILTER)} accessibilityRole="button"><Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: colors.primary }}>Xóa lọc</Text></Pressable>} /> : null}
        {items === null ? <Loading />
          : shown.length === 0 ? <Text style={{ textAlign: "center", paddingVertical: 24, fontFamily: FONT.regular, color: colors.muted }}>{hasRxFilter(filter) ? "Không có toa nào khớp bộ lọc." : "Chưa có toa thuốc. Toa thuốc sẽ hiện ở đây sau khi bác sĩ hoàn thành phiếu khám."}</Text>
          : shown.map((item) => {
            const date = item.payload.visitDate || item.occurredAt.slice(0, 10);
            const [, month, day] = date.split("-");
            const status = rxStatus(item, now, stopped.has(item.id));
            const lines = item.payload.lines;
            // Tiến độ uống hôm nay của riêng toa này (chỉ toa đang dùng và có buổi uống hôm nay).
            const input = { id: item.id, profileId: profile?.id ?? "", profileName: null, payload: item.payload };
            const progress = status === "ACTIVE" ? doseProgress({ input, plan: trackingPlan(input, plans[item.id], false, now) }, settings, taken, todayLocal(now)) : null;
            return (
              <Pressable key={item.id} onPress={() => router.push({ pathname: "/prescription/[id]", params: { id: item.id, ...(filter.focus?.slot ? { tab: filter.focus.slot } : {}) } })} accessibilityRole="button" accessibilityLabel={`Xem toa thuốc ngày ${formatDate(date)}`}
                style={({ pressed }) => [{ flexDirection: "row", gap: 12, paddingVertical: 14, opacity: pressed ? 0.85 : 1, borderBottomWidth: 1, borderBottomColor: colors.border }]}>
                <View style={{ width: 52, height: 56, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: tint }}>
                  <Text style={{ fontSize: 20, fontFamily: FONT.bold, color: colors.primary }}>{day}</Text>
                  <Text style={{ fontSize: 11, fontFamily: FONT.semibold, color: colors.primary }}>thg {Number(month)}</Text>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{lines.length} loại thuốc{item.payload.visitCode ? <Text style={{ fontFamily: FONT.bold, fontSize: 12, color: colors.primaryDark }}>   {item.payload.visitCode}</Text> : null}</Text>
                    {status ? <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: status === "ACTIVE" ? colors.warning : status === "STOPPED" ? colors.danger : colors.muted }}>{RX_STATUS_LABEL[status]}</Text> : null}
                  </View>
                  {lines.slice(0, 3).map((line, index) => <Text key={index} numberOfLines={1} style={{ fontSize: 13, fontFamily: FONT.regular, color: colors.text }}>• {line.medicineName}<Text style={{ color: colors.muted }}>  {line.quantity.toLocaleString("vi-VN")} {line.unit.toLowerCase()}</Text></Text>)}
                  {lines.length > 3 ? <Text style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>và {lines.length - 3} thuốc khác</Text> : null}
                  <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>{clinicLabel(item.clinicName, item.payload.clinicName)}{item.payload.nationalCodes.length > 0 ? " · Có mã đơn thuốc quốc gia" : ""}</Text>
                  {progress && progress.total > 0 ? <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: progress.done === progress.total ? colors.primary : colors.muted }}>Hôm nay: {progress.done}/{progress.total} buổi</Text> : null}
                </View>
              </Pressable>
            );
          })}
      </ScrollView>
      <FilterSheet visible={sheet} hasFilter={hasRxFilter(filter)} resultCount={shown.length} onClear={() => setFilter(EMPTY_RX_FILTER)} onClose={() => setSheet(false)}>
        <FilterLabel>Đơn vị</FilterLabel>
        <MultiSelectDropdown options={clinics} selected={filter.clinics} placeholder="Tất cả đơn vị" onToggle={(value) => setFilter((current) => ({ ...current, clinics: toggle(current.clinics, value) }))} />
        <FilterLabel>Thời gian</FilterLabel>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {RANGE_PRESETS.map((item) => { const range = presetRange(item.key, now); return <FilterChip key={item.key} label={item.label} selected={sameRange(filter.range, range)} onPress={() => setFilter((current) => ({ ...current, range: sameRange(current.range, range) ? EMPTY_RX_FILTER.range : range }))} />; })}
        </ScrollView>
        <DateRangePicker value={filter.range} onChange={(range) => setFilter((current) => ({ ...current, range }))} />
        <FilterLabel>Mã đơn thuốc quốc gia</FilterLabel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 }}>
          <Text style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: colors.text }}>Chỉ toa có mã đơn thuốc quốc gia</Text>
          <Switch value={filter.withCode} onValueChange={(on) => setFilter((current) => ({ ...current, withCode: on }))} trackColor={{ true: colors.primary }} accessibilityLabel="Chỉ toa có mã đơn thuốc quốc gia" />
        </View>
      </FilterSheet>
    </SafeAreaView>
  );
}
