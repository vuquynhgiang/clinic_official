import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { ArrowLeftRight, ArrowUpFromLine, CircleCheck, ClipboardCheck, FilePen, Inbox, Plus, SlidersHorizontal, type LucideIcon } from "lucide-react-native";
import { ApiRequestError } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { FlatScreen, FlatSearch, useFlatColors } from "../flat/flat-ui";
import { FlatTabHeader, type HeaderCounter } from "../flat/flat-tab-header";
import { DateRangePicker, FilterLabel, FilterSheet, MultiSelectDropdown, inDateRange, type DateRange } from "../flat/filter-controls";
import {
  documentKindLabel,
  listDocuments,
  normalizeDocument,
  type DocumentKind,
  type DocumentStatus,
  type NormalizedDocument,
} from "../../lib/inventory-documents-api";

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

const STATUS_LABEL: Record<DocumentStatus, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CANCELLED: "Đã hủy" };
const KIND_ICON: Record<DocumentKind, LucideIcon> = { DISPATCH: ArrowUpFromLine, TRANSFER: ArrowLeftRight, COUNT: ClipboardCheck };
const KIND_SUBTITLE: Record<DocumentKind, string> = {
  DISPATCH: "Hủy thuốc hoặc trả nhà cung cấp",
  TRANSFER: "Chuyển thuốc giữa các vị trí kho",
  COUNT: "Đối chiếu tồn thực tế",
};

