import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { generateIdempotencyKey } from "../../../lib/inventory-documents-api";
import {
  createPatient,
  DuplicateCandidatesError,
  listPatients,
  type PatientCandidate,
  type PatientGender,
  type PatientRecord,
} from "../../../lib/patients-api";
import { listProvinces, listWardsForProvince, type AddressOption } from "../../../lib/addresses-api";
import { Card } from "../../../components/ui/card";
import { DateField } from "../../../components/inventory/date-field";
import { SelectModal } from "../../../components/ui/select-modal";

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const GENDERS: PatientGender[] = ["Nam", "Nữ", "Khác", "Chưa xác định"];

function formatBirth(patient: PatientRecord) {
  if (patient.birthDate) return patient.birthDate.slice(0, 4);
  return patient.birthYear ? String(patient.birthYear) : "Chưa cập nhật ngày sinh";
}
function genderIcon(gender: string) { return gender === "Nam" ? "male-outline" : gender === "Nữ" ? "female-outline" : "transgender-outline"; }
function genderColor(gender: string, fallback: string) { return gender === "Nam" ? "#2563EB" : gender === "Nữ" ? "#EC4899" : fallback; }

export default function PatientsScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<PatientRecord[]>([]);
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
  const [formVisible, setFormVisible] = useState(false);

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    const currentRequest = ++requestId.current;
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const result = await listPatients({ page: targetPage, pageSize: 20, search: query });
      if (currentRequest !== requestId.current) return;
      setItems((previous) => replace ? result.items : [...previous, ...result.items]);
      setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách bệnh nhân.");
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  }, [submittedSearch]);

  useEffect(() => { void load(1, true); }, [load]);
  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }
  function handleCreated(item: PatientRecord) {
    setItems((previous) => [item, ...previous]);
    setTotal((previous) => previous + 1);
  }

  // edges=bottom: màn hình này nằm trong Stack (patients/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={tokens.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total} bệnh nhân</Text>
              <View style={styles.spacer} />
              <Pressable onPress={() => setFormVisible(true)} accessibilityRole="button" accessibilityLabel="Thêm bệnh nhân">
                <Ionicons name="add-circle-outline" size={30} color={tokens.primary} />
              </Pressable>
            </View>
            <View style={styles.searchRow}>
              <TextInput
                value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Mã hồ sơ, tên hoặc số điện thoại" placeholderTextColor={tokens.muted} returnKeyType="search"
                style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
              <Pressable accessibilityRole="button" accessibilityLabel="Tìm kiếm" onPress={submitSearch} style={({ pressed }) => [styles.searchButton, { backgroundColor: tokens.primary }, pressed && styles.pressed]}>
                <Text style={[styles.searchButtonText, { color: tokens.buttonText }]}>Tìm</Text>
              </Pressable>
            </View>
            {error ? (
              <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={{ color: tokens.danger }}>{error}</Text>
                <Pressable onPress={() => void load(1, true)}><Text style={{ color: tokens.danger, fontWeight: "700" }}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: tokens.muted }]}>Không tìm thấy hồ sơ phù hợp.</Text>
          : null
        }
        renderItem={({ item }) => {
          const addressText = [item.address, item.ward?.name, item.province?.name].filter(Boolean).join(", ") || "Chưa có địa chỉ";
          return (
            <Pressable onPress={() => router.push(`/(tabs)/patients/${item.id}`)} style={({ pressed }) => [pressed && styles.pressed]}>
              <Card style={styles.card}>
                <View style={styles.row}>
                  <View accessible accessibilityLabel={item.active ? "Đang theo dõi" : "Ngừng theo dõi"} style={[styles.statusDot, { backgroundColor: item.active ? tokens.success : tokens.danger }]} />
                  <View style={styles.identityGroup}>
                    <Ionicons name={genderIcon(item.gender) as "male-outline" | "female-outline" | "transgender-outline"} size={16} color={genderColor(item.gender, tokens.muted)} />
                    <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{item.fullName}</Text>
                    <Text style={[styles.code, { color: tokens.code }]} numberOfLines={1}>{item.patientCode}</Text>
                  </View>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.address, { color: tokens.muted }]} numberOfLines={1}>{addressText}</Text>
                  <Text style={[styles.detail, { color: tokens.muted }]} numberOfLines={1}>{formatBirth(item)} · {item.phoneRaw || "Chưa có SĐT"}</Text>
                </View>
              </Card>
            </Pressable>
          );
        }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.footer} /> : null}
      />
      <PatientFormModal visible={formVisible} onClose={() => setFormVisible(false)} onCreated={handleCreated} />
    </SafeAreaView>
  );
}

