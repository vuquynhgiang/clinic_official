import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChevronDown, Pencil, Plus, X } from "lucide-react-native";
import { ApiRequestError } from "../../lib/api";
import { useTheme } from "../../lib/theme";
import { todayDateOnly } from "../../lib/dates";
import { generateIdempotencyKey } from "../../lib/inventory-documents-api";
import {
  createPatient,
  DuplicateCandidatesError,
  updatePatient,
  type PatientCandidate,
  type PatientGender,
  type PatientRecord,
} from "../../lib/patients-api";
import { listProvinces, listWardsForProvince, type AddressOption } from "../../lib/addresses-api";
import { DateField } from "../inventory/date-field";
import { SelectModal } from "../ui/select-modal";
import { FilterChip, GroupTitle, useFlatColors } from "../flat/flat-ui";

const GENDERS: PatientGender[] = ["Nam", "Nữ", "Khác", "Chưa xác định"];

/** Popup thêm mới (initial = null) hoặc sửa thông tin bệnh nhân (initial = hồ sơ hiện có). */
export function PatientFormModal({ visible, initial, onClose, onSaved }: {
  visible: boolean;
  initial: PatientRecord | null;
  onClose: () => void;
  onSaved: (item: PatientRecord) => void;
}) {
  const { tokens } = useTheme();
  const flat = useFlatColors();
  const [fullName, setFullName] = useState("");
  const [gender, setGender] = useState<PatientGender>("Chưa xác định");
  const [phoneRaw, setPhoneRaw] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [legacyBirthYear, setLegacyBirthYear] = useState<number | null>(null);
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
  const signatureRef = useRef<string | null>(null);
  const isEdit = initial !== null;

  const wardsRequestRef = useRef<string | null>(null);
  function loadWards(id: string) {
    // Đổi tỉnh nhanh: bỏ qua kết quả của tỉnh cũ về muộn để không liệt kê nhầm xã/phường.
    wardsRequestRef.current = id;
    setWardsLoading(true);
    listWardsForProvince(id)
      .then((result) => { if (wardsRequestRef.current === id) setWards(result.items); })
      .catch(() => {})
      .finally(() => { if (wardsRequestRef.current === id) setWardsLoading(false); });
  }

  useEffect(() => {
    if (!visible) return;
    if (initial) {
      setFullName(initial.fullName); setGender(initial.gender as PatientGender); setPhoneRaw(initial.phoneRaw ?? "");
      setBirthDate(initial.birthDate ? initial.birthDate.slice(0, 10) : ""); setLegacyBirthYear(initial.birthDate ? null : initial.birthYear);
      setAddress(initial.address ?? ""); setNotes(initial.notes ?? "");
      setProvinceId(initial.province?.id ?? null); setWardId(initial.ward?.id ?? null); setWards([]);
      if (initial.province?.id) loadWards(initial.province.id);
    } else {
      setFullName(""); setGender("Chưa xác định"); setPhoneRaw(""); setBirthDate(""); setLegacyBirthYear(null);
      setAddress(""); setNotes(""); setProvinceId(null); setWardId(null); setWards([]);
    }
    setCandidates([]); setConfirmDuplicate(false); setError(""); setSaving(false);
    createKeyRef.current = null; signatureRef.current = null;
    listProvinces().then((result) => setProvinces(result.items)).catch(() => {});
  }, [visible, initial]);

  function selectProvince(id: string) {
    setProvinceId(id); setWardId(null); setWards([]);
    loadWards(id);
  }

  const provinceName = provinces.find((p) => p.id === provinceId)?.name ?? initial?.province?.name ?? null;
  const wardName = wards.find((w) => w.id === wardId)?.name ?? (wardId === initial?.ward?.id ? initial?.ward?.name : null) ?? null;

  async function handleSave() {
    setError("");
    if (!fullName.trim()) { setError("Nhập họ tên."); return; }
    if (birthDate && birthDate > todayDateOnly()) { setError("Ngày sinh không được ở tương lai."); return; }
    const base = {
      fullName: fullName.trim(), gender, phoneRaw: phoneRaw.trim() || null, address: address.trim() || null,
      provinceId, wardId, notes: notes.trim() || null,
    };
    setSaving(true);
    try {
      if (initial) {
        // Dữ liệu cũ chỉ có năm sinh: giữ nguyên năm sinh nếu không chọn ngày sinh mới (server ghi đè trường vắng mặt).
        const result = await updatePatient(initial.id, birthDate ? { ...base, birthDate } : legacyBirthYear ? { ...base, birthYear: legacyBirthYear } : { ...base, birthDate: null });
        onSaved(result.item);
      } else {
        // Khóa idempotency gắn với nội dung: sửa dữ liệu hoặc xác nhận trùng rồi thử lại thì dùng khóa mới (khóa cũ + nội dung khác bị server từ chối).
        const signature = JSON.stringify([base, birthDate, confirmDuplicate]);
        if (signatureRef.current !== signature) { createKeyRef.current = null; signatureRef.current = signature; }
        if (!createKeyRef.current) createKeyRef.current = generateIdempotencyKey();
        const result = await createPatient({ ...base, birthDate: birthDate || null, ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }, createKeyRef.current);
        onSaved(result.item);
        createKeyRef.current = null;
      }
      onClose();
    } catch (cause) {
      if (cause instanceof DuplicateCandidatesError) { setCandidates(cause.candidates); return; }
      setError(cause instanceof ApiRequestError ? cause.message : isEdit ? "Không thể cập nhật hồ sơ bệnh nhân." : "Không thể tạo hồ sơ bệnh nhân.");
    } finally {
      setSaving(false);
    }
  }

  const field = [styles.input, { borderColor: tokens.inputBorder, color: tokens.text }];
  const picker = (open: () => void, value: string | null, placeholder: string, disabled?: boolean) => (
    <Pressable disabled={disabled} onPress={open} accessibilityRole="button" style={[styles.picker, { borderBottomColor: tokens.inputBorder, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={[styles.pickerText, { color: value ? tokens.text : tokens.placeholder }]} numberOfLines={1}>{value ?? placeholder}</Text>
      <ChevronDown size={18} color={tokens.muted} />
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={styles.header}>
          <View style={[styles.titleBadge, { backgroundColor: `${flat.accent}22` }]}>
            {isEdit ? <Pencil size={16} color={flat.accent} /> : <Plus size={18} color={flat.accent} />}
          </View>
          <Text style={[styles.title, { color: tokens.text }]}>{isEdit ? "Sửa thông tin bệnh nhân" : "Thêm bệnh nhân"}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={8}><X size={22} color={tokens.muted} /></Pressable>
        </View>
        <ScrollView style={styles.flex1} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {error ? <View style={[styles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          {candidates.length > 0 ? (
            <View style={[styles.notice, { backgroundColor: tokens.dangerSurface }]}>
              <Text style={{ color: tokens.danger, fontWeight: "700", marginBottom: 6 }}>Phát hiện hồ sơ có khả năng trùng</Text>
              {candidates.map((c) => (
                <Text key={c.id} style={{ color: tokens.danger, fontSize: 12, marginBottom: 2 }}>{c.fullName} · {c.patientCode} · {c.gender} · {c.phoneRaw ?? "—"}</Text>
              ))}
              {!isEdit ? (
                <Pressable onPress={() => { setConfirmDuplicate(true); setCandidates([]); }} style={[styles.dupButton, { borderColor: tokens.danger }]}>
                  <Text style={{ color: tokens.danger, fontWeight: "700" }}>Vẫn tạo mới</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <GroupTitle title="Thông tin cá nhân" first />
          <Text style={[styles.label, { color: tokens.muted }]}>Họ tên <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput value={fullName} onChangeText={setFullName} maxLength={200} placeholder="Nhập họ tên" placeholderTextColor={tokens.placeholder} style={field} />

          <Text style={[styles.label, { color: tokens.muted }]}>Giới tính</Text>
          <View style={styles.chips}>
            {GENDERS.map((option) => <FilterChip key={option} label={option} selected={gender === option} onPress={() => setGender(option)} />)}
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <View style={styles.labelRow}>
                <Text style={[styles.label, { color: tokens.muted }]}>Ngày sinh</Text>
                {birthDate ? <Pressable onPress={() => setBirthDate("")} hitSlop={8}><Text style={{ color: tokens.danger, fontSize: 12 }}>Xóa</Text></Pressable> : null}
              </View>
              <DateField variant="underline" value={birthDate} onChange={setBirthDate} />
              {!birthDate && legacyBirthYear ? <Text style={[styles.hint, { color: tokens.muted }]}>Hiện chỉ có năm sinh {legacyBirthYear}</Text> : null}
            </View>
            <View style={styles.flex1}>
              <Text style={[styles.label, { color: tokens.muted }]}>Số điện thoại</Text>
              <TextInput value={phoneRaw} onChangeText={setPhoneRaw} maxLength={50} keyboardType="phone-pad" placeholder="Nhập số điện thoại" placeholderTextColor={tokens.placeholder} style={field} />
            </View>
          </View>

          <GroupTitle title="Địa chỉ & ghi chú" />
          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <Text style={[styles.label, { color: tokens.muted }]}>Tỉnh/Thành phố</Text>
              {picker(() => setProvincePickerVisible(true), provinceName, "Chọn tỉnh/thành")}
            </View>
            <View style={styles.flex1}>
              <Text style={[styles.label, { color: tokens.muted }]}>Xã/Phường</Text>
              {picker(() => setWardPickerVisible(true), wardName, provinceId ? "Chọn xã/phường" : "Chọn tỉnh trước", !provinceId)}
            </View>
          </View>
          <Text style={[styles.label, { color: tokens.muted }]}>Địa chỉ</Text>
          <TextInput value={address} onChangeText={setAddress} maxLength={2000} multiline placeholder="Số nhà, đường..." placeholderTextColor={tokens.placeholder} style={[...field, styles.textArea]} />
          <Text style={[styles.label, { color: tokens.muted }]}>Ghi chú</Text>
          <TextInput value={notes} onChangeText={setNotes} maxLength={4000} multiline placeholder="Thêm ghi chú (không bắt buộc)" placeholderTextColor={tokens.placeholder} style={[...field, styles.textArea]} />
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: tokens.border, backgroundColor: tokens.background }]}>
          <Pressable disabled={saving} onPress={() => void handleSave()} accessibilityRole="button" style={({ pressed }) => [styles.pill, { backgroundColor: flat.accent }, saving && styles.disabled, pressed && !saving && styles.pressed]}>
            {saving ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[styles.pillText, { color: flat.onAccent }]}>{isEdit ? "Lưu thay đổi" : confirmDuplicate ? "Xác nhận tạo hồ sơ" : "Tạo hồ sơ"}</Text>}
          </Pressable>
        </View>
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
  flex1: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 16 },
  titleBadge: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 20, fontWeight: "800" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  label: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  labelRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  hint: { fontSize: 11, marginTop: 4 },
  input: { minHeight: 40, borderBottomWidth: 1, fontSize: 16, paddingVertical: 6 },
  textArea: { minHeight: 48, textAlignVertical: "top" },
  twoCol: { flexDirection: "row", gap: 16 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  picker: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, borderBottomWidth: 1 },
  pickerText: { flex: 1, fontSize: 16 },
  dupButton: { borderWidth: 1, borderRadius: 20, paddingVertical: 8, alignItems: "center", marginTop: 8 },
  footer: { flexDirection: "row", gap: 10, padding: 12, borderTopWidth: 1 },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  pillText: { fontSize: 15, fontWeight: "800" },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.9 },
});