export function DocumentListScreen({ kind }: { kind: DocumentKind }) {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const label = documentKindLabel(kind);
  const kindColor = kind === "DISPATCH" ? "#DC2626" : kind === "TRANSFER" ? flat.teal : flat.purple;
  const KindIcon = KIND_ICON[kind];
  const [items, setItems] = useState<NormalizedDocument[]>([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const [statusFilter, setStatusFilter] = useState<DocumentStatus[]>([]);
  const [range, setRange] = useState<DateRange>({ from: null, to: null });
  const [filterVisible, setFilterVisible] = useState(false);
  const hasFilter = search.trim() !== "" || statusFilter.length > 0 || range.from !== null;

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    const currentRequest = ++requestId.current;
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      if (statusFilter.length > 0 || range.from) {
        // API chỉ lọc theo từ khóa: khi lọc trạng thái/khoảng ngày thì tải hết các trang rồi lọc tại máy, tắt phân trang.
        const collected: NormalizedDocument[] = [];
        let current = 1; let pages = 1;
        do {
          const result = await listDocuments(kind, { search: query, page: current, pageSize: 100 });
          if (currentRequest !== requestId.current) return;
          for (const item of result.items) {
            const doc = normalizeDocument(kind, item);
            if ((statusFilter.length === 0 || statusFilter.includes(doc.status)) && inDateRange(doc.date, range)) collected.push(doc);
          }
          pages = result.totalPages; current += 1;
        } while (current <= pages);
        setItems(collected); setPage(1); setTotalPages(1); setTotal(collected.length);
      } else {
        const result = await listDocuments(kind, { search: query, page: targetPage, pageSize: 20 });
        if (currentRequest !== requestId.current) return;
        const normalized = result.items.map((item) => normalizeDocument(kind, item));
        setItems((previous) => (replace ? normalized : [...previous, ...normalized]));
        setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
      }
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof ApiRequestError ? cause.message : `Không thể tải danh sách ${label.toLowerCase()}.`);
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  }, [submittedSearch, kind, label, statusFilter, range]);

  useEffect(() => { void load(1, true); }, [load]);

  // Tìm kiếm trực tiếp (trễ 350ms) như các tab danh sách khác.
  useEffect(() => {
    const timer = setTimeout(() => { setSubmittedSearch(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Quay lại từ màn tạo/sửa phiếu → tải lại danh sách.
  // load đổi theo từ khóa/bộ lọc nên giữ trong ref: hiệu ứng focus chỉ chạy khi màn hình được focus lại, không chạy thêm lần nữa mỗi khi lọc.
  const loadRef = useRef(load);
  loadRef.current = load;
  const firstFocus = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    void loadRef.current(1, true);
  }, []));

  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }
  function openCreate() { router.push({ pathname: "/(tabs)/inventory/document", params: { kind } }); }
  function openEdit(item: NormalizedDocument) { router.push({ pathname: "/(tabs)/inventory/document", params: { kind, docId: item.id } }); }

  // Mới tải một phần danh sách thì số theo trạng thái chỉ là số tối thiểu: thêm dấu "+" để không lẫn với tổng của server.
  const partial = items.length < total;
  const countStatus = (status: DocumentStatus) => { const n = items.filter((item) => item.status === status).length; return partial ? `${n}+` : n; };
  const counters: HeaderCounter[] = [
    { key: "all", Icon: Inbox, label: "Tất cả", value: total, color: flat.accent },
    { key: "draft", Icon: FilePen, label: "Nháp", value: countStatus("DRAFT"), color: flat.label },
    { key: "confirmed", Icon: CircleCheck, label: "Đã xác nhận", value: countStatus("CONFIRMED"), color: "#16A34A" },
  ];

  return (
    <FlatScreen>
      <FlatTabHeader
        title={`Phiếu ${label.toLowerCase()}`} subtitle={KIND_SUBTITLE[kind]} onBack={() => router.back()}
        actions={[
          { key: "filters", Icon: SlidersHorizontal, label: "Bộ lọc", active: hasFilter, dot: hasFilter, onPress: () => setFilterVisible(true) },
          { key: "add", Icon: Plus, label: `Thêm phiếu ${label}`, onPress: openCreate },
        ]}
        counters={counters}
      />
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface, marginHorizontal: 20 }]}>
          <Text style={{ color: tokens.danger }}>{error}</Text>
          <Pressable onPress={() => void load(1, true)}><Text style={{ color: tokens.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={flat.accent} />}
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: flat.label }]}>{hasFilter ? "Không có phiếu nào khớp bộ lọc." : `Chưa có phiếu ${label.toLowerCase()} nào.`}</Text>
          : null
        }
        renderItem={({ item }) => {
          const statusColor = item.status === "CONFIRMED" ? "#16A34A" : item.status === "CANCELLED" ? "#DC2626" : flat.label;
          return (
            <Pressable onPress={() => openEdit(item)} style={({ pressed }) => [styles.row, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
              <View style={[styles.rowIcon, { backgroundColor: `${kindColor}22` }]}>
                <KindIcon size={18} color={kindColor} />
              </View>
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text style={[styles.code, { color: flat.text }]} numberOfLines={1}>{item.code || "Đang tạo mã..."}</Text>
                  <Text style={[styles.status, { color: statusColor }]}>{STATUS_LABEL[item.status]}</Text>
                </View>
                <Text style={[styles.reason, { color: flat.text }]} numberOfLines={2}>{item.reason}</Text>
                <Text style={[styles.detail, { color: flat.label }]}>{formatDateOnly(item.date)} · {item.lines.length} dòng</Text>
              </View>
            </Pressable>
          );
        }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={flat.accent} style={styles.footer} /> : null}
      />
      <FilterSheet visible={filterVisible} hasFilter={hasFilter} resultCount={total} onClear={() => { setSearch(""); setStatusFilter([]); setRange({ from: null, to: null }); }} onClose={() => setFilterVisible(false)}>
        <FilterLabel>Tìm kiếm</FilterLabel>
        <FlatSearch value={search} onChangeText={setSearch} placeholder="Mã phiếu, lý do, tên thuốc..." style={{ marginHorizontal: 0 }} />
        <FilterLabel>Trạng thái</FilterLabel>
        <MultiSelectDropdown
          placeholder="Tất cả trạng thái" selected={statusFilter}
          options={(["DRAFT", "CONFIRMED", "CANCELLED"] as DocumentStatus[]).map((value) => ({ value, label: STATUS_LABEL[value] }))}
          onToggle={(value) => setStatusFilter((old) => (old.includes(value) ? old.filter((item) => item !== value) : [...old, value]))}
        />
        <FilterLabel>Thời gian (từ ngày – đến ngày)</FilterLabel>
        <DateRangePicker value={range} onChange={setRange} />
      </FilterSheet>
    </FlatScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 20, paddingBottom: 140 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  pressed: { opacity: 0.85 },
  code: { flex: 1, fontSize: 14, fontWeight: "700" },
  status: { fontSize: 12, fontWeight: "700" },
  reason: { fontSize: 13, marginTop: 2 },
  detail: { fontSize: 12, marginTop: 2 },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 },
  empty: { textAlign: "center", paddingVertical: 40 },
  loader: { paddingVertical: 40 },
  footer: { paddingVertical: 14 },
});
