import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Switch, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { CalendarClock, ClipboardList, Hospital, SlidersHorizontal, Wallet } from "lucide-react-native";
import { FilterSheet, FilterLabel, MultiSelectDropdown, DateRangePicker } from "@/components/filter-sheet";
import { CounterStrip, FilterChip, FlatSearch, GroupTitle } from "@/components/flat-ui";
import { HeaderActions } from "@/components/header-actions";
import { TAB_BAR_CLEARANCE } from "@/components/floating-tab-bar";
import { Hint, Loading } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatDate, formatMoneyShort } from "@/lib/format";
import { fetchAllTimeline } from "@/lib/records-fetch";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { errorMessage } from "@/lib/use-load";
import { clinicLabel, clinicsOf, doctorsOf, EMPTY_VISIT_FILTER, filterVisits, hasVisitFilter, presetRange, RANGE_PRESETS, sameRange, sheetFilterCount, visitCounters, type VisitFilter, type VisitItem } from "@/lib/records";

/** Hồ sơ sức khoẻ: các lần khám của hồ sơ đang chọn, có tìm kiếm và lọc, dựng giống phần Hồ sơ sức khoẻ trong màn Hồ sơ sức khoẻ nhân của app TH Clinic. */
export default function Records() {
  const { colors } = useTheme();
  const { patient, profile } = useSession();
  const [visits, setVisits] = useState<VisitItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<VisitFilter>(EMPTY_VISIT_FILTER);
  const [sheet, setSheet] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (mode: "first" | "refresh" | "quiet") => {
    if (!profile) return;
    const mine = ++seq.current;
    if (mode === "refresh") setRefreshing(true);
    try {
      const all = await fetchAllTimeline(patient, profile.id, "VISIT");
      if (mine !== seq.current) return;
      setVisits(all); setError(null);
    } catch (caught) { if (mine === seq.current) setError(errorMessage(caught)); }
    finally { if (mine === seq.current) setRefreshing(false); }
  }, [patient, profile]);

  useEffect(() => { setVisits(null); setFilter(EMPTY_VISIT_FILTER); void load("first"); }, [load]);
  // Quay lại từ màn khác (xác nhận hồ sơ, sửa hồ sơ) thì làm mới mà không nhấp nháy.
  // Mở từ banner "Xem lịch tái khám" ở Home: chỉ hiện các lần khám có hẹn tái khám (xóa tham số sau khi áp dụng để lần bấm sau vẫn có hiệu lực).
  const params = useLocalSearchParams<{ revisit?: string }>();
  useEffect(() => {
    if (params.revisit !== "1") return;
    setFilter({ ...EMPTY_VISIT_FILTER, withRevisit: true });
    router.setParams({ revisit: undefined });
  }, [params.revisit]);
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { if (focused.current) void load("quiet"); else focused.current = true; }, [load]));

  const now = useMemo(() => new Date(), [visits]);
  const shownVisits = useMemo(() => filterVisits(visits ?? [], filter), [visits, filter]);
  const clinics = useMemo(() => clinicsOf(visits ?? []), [visits]);
  const doctors = useMemo(() => doctorsOf(visits ?? []), [visits]);
  // Các thẻ chỉ số phía trên tính theo kết quả đang lọc (không lọc thì là toàn bộ).
  const counters = useMemo(() => visitCounters(shownVisits), [shownVisits]);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const sheetCount = sheetFilterCount(filter);

  const tint = `${colors.primary}1F`;
  const divider = { borderBottomWidth: 1, borderBottomColor: colors.border };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top", "left", "right"]}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4, gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 24, fontFamily: FONT.bold, letterSpacing: -0.4, color: colors.text }} accessibilityRole="header">Hồ sơ sức khoẻ</Text>
        <HeaderActions />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, gap: 10, paddingBottom: TAB_BAR_CLEARANCE }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={colors.primary} />}>
        {error ? <Hint tone="danger">{error}</Hint> : null}

            <CounterStrip counters={[
              { key: "all", Icon: ClipboardList, label: "Lần khám", value: counters.total, color: colors.primary, active: !hasVisitFilter(filter), onPress: () => setFilter(EMPTY_VISIT_FILTER) },
              { key: "cost", Icon: Wallet, label: "Tổng chi phí", value: counters.totalCost === null ? "—" : formatMoneyShort(counters.totalCost), color: colors.primaryDark },
              { key: "revisit", Icon: CalendarClock, label: "Có tái khám", value: counters.withRevisit, color: colors.warning, active: filter.withRevisit, onPress: () => setFilter((current) => ({ ...current, withRevisit: !current.withRevisit })) },
              { key: "clinic", Icon: Hospital, label: "Đơn vị", value: counters.clinics, color: colors.muted, active: filter.clinics.length > 0, onPress: () => setSheet(true) },
            ]} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}><FlatSearch value={filter.query} onChangeText={(query) => setFilter((current) => ({ ...current, query }))} placeholder="Tìm theo mã phiếu, bác sĩ, chẩn đoán..." /></View>
              <Pressable onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={sheetCount > 0 ? `Bộ lọc, đang bật ${sheetCount}` : "Bộ lọc"} hitSlop={8} style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: sheetCount > 0 ? colors.primary : tint }}>
                <SlidersHorizontal size={18} color={sheetCount > 0 ? colors.onPrimary : colors.primary} />
              </Pressable>
            </View>
            {sheetCount > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                {filter.range.from || filter.range.to ? <FilterChip selected label={`${filter.range.from ? formatDate(filter.range.from) : "…"} – ${filter.range.to ? formatDate(filter.range.to) : "…"}  ✕`} onPress={() => setFilter((current) => ({ ...current, range: EMPTY_VISIT_FILTER.range }))} /> : null}
                {filter.clinics.map((clinic) => <FilterChip key={clinic} selected label={`${clinic}  ✕`} onPress={() => setFilter((current) => ({ ...current, clinics: current.clinics.filter((item) => item !== clinic) }))} />)}
                {filter.doctors.map((doctor) => <FilterChip key={doctor} selected label={`${doctor}  ✕`} onPress={() => setFilter((current) => ({ ...current, doctors: current.doctors.filter((item) => item !== doctor) }))} />)}
                {filter.withRevisit ? <FilterChip selected label="Có hẹn tái khám  ✕" onPress={() => setFilter((current) => ({ ...current, withRevisit: false }))} /> : null}
              </ScrollView>
            ) : null}
            {hasVisitFilter(filter) ? <GroupTitle title={`Kết quả (${shownVisits.length}/${visits?.length ?? 0})`} first right={<Pressable onPress={() => setFilter(EMPTY_VISIT_FILTER)} accessibilityRole="button"><Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: colors.primary }}>Xóa lọc</Text></Pressable>} /> : null}
            {visits === null ? <Loading />
              : shownVisits.length === 0 ? <Text style={{ textAlign: "center", paddingVertical: 24, fontFamily: FONT.regular, color: colors.muted }}>{hasVisitFilter(filter) ? "Không có lần khám nào khớp bộ lọc." : "Chưa có lần khám nào. Các lần khám sẽ hiện ở đây sau khi bạn xác nhận hồ sơ tại phòng khám."}</Text>
              : shownVisits.map((visit) => {
                const p = visit.payload;
                const ordinal = (visits?.length ?? 0) - visits!.indexOf(visit);
                const summary = p.conclusion || p.diagnosis;
                return (
                  <Pressable key={visit.id} onPress={() => router.push({ pathname: "/visit/[id]", params: { id: visit.id } })} accessibilityRole="button" accessibilityLabel={`Lần khám ${p.visitCode ?? ""} ngày ${formatDate(p.visitDate)}`} style={({ pressed }) => [{ flexDirection: "row", gap: 12, paddingVertical: 14, opacity: pressed ? 0.85 : 1 }, divider]}>
                    <View style={{ width: 52, height: 56, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: tint }} accessibilityLabel={`Ngày khám ${formatDate(p.visitDate)}`}>
                      <Text style={{ fontSize: 20, fontFamily: FONT.bold, color: colors.primary }}>{p.visitDate.slice(8, 10)}</Text>
                      <Text style={{ fontSize: 11, fontFamily: FONT.semibold, color: colors.primary }}>thg {Number(p.visitDate.slice(5, 7))}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{p.visitCode ?? "Lần khám"}<Text style={{ fontSize: 13, fontFamily: FONT.regular }}>  ·  Lần {ordinal}</Text></Text>
                        <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.primary }}>Hoàn thành</Text>
                      </View>
                      <Text numberOfLines={1} style={{ fontSize: 12, fontFamily: FONT.regular, color: colors.muted }}>Phòng khám: {clinicLabel(visit.clinicName, p.clinicName)}</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontFamily: FONT.regular, color: summary ? colors.text : colors.muted }}>{summary || "Chưa có kết luận"}</Text>
                        {p.revisitDate ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }} accessibilityLabel={`Tái khám ${formatDate(p.revisitDate)}`}>
                            <CalendarClock size={12} color={colors.warning} />
                            <Text style={{ fontSize: 12, fontFamily: FONT.semibold, color: colors.warning }}>{formatDate(p.revisitDate)}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
      </ScrollView>
      <FilterSheet visible={sheet} hasFilter={hasVisitFilter(filter)} resultCount={shownVisits.length} onClear={() => setFilter(EMPTY_VISIT_FILTER)} onClose={() => setSheet(false)}>
        <FilterLabel>Đơn vị</FilterLabel>
        <MultiSelectDropdown options={clinics} selected={filter.clinics} placeholder="Tất cả đơn vị" onToggle={(value) => setFilter((current) => ({ ...current, clinics: toggle(current.clinics, value) }))} />
        <FilterLabel>Thời gian</FilterLabel>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {RANGE_PRESETS.map((item) => { const range = presetRange(item.key, now); return <FilterChip key={item.key} label={item.label} selected={sameRange(filter.range, range)} onPress={() => setFilter((current) => ({ ...current, range: sameRange(current.range, range) ? EMPTY_VISIT_FILTER.range : range }))} />; })}
        </ScrollView>
        <DateRangePicker value={filter.range} onChange={(range) => setFilter((current) => ({ ...current, range }))} />
        <FilterLabel>Bác sĩ</FilterLabel>
        <MultiSelectDropdown options={doctors} selected={filter.doctors} placeholder="Tất cả bác sĩ" onToggle={(value) => setFilter((current) => ({ ...current, doctors: toggle(current.doctors, value) }))} />
        <FilterLabel>Tái khám</FilterLabel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 }}>
          <Text style={{ flex: 1, fontSize: 15, fontFamily: FONT.regular, color: colors.text }}>Chỉ lần khám có hẹn tái khám</Text>
          <Switch value={filter.withRevisit} onValueChange={(on) => setFilter((current) => ({ ...current, withRevisit: on }))} trackColor={{ true: colors.primary }} accessibilityLabel="Chỉ lần khám có hẹn tái khám" />
        </View>
      </FilterSheet>
    </SafeAreaView>
  );
}
