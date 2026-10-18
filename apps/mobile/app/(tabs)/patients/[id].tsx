import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { formatDateOnly } from "../../../lib/dates";
import { getPatient, type PatientRecord } from "../../../lib/patients-api";
import { listVisitsForPatient, type VisitRecord } from "../../../lib/visits-api";
import { getPrescriptionForVisit, type PrescriptionRecord } from "../../../lib/prescriptions-api";
import { getVisitAttachmentPath, listVisitAttachments, type VisitAttachmentRecord } from "../../../lib/visit-attachments-api";
import { ImageGalleryModal } from "../../../components/shared/image-gallery-modal";
import { AuthImage } from "../../../components/ui/auth-image";
import { ArrowLeft, FileText, Pencil, Phone, Plus } from "lucide-react-native";
import { FlatScreen, FlatSearch, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { VisitFormModal } from "../../../components/clinical/visit-form-modal";
import { PatientFormModal } from "../../../components/patients/patient-form-modal";
import { Avatar } from "../../../components/ui/avatar";

function ageLabel(patient: PatientRecord): string | null {
  const year = patient.birthDate ? Number(patient.birthDate.slice(0, 4)) : patient.birthYear;
  return year ? `${new Date().getFullYear() - year} tuổi` : null;
}
function formatBirth(patient: PatientRecord) {
  if (patient.birthDate) return formatDateOnly(patient.birthDate);
  return patient.birthYear ? `Năm ${patient.birthYear}` : "Chưa cập nhật ngày sinh";
}
export default function PatientDetailScreen() {
  const { id, visitId: deepLinkVisitId } = useLocalSearchParams<{ id: string; visitId?: string }>();
  const deepLinkHandledRef = useRef(false);
  const { tokens } = useTheme();

  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [patientLoading, setPatientLoading] = useState(true);
  const [patientError, setPatientError] = useState("");
  const [editVisible, setEditVisible] = useState(false);

  const [visits, setVisits] = useState<VisitRecord[] | null>(null);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState("");
  // Ảnh đính kèm của từng lượt khám: tải sau khi có danh sách, hiện ảnh đầu tiên ở đầu dòng.
  const [attachmentsByVisit, setAttachmentsByVisit] = useState<Record<string, VisitAttachmentRecord[]>>({});
  const [gallery, setGallery] = useState<{ visitId: string; index: number } | null>(null);

  // Toa thuốc của các phiếu đã hoàn thành: tải khi mở tab lần đầu.
  const [tab, setTab] = useState<"info" | "visits" | "rx">("info");
  const [rxByVisit, setRxByVisit] = useState<Record<string, PrescriptionRecord["lines"]>>({});
  const [rxSearch, setRxSearch] = useState("");

  const [visitModal, setVisitModal] = useState<{ visible: boolean; visit: VisitRecord | null }>({ visible: false, visit: null });
  function openCreateVisit() { setVisitModal({ visible: true, visit: null }); }
  function openEditVisit(visit: VisitRecord) { setVisitModal({ visible: true, visit }); }
  function reloadVisits() {
    listVisitsForPatient(id).then((items) => { setVisits(items); setAttachmentsByVisit({}); setRxByVisit({}); }).catch(() => {});
  }

  useEffect(() => {
    let cancelled = false;
    setPatientLoading(true); setPatientError("");
    getPatient(id)
      .then((result) => { if (!cancelled) setPatient(result.item); })
      .catch((cause) => { if (!cancelled) setPatientError(cause instanceof ApiRequestError ? cause.message : "Không thể tải thông tin bệnh nhân."); })
      .finally(() => { if (!cancelled) setPatientLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  const ensureVisitsLoaded = useCallback(async () => {
    if (visits !== null || visitsLoading || !patient) return;
    setVisitsLoading(true); setVisitsError("");
    try {
      const result = await listVisitsForPatient(patient.id);
      setVisits(result);
    } catch (cause) {
      setVisitsError(cause instanceof ApiRequestError ? cause.message : "Không thể tải hồ sơ bệnh.");
    } finally {
      setVisitsLoading(false);
    }
  }, [patient, visits, visitsLoading]);

  // Không còn tách tab nữa — tải Hồ sơ bệnh ngay khi có patient, hiện liền bên dưới
  // group Thông tin chung trong cùng 1 màn cuộn.
  useEffect(() => {
    if (!patient) return;
    void ensureVisitsLoaded();
  }, [patient, ensureVisitsLoaded]);

  useEffect(() => {
    if (!visits) return;
    const missing = visits.filter((visit) => !(visit.id in attachmentsByVisit));
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(missing.map((visit) => listVisitAttachments(visit.id).then((result) => [visit.id, result.items] as const).catch(() => [visit.id, [] as VisitAttachmentRecord[]] as const)))
      .then((entries) => { if (!cancelled) setAttachmentsByVisit((previous) => ({ ...previous, ...Object.fromEntries(entries) })); });
    return () => { cancelled = true; };
  }, [visits, attachmentsByVisit]);

  useEffect(() => {
    if (tab !== "rx" || !visits) return;
    const missing = visits.filter((visit) => visit.status === "CONFIRMED" && !(visit.id in rxByVisit));
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(missing.map((visit) => getPrescriptionForVisit(visit.id).then((result) => [visit.id, result.item.lines] as const).catch(() => [visit.id, [] as PrescriptionRecord["lines"]] as const)))
      .then((entries) => { if (!cancelled) setRxByVisit((previous) => ({ ...previous, ...Object.fromEntries(entries) })); })
    return () => { cancelled = true; };
  }, [tab, visits, rxByVisit]);

  // Quay lại từ màn phiếu khám (tạo/sửa) → tải lại danh sách lượt khám.
  const visitsLoadedRef = useRef(false);
  useEffect(() => { if (visits !== null) visitsLoadedRef.current = true; }, [visits]);
  useFocusEffect(useCallback(() => {
    if (!patient || !visitsLoadedRef.current) return;
    listVisitsForPatient(patient.id).then(setVisits).catch(() => {});
  }, [patient]));

  // Điều hướng từ tab Nhắc hẹn (calendar) kèm ?visitId= — tự mở đúng phiếu khám đó
  // ở chế độ sửa ngay khi danh sách lượt khám tải xong.
  useEffect(() => {
    if (!deepLinkVisitId || deepLinkHandledRef.current || !visits) return;
    const match = visits.find((v) => v.id === deepLinkVisitId);
    if (match) {
      deepLinkHandledRef.current = true;
      openEditVisit(match);
    }
  }, [deepLinkVisitId, visits]);

  const flat = useFlatColors();
  // Đang tải khi còn phiếu đã hoàn thành chưa có toa trong bộ nhớ đệm (dẫn xuất, không để trạng thái bị kẹt).
  const rxLoading = (visits ?? []).some((visit) => visit.status === "CONFIRMED" && !(visit.id in rxByVisit));
  const rxQuery = rxSearch.trim().toLowerCase();
  // Mỗi dòng thuốc đã kê ở phiếu đã hoàn thành (mới nhất trước — danh sách lượt khám đã sắp theo ngày giảm dần).
  const rxRows = (visits ?? [])
    .filter((visit) => visit.status === "CONFIRMED")
    .flatMap((visit) => (rxByVisit[visit.id] ?? []).map((line) => ({ visit, line })))
    .filter(({ visit, line }) => !rxQuery || line.medicine.name.toLowerCase().includes(rxQuery) || visit.visitCode.toLowerCase().includes(rxQuery));
  const ageText = patient ? ageLabel(patient) : null;
  const tabs = [{ key: "info" as const, label: "Thông tin chung" }, { key: "visits" as const, label: `Hồ sơ bệnh${visits ? ` (${visits.length})` : ""}` }, { key: "rx" as const, label: "Toa thuốc" }];

  return (
    <FlatScreen>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.backButton}>
          <ArrowLeft size={22} color={flat.text} />
        </Pressable>
        {patient ? (
          <>
            <Avatar name={patient.fullName} size={48} soft />
            <View style={styles.flex1}>
              <Text style={[styles.patientName, { color: flat.text }]} numberOfLines={1}>{patient.fullName}</Text>
              <Text style={[styles.profileMeta, { color: flat.label }]} numberOfLines={1}>{[patient.patientCode, ageText, patient.gender].filter(Boolean).join(" · ")}</Text>
              <Text style={[styles.profileStatus, { color: patient.active ? "#16A34A" : flat.label }]}>{patient.active ? "Đang theo dõi" : "Ngừng theo dõi"}</Text>
            </View>
            {patient.phoneRaw ? (
              <Pressable onPress={() => Linking.openURL(`tel:${patient.phoneRaw?.replace(/[^\d+]/g, "")}`).catch(() => {})} accessibilityRole="button" accessibilityLabel="Gọi bệnh nhân" style={[styles.roundButton, { backgroundColor: `${flat.accent}22` }]}>
                <Phone size={20} color={flat.accent} />
              </Pressable>
            ) : null}
          </>
        ) : <View style={styles.flex1} />}
      </View>

      <View style={[styles.tabs, { borderBottomColor: flat.line }]}>
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <Pressable key={item.key} onPress={() => setTab(item.key)} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[styles.tab, active && { borderBottomColor: flat.accent }]}>
              <Text style={[styles.tabText, { color: active ? flat.accent : flat.label }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView style={styles.flex1} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {tab === "info" ? (
          patientLoading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : patientError ? <Text style={{ color: flat.danger }}>{patientError}</Text>
          : patient ? (
            <>
              <GroupTitle
                title="Thông tin chung" first
                right={(
                  <Pressable onPress={() => setEditVisible(true)} accessibilityRole="button" accessibilityLabel="Chỉnh sửa thông tin bệnh nhân" hitSlop={8} style={[styles.roundButton, styles.smallRound, { backgroundColor: `${flat.accent}22` }]}>
                    <Pencil size={16} color={flat.accent} />
                  </Pressable>
                )}
              />
              <View style={styles.fieldGrid}>
                <Field label="Ngày sinh" value={formatBirth(patient)} tokens={tokens} />
                <Field label="Số điện thoại" value={patient.phoneRaw || "—"} tokens={tokens} />
                <Field label="Giới tính" value={patient.gender} tokens={tokens} />
                <Field label="Mã hồ sơ" value={patient.patientCode} tokens={tokens} />
                <Field label="Địa chỉ" value={[patient.address, patient.ward?.name, patient.province?.name].filter(Boolean).join(", ") || "—"} tokens={tokens} wide />
                {patient.notes ? <Field label="Ghi chú" value={patient.notes} tokens={tokens} wide /> : null}
              </View>
            </>
          ) : null
        ) : tab === "visits" ? (
          <>
            <GroupTitle
              title="Hồ sơ bệnh" first
              right={(
                <Pressable disabled={!patient} onPress={openCreateVisit} accessibilityRole="button" accessibilityLabel="Thêm lượt khám" style={[styles.roundButton, styles.smallRound, { backgroundColor: `${flat.accent}22` }]}>
                  <Plus size={20} color={flat.accent} />
                </Pressable>
              )}
            />
            {visitsLoading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
            : visitsError ? <Text style={{ color: flat.danger }}>{visitsError}</Text>
            : !visits || visits.length === 0 ? <Text style={[styles.empty, { color: flat.label }]}>Chưa có lượt khám nào.</Text>
        : visits.map((visit, index) => {
            const visitNumber = visits.length - index;
            const statusColor = visit.status === "CONFIRMED" ? "#16A34A" : visit.status === "CANCELLED" ? "#DC2626" : flat.warning;
                        const summary = visit.conclusion || visit.diagnosis || "Chưa có kết luận";
            const images = attachmentsByVisit[visit.id] ?? [];
            return (
              <Pressable key={visit.id} onPress={() => openEditVisit(visit)} accessibilityRole="button" accessibilityLabel={`Mở phiếu khám ${visit.visitCode}`} style={({ pressed }) => [styles.visitRow, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
                {images.length > 0 ? (
                  <Pressable onPress={() => setGallery({ visitId: visit.id, index: 0 })} accessibilityRole="button" accessibilityLabel={`Xem ${images.length} ảnh đính kèm`}>
                    <AuthImage path={getVisitAttachmentPath(visit.id, images[0].id, true)} style={styles.visitThumb} />
                    {images.length > 1 ? <View style={styles.thumbCount}><Text style={styles.thumbCountText}>+{images.length - 1}</Text></View> : null}
                  </Pressable>
                ) : (
                  <View style={[styles.visitThumb, styles.thumbPlaceholder, { backgroundColor: `${flat.accent}1F` }]}>
                    <FileText size={24} color={flat.accent} />
                  </View>
                )}
                <View style={styles.flex1}>
                  <View style={styles.visitTop}>
                    <Text style={[styles.visitTitle, { color: flat.text }]} numberOfLines={1}>{visit.visitCode}<Text style={styles.visitOrdinal}>  ·  Lần {visitNumber}</Text></Text>
                    <Text style={[styles.visitStatus, { color: statusColor }]}>{VISIT_STATUS_LABEL[visit.status]}</Text>
                  </View>
                  <Text style={[styles.visitSummary, { color: visit.conclusion || visit.diagnosis ? flat.text : flat.label }]} numberOfLines={2}>{summary}</Text>
                  <Text style={[styles.visitMeta, { color: flat.label }]} numberOfLines={1}>
                    {formatDateOnly(visit.visitDate)}{visit.revisitDate ? ` · Tái khám ${formatDateOnly(visit.revisitDate)}` : ""}
                  </Text>
                </View>
              </Pressable>
            );
          })}
          </>
        ) : (
          <>
            <FlatSearch value={rxSearch} onChangeText={setRxSearch} placeholder="Tìm theo tên thuốc hoặc mã phiếu khám..." style={{ marginHorizontal: 0 }} />
            {!visits || rxLoading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
            : rxRows.length === 0 ? <Text style={[styles.empty, { color: flat.label }]}>{rxSearch.trim() ? "Không có thuốc nào khớp." : "Chưa có thuốc nào được phát ở phiếu đã hoàn thành."}</Text>
            : rxRows.map(({ visit, line }) => {
              const [, month, day] = visit.visitDate.slice(0, 10).split("-");
              return (
                <Pressable key={line.id} onPress={() => openEditVisit(visit)} accessibilityRole="button" accessibilityLabel={`${line.medicine.name}, phiếu khám ${visit.visitCode}`} style={({ pressed }) => [styles.rxRow, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
                  <View style={[styles.dateBadge, { backgroundColor: `${flat.accent}1F` }]}>
                    <Text style={[styles.dateDay, { color: flat.accent }]}>{day}</Text>
                    <Text style={[styles.dateMonth, { color: flat.accent }]}>thg {Number(month)}</Text>
                  </View>
                  <View style={styles.flex1}>
                    <Text style={[styles.rxName, { color: flat.text }]}>{line.medicine.name}{line.externalPurchase ? " (mua ngoài)" : ""}</Text>
                    <Text style={[styles.rxVisit, { color: flat.label }]}>{visit.visitCode}</Text>
                  </View>
                  <View style={styles.rxQtyBox}>
                    <Text style={[styles.rxQtyNum, { color: flat.text }]}>{line.quantityBase.toLocaleString("vi-VN")}</Text>
                    <Text style={[styles.rxQty, { color: flat.label }]}>{line.unitBaseSnapshot}</Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
      <ImageGalleryModal
        visible={gallery !== null}
        images={gallery ? (attachmentsByVisit[gallery.visitId] ?? []).map((att) => ({ key: att.id, path: getVisitAttachmentPath(gallery.visitId, att.id, false) })) : []}
        startIndex={gallery?.index ?? 0}
        onClose={() => setGallery(null)}
      />
      <VisitFormModal
        visible={visitModal.visible} patientId={id} patientName={patient?.fullName ?? ""} initial={visitModal.visit}
        onClose={() => setVisitModal((current) => ({ ...current, visible: false }))} onChanged={reloadVisits} onCompleted={() => setTab("visits")}
      />
      <PatientFormModal visible={editVisible} initial={patient} onClose={() => setEditVisible(false)} onSaved={setPatient} />
    </FlatScreen>
  );
}

const VISIT_STATUS_LABEL = { DRAFT: "Nháp", CONFIRMED: "Đã hoàn thành", CANCELLED: "Đã hủy" } as const;

// Ô thông tin kiểu form: nhãn nhỏ phía trên, giá trị lớn bên dưới, không viền; wide chiếm cả hàng.
function Field({ label, value, tokens, wide }: { label: string; value: string; tokens: ReturnType<typeof useTheme>["tokens"]; wide?: boolean }) {
  return (
    <View style={wide ? styles.fieldWide : styles.fieldHalf}>
      <Text style={[styles.fieldLabel, { color: tokens.muted }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: tokens.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 12, gap: 10, paddingBottom: 140 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  backButton: { padding: 4 },
  tabs: { flexDirection: "row", borderBottomWidth: 1, paddingHorizontal: 20 },
  tab: { paddingVertical: 12, marginRight: 24, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabText: { fontSize: 15, fontWeight: "700" },
  loader: { paddingVertical: 40 },
  empty: { textAlign: "center", paddingVertical: 24 },
  patientName: { fontSize: 18, fontWeight: "800" },
  profileHeader: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 6 },
  profileMeta: { fontSize: 12, marginTop: 2 },
  profileStatus: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  roundButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  smallRound: { width: 34, height: 34, borderRadius: 17 },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 18, paddingTop: 4 },
  fieldHalf: { width: "47%", flexGrow: 1, gap: 4 },
  fieldWide: { width: "100%", gap: 4 },
  fieldLabel: { fontSize: 12 },
  fieldValue: { fontSize: 17, fontWeight: "500" },
  pressed: { opacity: 0.85 },
  visitRow: { flexDirection: "row", gap: 12, paddingVertical: 14, borderBottomWidth: 1 },
  dateBadge: { width: 52, height: 56, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dateDay: { fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] },
  dateMonth: { fontSize: 11, fontWeight: "700" },
  rxRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  rxName: { fontSize: 14, fontWeight: "700" },
  rxVisit: { fontSize: 11, marginTop: 2 },
  rxQtyBox: { alignItems: "flex-end" },
  rxQtyNum: { fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] },
  rxQty: { fontSize: 11 },
  thumbPlaceholder: { alignItems: "center", justifyContent: "center" },
  visitThumb: { width: 60, height: 60, borderRadius: 14 },
  thumbCount: { position: "absolute", right: 4, bottom: 4, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  thumbCountText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  visitTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  visitTitle: { flex: 1, fontSize: 15, fontWeight: "800" },
  visitOrdinal: { fontSize: 13, fontWeight: "400" },
  visitStatus: { fontSize: 12, fontWeight: "700" },
  visitSummary: { fontSize: 13, marginTop: 3 },
  visitMeta: { fontSize: 12, marginTop: 4 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  sectionAccent: { width: 4, height: 18, borderRadius: 2 },
  sectionLabel: { fontSize: 17, fontWeight: "800", flex: 1 },
  flex1: { flex: 1 },
});

