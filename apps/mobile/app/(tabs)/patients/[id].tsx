import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
import { getPatient, type PatientRecord } from "../../../lib/patients-api";
import { listVisitsForPatient, type VisitRecord, type VisitStatus } from "../../../lib/visits-api";
import { getPrescriptionForVisit, type PrescriptionRecord } from "../../../lib/prescriptions-api";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";

type TabKey = "info" | "visits" | "prescriptions";

const VISIT_STATUS_LABEL: Record<VisitStatus, string> = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CANCELLED: "Đã hủy" };
const VISIT_STATUS_TONE: Record<VisitStatus, "neutral" | "success" | "danger"> = { DRAFT: "neutral", CONFIRMED: "success", CANCELLED: "danger" };

function formatDateOnly(value: string) {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}
function formatBirth(patient: PatientRecord) {
  if (patient.birthDate) return formatDateOnly(patient.birthDate);
  return patient.birthYear ? `Năm ${patient.birthYear}` : "Chưa cập nhật ngày sinh";
}
function formatVnd(value: number) {
  return `${value.toLocaleString("vi-VN")} đ`;
}

export default function PatientDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tokens } = useTheme();
  const [tab, setTab] = useState<TabKey>("info");

  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [patientLoading, setPatientLoading] = useState(true);
  const [patientError, setPatientError] = useState("");

  const [visits, setVisits] = useState<VisitRecord[] | null>(null);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState("");
  const [expandedVisitId, setExpandedVisitId] = useState<string | null>(null);

  const [prescriptions, setPrescriptions] = useState<Map<string, PrescriptionRecord> | null>(null);
  const [prescriptionsLoading, setPrescriptionsLoading] = useState(false);
  const [prescriptionsError, setPrescriptionsError] = useState("");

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
      const result = await listVisitsForPatient(patient.id, patient.patientCode);
      setVisits(result);
    } catch (cause) {
      setVisitsError(cause instanceof ApiRequestError ? cause.message : "Không thể tải hồ sơ bệnh.");
    } finally {
      setVisitsLoading(false);
    }
  }, [patient, visits, visitsLoading]);

  const ensurePrescriptionsLoaded = useCallback(async () => {
    if (prescriptions !== null || prescriptionsLoading || !visits) return;
    setPrescriptionsLoading(true); setPrescriptionsError("");
    try {
      const entries = await Promise.all(visits.map(async (visit) => [visit.id, (await getPrescriptionForVisit(visit.id)).item] as const));
      setPrescriptions(new Map(entries));
    } catch (cause) {
      setPrescriptionsError(cause instanceof ApiRequestError ? cause.message : "Không thể tải đơn thuốc.");
    } finally {
      setPrescriptionsLoading(false);
    }
  }, [visits, prescriptions, prescriptionsLoading]);

  function selectTab(next: TabKey) {
    setTab(next);
    if (next === "visits") void ensureVisitsLoaded();
    if (next === "prescriptions") { void ensureVisitsLoaded().then(() => void ensurePrescriptionsLoaded()); }
  }

  useEffect(() => {
    if (tab === "prescriptions" && visits !== null) void ensurePrescriptionsLoaded();
  }, [tab, visits, ensurePrescriptionsLoaded]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
      <View style={[styles.tabRow, { borderBottomColor: tokens.border, backgroundColor: tokens.surface }]}>
        {([["info", "Thông tin"], ["visits", "Hồ sơ bệnh"], ["prescriptions", "Đơn thuốc"]] as const).map(([key, label]) => (
          <Pressable key={key} onPress={() => selectTab(key)} style={styles.tabButton}>
            <Text style={[styles.tabLabel, { color: tab === key ? tokens.primary : tokens.muted, fontWeight: tab === key ? "700" : "600" }]}>{label}</Text>
            {tab === key ? <View style={[styles.tabUnderline, { backgroundColor: tokens.primary }]} /> : null}
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {tab === "info" ? (
          patientLoading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : patientError ? <Text style={{ color: tokens.danger }}>{patientError}</Text>
          : patient ? (
            <Card>
              <View style={styles.infoHeaderRow}>
                <Text style={[styles.patientName, { color: tokens.text }]}>{patient.fullName}</Text>
                <Badge label={patient.active ? "Đang theo dõi" : "Ngừng theo dõi"} tone={patient.active ? "success" : "danger"} />
              </View>
              <InfoRow label="Mã hồ sơ" value={patient.patientCode} tokens={tokens} />
              <InfoRow label="Giới tính" value={patient.gender} tokens={tokens} />
              <InfoRow label="Ngày sinh" value={formatBirth(patient)} tokens={tokens} />
              <InfoRow label="Số điện thoại" value={patient.phoneRaw || "Chưa có SĐT"} tokens={tokens} />
              <InfoRow label="Địa chỉ" value={[patient.address, patient.ward?.name, patient.province?.name].filter(Boolean).join(", ") || "Chưa có địa chỉ"} tokens={tokens} />
              {patient.notes ? <InfoRow label="Ghi chú" value={patient.notes} tokens={tokens} /> : null}
            </Card>
          ) : null
        ) : null}

        {tab === "visits" ? (
          visitsLoading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : visitsError ? <Text style={{ color: tokens.danger }}>{visitsError}</Text>
          : !visits || visits.length === 0 ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có lượt khám nào.</Text>
          : visits.map((visit) => {
              const expanded = expandedVisitId === visit.id;
              return (
                <Pressable key={visit.id} onPress={() => setExpandedVisitId(expanded ? null : visit.id)}>
                  <Card style={styles.visitCard}>
                    <View style={styles.infoHeaderRow}>
                      <Text style={[styles.visitDate, { color: tokens.text }]}>{formatDateOnly(visit.visitDate)}</Text>
                      <Badge label={VISIT_STATUS_LABEL[visit.status]} tone={VISIT_STATUS_TONE[visit.status]} />
                    </View>
                    <Text style={[styles.visitReason, { color: tokens.muted }]}>{visit.reasonForVisit || "Chưa ghi lý do khám"}</Text>
                    {expanded ? (
                      <View style={styles.visitDetail}>
                        {visit.symptoms ? <InfoRow label="Triệu chứng" value={visit.symptoms} tokens={tokens} /> : null}
                        {visit.examFindings ? <InfoRow label="Khám lâm sàng" value={visit.examFindings} tokens={tokens} /> : null}
                        {visit.diagnosis ? <InfoRow label="Chẩn đoán" value={visit.diagnosis} tokens={tokens} /> : null}
                        {visit.conclusion ? <InfoRow label="Kết luận" value={visit.conclusion} tokens={tokens} /> : null}
                        {visit.recommendation ? <InfoRow label="Hướng dẫn" value={visit.recommendation} tokens={tokens} /> : null}
                        <InfoRow label="Phí khám" value={formatVnd(visit.serviceFeeVnd)} tokens={tokens} />
                      </View>
                    ) : null}
                  </Card>
                </Pressable>
              );
            })
        ) : null}

        {tab === "prescriptions" ? (
          visitsLoading || prescriptionsLoading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : visitsError || prescriptionsError ? <Text style={{ color: tokens.danger }}>{visitsError || prescriptionsError}</Text>
          : !visits || visits.length === 0 ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có lượt khám nào.</Text>
          : visits.map((visit) => {
              const prescription = prescriptions?.get(visit.id);
              return (
                <Card key={visit.id} style={styles.visitCard}>
                  <View style={styles.infoHeaderRow}>
                    <Text style={[styles.visitDate, { color: tokens.text }]}>{formatDateOnly(visit.visitDate)}</Text>
                    <Text style={[styles.detail, { color: tokens.muted }]}>{prescription ? formatVnd(prescription.totalAmountVnd) : "—"}</Text>
                  </View>
                  {!prescription || prescription.lines.length === 0 ? (
                    <Text style={[styles.empty, { color: tokens.muted, paddingVertical: 8 }]}>Chưa có thuốc.</Text>
                  ) : (
                    prescription.lines.map((line) => (
                      <View key={line.id} style={styles.lineRow}>
                        <Text style={[styles.lineName, { color: tokens.text }]} numberOfLines={1}>{line.medicine.name}</Text>
                        <Text style={[styles.detail, { color: tokens.muted }]}>{line.quantityBase} {line.unitBaseSnapshot} · {formatVnd(line.lineAmountVnd)}</Text>
                      </View>
                    ))
                  )}
                </Card>
              );
            })
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({ label, value, tokens }: { label: string; value: string; tokens: ReturnType<typeof useTheme>["tokens"] }) {
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: tokens.muted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: tokens.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  tabRow: { flexDirection: "row", borderBottomWidth: 1 },
  tabButton: { flex: 1, alignItems: "center", paddingVertical: 12 },
  tabLabel: { fontSize: 13 },
  tabUnderline: { height: 2, width: "60%", borderRadius: 1, marginTop: 6 },
  body: { padding: 16, gap: 10, paddingBottom: 32 },
  loader: { paddingVertical: 40 },
  empty: { textAlign: "center", paddingVertical: 24 },
  infoHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  patientName: { fontSize: 17, fontWeight: "700", flex: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: 6 },
  infoLabel: { fontSize: 12 },
  infoValue: { fontSize: 13, fontWeight: "600", flex: 1, textAlign: "right" },
  visitCard: { marginBottom: 10 },
  visitDate: { fontSize: 14, fontWeight: "700" },
  visitReason: { fontSize: 13 },
  visitDetail: { marginTop: 8, borderTopWidth: 1, borderTopColor: "transparent", paddingTop: 4 },
  detail: { fontSize: 12 },
  lineRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 6 },
  lineName: { fontSize: 13, fontWeight: "600", flex: 1 },
});