function PatientFormModal({ visible, onClose, onCreated }: {
  visible: boolean;
  onClose: () => void;
  onCreated: (item: PatientRecord) => void;
}) {
  const { tokens } = useTheme();
  const [fullName, setFullName] = useState("");
  const [gender, setGender] = useState<PatientGender>("Chưa xác định");
  const [phoneRaw, setPhoneRaw] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [provinces, setProvinces] = useState<AddressOption[]>([]);
  const [wards, setWards] = useState<AddressOption[]>([]);
  const [provinceId, setProvinceId] = useState<string | null>(null);
  const [wardId, setWardId] = useState<string | null>(null);
  const [wardsLoading, setWardsLoading] = useState(false);
  const [provincePickerVisible, setProvincePickerVisible] = useState(false);
  const [wardPickerVisible, setWardPickerVisible] = useState(false);
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const createKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setFullName(""); setGender("Chưa xác định"); setPhoneRaw(""); setBirthDate("");
    setAddress(""); setNotes(""); setProvinceId(null); setWardId(null); setWards([]);
    setCandidates([]); setConfirmDuplicate(false); setError(""); setSaving(false);
    createKeyRef.current = null;
    listProvinces().then((result) => setProvinces(result.items)).catch(() => {});
  }, [visible]);

  function selectProvince(id: string) {
    setProvinceId(id); setWardId(null); setWards([]);
    setWardsLoading(true);
    listWardsForProvince(id).then((result) => setWards(result.items)).catch(() => {}).finally(() => setWardsLoading(false));
  }

  const provinceName = provinces.find((p) => p.id === provinceId)?.name ?? null;
  const wardName = wards.find((w) => w.id === wardId)?.name ?? null;

  async function handleSave() {
    setError("");
    if (!fullName.trim()) { setError("Nhập họ tên."); return; }
    if (birthDate && birthDate > todayDateOnly()) { setError("Ngày sinh không được ở tương lai."); return; }
    if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
    setSaving(true);
    try {
      const result = await createPatient({
        fullName: fullName.trim(),
        gender,
        birthDate: birthDate || null,
        phoneRaw: phoneRaw.trim() || null,
        address: address.trim() || null,
        provinceId,
        wardId,
        notes: notes.trim() || null,
        ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
      }, createKeyRef.current);
      onCreated(result.item);
      createKeyRef.current = null;
      onClose();
    } catch (cause) {
      if (cause instanceof DuplicateCandidatesError) { setCandidates(cause.candidates); return; }
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tạo hồ sơ bệnh nhân.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>Tạo hồ sơ bệnh nhân</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled">
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          {candidates.length > 0 ? (
            <View style={[formStyles.notice, formStyles.warningBox, { backgroundColor: tokens.dangerSurface, borderColor: tokens.danger }]}>
              <Text style={{ color: tokens.danger, fontWeight: "700", marginBottom: 6 }}>Phát hiện hồ sơ có khả năng trùng</Text>
              {candidates.map((c) => (
                <Text key={c.id} style={{ color: tokens.danger, fontSize: 12, marginBottom: 2 }}>
                  {c.fullName} · {c.patientCode} · {c.gender} · {c.phoneRaw ?? "—"}
                </Text>
              ))}
              <Pressable
                onPress={() => { setConfirmDuplicate(true); setCandidates([]); }}
                style={[formStyles.initButton, { borderColor: tokens.danger, marginTop: 8 }]}
              >
                <Text style={{ color: tokens.danger, fontWeight: "700" }}>Vẫn tạo mới</Text>
              </Pressable>
            </View>
          ) : null}

          <Text style={[formStyles.label, { color: tokens.text }]}>Họ tên <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput
            value={fullName} onChangeText={setFullName} maxLength={200} autoFocus
            style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Giới tính</Text>
          <View style={formStyles.optionRow}>
            {GENDERS.map((option) => (
              <Pressable
                key={option} onPress={() => setGender(option)}
                style={[formStyles.option, { borderColor: tokens.inputBorder }, gender === option && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}
              >
                <Text style={[formStyles.optionText, { color: gender === option ? tokens.buttonText : tokens.text }]}>{option}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[formStyles.label, { color: tokens.text }]}>Số điện thoại</Text>
          <TextInput
            value={phoneRaw} onChangeText={setPhoneRaw} maxLength={50} keyboardType="phone-pad"
            style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <View style={formStyles.labelRow}>
            <Text style={[formStyles.label, { color: tokens.text }]}>Ngày sinh</Text>
            {birthDate ? <Pressable onPress={() => setBirthDate("")}><Text style={{ color: tokens.danger, fontSize: 12 }}>Xóa</Text></Pressable> : null}
          </View>
          <DateField value={birthDate} onChange={setBirthDate} />

          <Text style={[formStyles.label, { color: tokens.text }]}>Tỉnh/Thành phố</Text>
          <Pressable onPress={() => setProvincePickerVisible(true)} style={[formStyles.input, formStyles.pickerField, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder }]}>
            <Text style={{ color: provinceName ? tokens.text : tokens.muted }}>{provinceName ?? "Chọn tỉnh/thành phố"}</Text>
          </Pressable>

          <Text style={[formStyles.label, { color: tokens.text }]}>Xã/Phường</Text>
          <Pressable
            disabled={!provinceId} onPress={() => setWardPickerVisible(true)}
            style={[formStyles.input, formStyles.pickerField, { backgroundColor: provinceId ? tokens.surface : tokens.border, borderColor: tokens.inputBorder }]}
          >
            <Text style={{ color: wardName ? tokens.text : tokens.muted }}>{wardName ?? (provinceId ? "Chọn xã/phường" : "Chọn tỉnh/thành phố trước")}</Text>
          </Pressable>

          <Text style={[formStyles.label, { color: tokens.text }]}>Địa chỉ</Text>
          <TextInput
            value={address} onChangeText={setAddress} maxLength={2000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Ghi chú</Text>
          <TextInput
            value={notes} onChangeText={setNotes} maxLength={4000} multiline
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Pressable
            disabled={saving} onPress={() => void handleSave()}
            style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.primary }, saving && formStyles.disabled, pressed && !saving && formStyles.pressed]}
          >
            {saving ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>{confirmDuplicate ? "Xác nhận tạo hồ sơ" : "Tạo hồ sơ"}</Text>}
          </Pressable>
        </ScrollView>
      </SafeAreaView>

      <SelectModal
        visible={provincePickerVisible} title="Chọn tỉnh/thành phố" searchable
        options={provinces.map((p) => ({ id: p.id, label: p.name }))}
        selectedId={provinceId} onSelect={selectProvince} onClose={() => setProvincePickerVisible(false)}
      />
      <SelectModal
        visible={wardPickerVisible} title="Chọn xã/phường" loading={wardsLoading}
        options={wards.map((w) => ({ id: w.id, label: w.name }))}
        selectedId={wardId} onSelect={setWardId} onClose={() => setWardPickerVisible(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  list: { padding: 16, paddingTop: 16, paddingBottom: 32 },
  header: { gap: 8, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center" },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  spacer: { flex: 1 },
  searchRow: { flexDirection: "row", gap: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  searchButtonText: { fontWeight: "700" },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  card: { marginBottom: 10, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  identityGroup: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 },
  name: { fontSize: 15, fontWeight: "700", flexShrink: 1 },
  code: { fontSize: 12, fontWeight: "600" },
  detail: { fontSize: 12 },
  address: { fontSize: 12, flex: 1, flexShrink: 1 },
  errorBox: { borderRadius: 8, padding: 10, gap: 6 },
  empty: { textAlign: "center", paddingVertical: 40 },
  loader: { paddingVertical: 40 },
  footer: { paddingVertical: 14 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 },
  body: { paddingHorizontal: 16, paddingBottom: 32, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  warningBox: { borderWidth: 1 },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  pickerField: { justifyContent: "center" },
  textArea: { minHeight: 60, paddingTop: 10, textAlignVertical: "top" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  optionText: { fontSize: 13, fontWeight: "600" },
  initButton: { borderWidth: 1, borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  saveButton: { marginTop: 20, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
});
