"use client";

import Link from "next/link";
import { DiagnosisEditor, type DiagnosisItem } from "../diagnosis-editor";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, App, Button, DatePicker, Dropdown, Flex, InputNumber, Input, Select, Space, Table, Tabs, Tag, Typography, type MenuProps } from "antd";
import { ArrowLeftOutlined, CheckCircleOutlined, StopOutlined, UndoOutlined, CalendarOutlined, DollarOutlined, FileTextOutlined, IdcardOutlined, PhoneOutlined, EditOutlined, ExperimentOutlined, LockOutlined, MedicineBoxOutlined, PlusOutlined, MoreOutlined, PrinterOutlined, SaveOutlined, SearchOutlined, SolutionOutlined, UserOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { fetchWithRefresh } from "@/app/api-client";
import { DEFAULT_VISIT_BACK } from "@/shared/visit-back";
import { BodyMapPicker } from "@/app/components/body-map-picker";
import { BodySiteHistory } from "@/app/components/body-site-history";
import { ClinicTable } from "@/app/components/clinic-table";
import { useCan } from "@/app/components/permissions";
import { bodySiteLabel, type BodySiteValue } from "@/shared/body-regions";

/** Tạm ẩn trường "Vị trí" (bản đồ cơ thể) trên phiếu khám (29/11/2026). Dữ liệu đã lưu giữ nguyên và vẫn gửi lại khi lưu phiếu; bật lại bằng true. */
const SHOW_BODY_SITES = false;
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { formatClinicTime } from "@/shared/queue-timing";
import type { VisitPageData } from "@/server/clinical/application/visit-page";
import { ParaclinicalCard } from "../paraclinical-card";
import { PrescriptionSection, type PageLine } from "../prescription-section";
import { VisitAttachments } from "../visit-attachments";
import { Empty, Field, FieldGrid, Group, orEmpty, ProgressStepper } from "../visit-fields";
import { useVisitLifecycle } from "../visit-lifecycle";
import { VisitStatusTags } from "../visit-status";
import { Note } from "@/app/components/note";
import { CollectPaymentModal, VoidPaymentModal, type PayTarget } from "@/app/components/payment-dialogs";

const { Text } = Typography;
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const METHOD_LABEL = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" } as const;
const DATE_FORMAT = "DD/MM/YYYY";
type PatientOption = { id: string; patientCode: string; fullName: string; phoneRaw: string | null; gender?: string; birthDate?: string | null };

type Draft = { visitDate: string; reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; revisitDate: string | null; weightKg: number | null; treatmentForm: string | null; diagnoses: DiagnosisItem[]; serviceFee: number; bodySites: BodySiteValue[] };
const toDraft = (visit: VisitPageData["visit"]): Draft => ({
  visitDate: visit.visitDate, reasonForVisit: visit.reasonForVisit, symptoms: visit.symptoms, examFindings: visit.examFindings, diagnosis: visit.diagnosis, conclusion: visit.conclusion,
  recommendation: visit.recommendation, revisitDate: visit.revisitDate, weightKg: visit.weightKg, treatmentForm: visit.treatmentForm, diagnoses: visit.diagnoses, serviceFee: visit.serviceFee, bodySites: visit.bodySites,
});

function ageText(birthDate: string | null | undefined): string {
  if (!birthDate) return "";
  const born = new Date(`${birthDate}T00:00:00Z`);
  const today = new Date();
  let age = today.getUTCFullYear() - born.getUTCFullYear();
  if (today.getUTCMonth() < born.getUTCMonth() || (today.getUTCMonth() === born.getUTCMonth() && today.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 ? `${age} tuổi` : "";
}

/** Nhóm bị che vì thiếu quyền xem: giữ chỗ để người dùng biết phiếu còn phần khác thay vì tưởng trống. */
function HiddenGroup({ id, title, icon }: { id: string; title: string; icon: ReactNode }) {
  return <Group id={id} title={title} icon={icon}><Flex align="center" gap={8} style={{ color: "var(--muted)" }}><LockOutlined />Bạn chưa có quyền xem nhóm này.</Flex></Group>;
}
const Later = ({ text }: { text: string }) => <Text type="secondary">{text}</Text>;

/** Tiến độ suy ra từ dữ liệu phiếu (không lưu): chỉ tính các bước người dùng thấy được. */
function progressSteps(data: VisitPageData, creating: boolean) {
  const { visit, hiddenGroups, billing } = data;
  if (creating) return [{ title: "Khám", status: "process" as const }, { title: "Hoàn thành", status: "wait" as const }];
  const done = visit.status === "CONFIRMED";
  const hasOrders = !hiddenGroups.includes("paraclinical") && visit.paraclinicalOpenOrders + visit.paraclinicalResultedOrders > 0;
  const steps: Array<{ title: string; status: "finish" | "process" | "wait" }> = [{ title: "Khám", status: done || visit.paraclinicalOpenOrders > 0 || visit.paraclinicalResultedOrders > 0 ? "finish" : "process" }];
  if (hasOrders) steps.push({ title: "Cận lâm sàng", status: visit.paraclinicalOpenOrders > 0 ? "process" : "finish" });
  steps.push({ title: "Hoàn thành", status: done ? "finish" : visit.paraclinicalOpenOrders > 0 ? "wait" : hasOrders ? "process" : "wait" });
  if (billing?.payment.paymentEnabled && done) steps.push({ title: "Thu ngân", status: billing.payment.payments.length > 0 && billing.payment.outstanding <= 0 ? "finish" : "process" });
  return steps;
}

/** Ô chọn bệnh nhân (trang tạo mới): tìm theo tên, mã hồ sơ hoặc số điện thoại. */
function PatientPicker({ value, onChange }: { value: PatientOption | null; onChange: (patient: PatientOption | null) => void }) {
  const [options, setOptions] = useState<PatientOption[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef(0);
  function search(text: string) {
    clearTimeout(timer.current);
    const id = ++request.current;
    if (!text.trim()) { setOptions([]); return; }
    timer.current = setTimeout(() => {
      void fetchWithRefresh(`/api/clinical/patients?search=${encodeURIComponent(text)}&page=1&pageSize=10`).then((response) => response.json()).then((body) => { if (id === request.current) setOptions(body.items ?? []); }).catch(() => undefined);
    }, 250);
  }
  const all = value && !options.some((option) => option.id === value.id) ? [value, ...options] : options;
  return (
    <Select
      showSearch filterOption={false} variant="borderless" value={value?.id} onSearch={search} suffixIcon={<SearchOutlined />} placeholder="Gõ tên, mã hồ sơ hoặc số điện thoại" notFoundContent={null} style={{ width: "100%" }}
      onChange={(id) => onChange(all.find((option) => option.id === id) ?? null)}
      options={all.map((patient) => ({ value: patient.id, label: `${patient.fullName} · ${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` }))}
    />
  );
}

export function VisitPageView({ data, canEdit, mode = "view", initialEditing = false, initialPatient = null, back = DEFAULT_VISIT_BACK }: { data: VisitPageData; canEdit: boolean; mode?: "view" | "create"; initialEditing?: boolean; initialPatient?: PatientOption | null; back?: { href: string; label: string } }) {
  const router = useRouter();
  const { message } = App.useApp();
  const can = useCan();
  const creating = mode === "create";
  const { visit, hiddenGroups, billing } = data;
  const hidden = (group: VisitPageData["hiddenGroups"][number]) => hiddenGroups.includes(group);
  const [editing, setEditing] = useState(creating || (initialEditing && canEdit));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [voidTarget, setVoidTarget] = useState<{ visitId: string; label: string } | null>(null);
  const [patient, setPatient] = useState<PatientOption | null>(initialPatient);
  const [draft, setDraft] = useState<Draft>(() => toDraft(visit));
  const [lines, setLines] = useState<PageLine[]>(data.prescriptionLines ?? []);
  const [rxPickerOpen, setRxPickerOpen] = useState(false);
  const [clsAmount, setClsAmount] = useState(visit.paraclinicalAmount);
  const [baseline, setBaseline] = useState(() => JSON.stringify(toDraft(visit)));
  const createKey = useRef(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");
  const dirty = editing && JSON.stringify(draft) !== baseline;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((previous) => ({ ...previous, [key]: value }));

  const lifecycle = useVisitLifecycle({ onDone: (kind, id) => {
    if (kind === "reopen") router.replace(`/visits/${id}?edit=1${back.href === DEFAULT_VISIT_BACK.href ? "" : `&from=${encodeURIComponent(back.href)}`}`); // phiếu về nháp: vào thẳng chế độ sửa
    else router.refresh();
  } });
  const lifecycleVisit = { id: visit.id, visitCode: visit.visitCode, patientName: visit.patient.fullName };
  const [completing, setCompleting] = useState(false);
  async function startComplete() {
    if (completing || lifecycle.busy) return;
    setCompleting(true); setError("");
    try { await lifecycle.openCompleteDialog(visit.id, [visit.visitCode, visit.patient.fullName].filter(Boolean).join(" · "), setError); }
    finally { setCompleting(false); }
  }
  const canComplete = !creating && visit.status === "DRAFT" && can("visit.complete") && !hidden("prescription");

  // Rời trang khi còn thay đổi chưa lưu thì hỏi lại.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const showFee = !hidden("billing");
  const linesTotal = lines.filter((line) => !line.externalPurchase).reduce((sum, line) => sum + (line.amount ?? 0), 0);
  const fee = editing ? draft.serviceFee : visit.serviceFee;
  // Tiền toa chỉ vào tổng phiếu với toa theo quy trình cũ; toa mới thu riêng ở quầy dược.
  const rxAmount = !visit.prescription.billedWithVisit ? 0 : data.prescriptionLines ? linesTotal : visit.prescription.totalAmount;
  const total = fee + (!visit.prescription.billedWithVisit ? 0 : editing || !hidden("prescription") ? rxAmount : visit.prescription.totalAmount) + (editing ? clsAmount : visit.paraclinicalAmount);
  const shown = creating ? { ...visit.patient, ...(patient ?? {}) } : visit.patient;
  const age = ageText(shown.birthDate);
  const displayName = creating ? (patient?.fullName ?? "Phiếu khám mới") : visit.patient.fullName;

  async function save() {
    setError("");
    if (creating && !patient) { setError("Hãy chọn bệnh nhân."); return; }
    setSaving(true);
    try {
      const payload = {
        patientId: creating ? patient!.id : visit.patient.id, visitDate: draft.visitDate, reasonForVisit: draft.reasonForVisit, symptoms: draft.symptoms, examFindings: draft.examFindings,
        diagnosis: draft.diagnosis, conclusion: draft.conclusion, recommendation: draft.recommendation, revisitDate: draft.revisitDate, weightKg: draft.weightKg, treatmentForm: draft.treatmentForm, diagnoses: draft.diagnoses.filter((item) => item.icdCode.trim() || item.icdName.trim() || item.conclusion.trim()), bodySites: draft.bodySites,
        ...(showFee ? { serviceFee: draft.serviceFee } : {}),
      };
      const response = await fetchWithRefresh(creating ? "/api/clinical/visits" : `/api/clinical/visits/${visit.id}`, {
        method: creating ? "POST" : "PUT", headers: { "content-type": "application/json", ...(creating ? { "idempotency-key": createKey.current } : {}) }, body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.item) throw new Error(body?.error?.message ?? "Không thể lưu phiếu khám.");
      message.success(creating ? "Đã tạo phiếu khám." : "Đã lưu phiếu khám.");
      setBaseline(JSON.stringify(draft));
      if (creating) router.push(`/visits/${body.item.id}?edit=1`); // vào thẳng chế độ sửa để chỉ định cận lâm sàng và kê toa
      else { setEditing(false); router.refresh(); }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể lưu phiếu khám."); }
    finally { setSaving(false); }
  }

  function cancel() {
    if (creating) { router.push("/visits"); return; }
    setDraft(toDraft(visit)); setLines(data.prescriptionLines ?? []); setError(""); setEditing(false);
  }

  const menu: MenuProps["items"] = creating ? [] : [
    ...(visit.status === "CONFIRMED" && can("visit.reopen") ? [
      { key: "reopen", icon: <UndoOutlined />, label: "Mở lại để chỉnh sửa", onClick: () => void lifecycle.openReopenDialog(lifecycleVisit, "reopen") },
      { key: "cancel", icon: <StopOutlined />, danger: true, label: "Hủy phiếu", onClick: () => void lifecycle.openReopenDialog(lifecycleVisit, "cancel") },
    ] : []),
    ...(!hidden("prescription") && lines.length > 0 ? [{ key: "rx", icon: <PrinterOutlined />, label: <a href={`/visits/${visit.id}/print-prescription`} target="_blank" rel="noopener noreferrer">In toa</a> }] : []),
    ...(!hidden("paraclinical") && visit.paraclinicalOpenOrders + visit.paraclinicalResultedOrders > 0 ? [{ key: "orders", icon: <PrinterOutlined />, label: <a href={`/visits/${visit.id}/print-orders`} target="_blank" rel="noopener noreferrer">In phiếu chỉ định</a> }] : []),
    ...(!hidden("clinical") ? [{ key: "summary", icon: <PrinterOutlined />, label: <a href={`/visits/${visit.id}/print`} target="_blank" rel="noopener noreferrer">In phiếu khám</a> }] : []),
    ...(billing && billing.payment.payments.length > 0 ? [{ key: "receipt", icon: <PrinterOutlined />, label: <a href={`/visits/${visit.id}/receipt`} target="_blank" rel="noopener noreferrer">In phiếu thu</a> }] : []),
  ];
  const [tab, setTab] = useState<"exam" | "paraclinical" | "prescription" | "billing">("exam");
  const orderCount = visit.paraclinicalOpenOrders + visit.paraclinicalResultedOrders;
  const tabItems = useMemo(() => [
    { key: "exam", label: "Khám và kết luận" },
    { key: "paraclinical", label: orderCount > 0 && !hiddenGroups.includes("paraclinical") ? `Cận lâm sàng (${orderCount})` : "Cận lâm sàng" },
    { key: "prescription", label: lines.length > 0 ? `Toa thuốc (${lines.length})` : "Toa thuốc" },
    { key: "billing", label: "Chi phí và thanh toán" },
  ], [orderCount, hiddenGroups, lines.length]);
  // Thu trên phiếu (D53): có chặng Thu ngân hoặc Express. Phiếu miễn phí vẫn cần xác nhận 0 đồng một lần.
  const cashier = billing?.payment.paymentEnabled === true && visit.status === "CONFIRMED";
  const regularPayments = billing ? billing.payment.payments.filter((payment) => payment.kind === "REGULAR").length : 0;
  const canCollect = cashier && billing !== null && can("payment.collect") && (billing.payment.outstanding > 0 || (billing.payment.due === 0 && billing.payment.payments.length === 0));
  const canVoidPayment = billing !== null && billing.payment.paymentEnabled && billing.payment.payments.length > 0 && can("payment.void");
  const area = (placeholder: string) => <Later text={placeholder} />;
  const meta: Array<{ key: string; icon: ReactNode; text: ReactNode }> = [
    ...(shown.patientCode ? [{ key: "code", icon: <IdcardOutlined />, text: <b>{shown.patientCode}</b> }] : []),
    ...(shown.gender || age ? [{ key: "demo", icon: <UserOutlined />, text: <b>{[shown.gender, age].filter(Boolean).join(" · ")}</b> }] : []),
    ...(shown.phoneRaw ? [{ key: "phone", icon: <PhoneOutlined />, text: <b>{shown.phoneRaw}</b> }] : []),
    ...(!creating ? [{ key: "visit", icon: <FileTextOutlined />, text: <b>{visit.visitCode ?? "—"}</b> }] : []),
    { key: "date", icon: <CalendarOutlined />, text: <b>{formatDateOnlyVi(visit.visitDate)}</b> },
  ];

  return (
    <div className="visit-page">
      <div className="vp-top">
        <div className="vp-top-row">
          <Link href={back.href} className="visit-page-back" aria-label={`Quay lại ${back.label}`}><ArrowLeftOutlined /> {back.label}</Link>
          <ProgressStepper steps={progressSteps(data, creating)} />
          <span />
        </div>

        <section className="vp-patient" aria-label="Thông tin bệnh nhân">
          <span className="vp-avatar" aria-hidden>{(displayName || "?").slice(0, 1).toUpperCase()}</span>
          <div className="vp-patient-main">
            {creating && !patient ? (
              <div style={{ maxWidth: 520 }}><PatientPicker value={patient} onChange={setPatient} /></div>
            ) : (
              <h2 className="vp-patient-name">{displayName}</h2>
            )}
            {creating && patient && <div style={{ maxWidth: 520 }}><PatientPicker value={patient} onChange={setPatient} /></div>}
            <div className="vp-meta">{meta.map((item) => <span key={item.key} className="vp-meta-item">{item.icon}{item.text}</span>)}</div>
          </div>
          <div className="vp-patient-side">
            {creating ? <Tag color="warning" style={{ marginInlineEnd: 0 }}>Phiếu mới</Tag> : <VisitStatusTags visit={visit} />}
            <Space>
              {editing ? (
                <>
                  <Button onClick={cancel} disabled={saving}>Hủy</Button>
                  <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void save()}>{creating ? "Tạo phiếu" : "Lưu"}</Button>
                </>
              ) : (
                <>
                  {canEdit && <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>Chỉnh sửa</Button>}
                  {canComplete && <Button type="primary" icon={<CheckCircleOutlined />} loading={completing} onClick={() => void startComplete()}>Hoàn thành</Button>}
                </>
              )}
              {menu.length > 0 && <Dropdown menu={{ items: menu }} trigger={["click"]} placement="bottomRight"><Button icon={<MoreOutlined />} aria-label="Thao tác khác" /></Dropdown>}
            </Space>
          </div>
        </section>

        <Tabs className="vp-tabs-bar" activeKey={tab} onChange={(key) => setTab(key as typeof tab)} items={tabItems} />
      </div>

      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      {visit.status === "CANCELLED" && <Note tone="danger">{`Phiếu đã hủy${visit.cancelReason ? `: ${visit.cancelReason}` : ""}`}</Note>}
      {visit.reopenedAt && visit.status === "DRAFT" && <Note>{`Phiếu được mở lại để chỉnh sửa${visit.reopenReason ? `: ${visit.reopenReason}` : ""}`}</Note>}

      {lifecycle.dialogs}

      <main className="vp-panel">
        {tab === "exam" && (hidden("clinical") ? <HiddenGroup id="kham-ket-luan" title="Khám và kết luận" icon={<SolutionOutlined />} /> : (
          <Group id="kham-ket-luan" title="Khám và kết luận" icon={<SolutionOutlined />}>
            <FieldGrid>
              <Field label="Ngày khám" required={editing}>
                {editing ? <DatePicker variant="borderless" allowClear={false} format={DATE_FORMAT} value={dayjs(draft.visitDate)} onChange={(value) => value && set("visitDate", value.format("YYYY-MM-DD"))} /> : formatDateOnlyVi(visit.visitDate)}
              </Field>
              <Field label="Hẹn tái khám">
                {editing ? <DatePicker variant="borderless" format={DATE_FORMAT} value={draft.revisitDate ? dayjs(draft.revisitDate) : null} onChange={(value) => set("revisitDate", value ? value.format("YYYY-MM-DD") : null)} /> : visit.revisitDate ? formatDateOnlyVi(visit.revisitDate) : <Empty />}
              </Field>
              <Field label="Hình thức điều trị">
                {editing
                  ? <Select variant="borderless" allowClear placeholder="Chọn hình thức điều trị" value={draft.treatmentForm ?? undefined} onChange={(value) => set("treatmentForm", value ?? null)} options={data.treatmentFormOptions.map((form) => ({ value: form.code, label: `${form.code} - ${form.name}` }))} style={{ width: "100%" }} />
                  : visit.treatmentForm ? (data.treatmentFormOptions.find((form) => form.code === visit.treatmentForm)?.name ?? visit.treatmentForm) : <Empty />}
              </Field>
              <Field label="Cân nặng (kg)">
                {editing ? <InputNumber variant="borderless" min={0.1} max={500} step={0.1} precision={1} value={draft.weightKg} onChange={(value) => set("weightKg", value === null ? null : Number(value))} style={{ width: "100%" }} /> : visit.weightKg !== null ? `${visit.weightKg.toLocaleString("vi-VN")} kg` : <Empty />}
              </Field>
              <Field label="Lý do khám" wide>{editing ? <Input.TextArea variant="borderless" autoSize={{ minRows: 1, maxRows: 4 }} maxLength={500} value={draft.reasonForVisit} onChange={(event) => set("reasonForVisit", event.target.value)} /> : orEmpty(visit.reasonForVisit)}</Field>
              {SHOW_BODY_SITES && (
                <Field label="Vị trí" wide>
                  {editing ? (
                    <div style={{ display: "grid", gap: 8 }}>
                      <BodyMapPicker value={draft.bodySites} onChange={(next) => set("bodySites", next)} />
                      <BodySiteHistory patientId={creating ? patient?.id ?? null : visit.patient.id} excludeVisitId={creating ? null : visit.id} selected={draft.bodySites} />
                    </div>
                  ) : visit.bodySites.length > 0 ? <Flex gap={6} wrap>{visit.bodySites.map((site) => <Tag key={`${site.regionCode}:${site.side}`} color="processing" style={{ marginInlineEnd: 0 }}>{bodySiteLabel(site)}</Tag>)}</Flex> : <Empty />}
                </Field>
              )}
              <Field label="Chẩn đoán ICD-10" wide>
                <DiagnosisEditor value={draft.diagnoses} onChange={(next) => set("diagnoses", next)} editing={editing} />
              </Field>
              {([["symptoms", "Mô tả bệnh", 2000], ["examFindings", "Khám thực thể", 2000], ["diagnosis", "Chẩn đoán (văn bản)", 1000], ["conclusion", "Kết luận", 2000], ["recommendation", "Lời dặn", 2000]] as const).map(([key, label, max]) => (
                <Field key={key} label={label} wide>
                  {editing ? <Input.TextArea variant="borderless" autoSize={{ minRows: 1, maxRows: 8 }} maxLength={max} value={draft[key]} onChange={(event) => set(key, event.target.value)} /> : key === "diagnosis" && visit.diagnosis ? <strong>{visit.diagnosis}</strong> : orEmpty(visit[key])}
                </Field>
              ))}
              <Field label="Ảnh và tệp đính kèm" wide>{creating ? area("Lưu phiếu để đính kèm ảnh và tệp.") : <VisitAttachments visitId={visit.id} editing={editing} />}</Field>
            </FieldGrid>
          </Group>
        ))}

        {tab === "paraclinical" && (hidden("paraclinical") ? <HiddenGroup id="can-lam-sang" title="Cận lâm sàng" icon={<ExperimentOutlined />} /> : creating ? (
          <Group id="can-lam-sang" title="Cận lâm sàng" icon={<ExperimentOutlined />}>{area("Lưu phiếu rồi chỉ định cận lâm sàng ở bước sau.")}</Group>
        ) : <div id="can-lam-sang" className="vp-card-as-group"><ParaclinicalCard visitId={visit.id} visitStatus={visit.status} onAmountChange={setClsAmount} /></div>)}

        {tab === "prescription" && (hidden("prescription") ? <HiddenGroup id="toa-thuoc" title="Toa thuốc" icon={<MedicineBoxOutlined />} /> : (
          <Group id="toa-thuoc" title="Toa thuốc" icon={<MedicineBoxOutlined />} extra={<Space size={8}>{editing && !creating && data.prescribingBlockers.length === 0 && <Button icon={<PlusOutlined />} onClick={() => setRxPickerOpen(true)}>Thêm thuốc</Button>}</Space>}>
            {creating ? area("Lưu phiếu rồi kê toa ở bước sau.") : <PrescriptionSection pickerOpen={rxPickerOpen} onPickerOpenChange={setRxPickerOpen} visitId={visit.id} lines={lines} onLinesChange={setLines} editing={editing} showPrice={!hidden("billing")} blockers={data.prescribingBlockers} patientId={visit.patient.id} nationalRxEnabled={data.nationalRxEnabled} nationalCodes={data.nationalCodes} />}
          </Group>
        ))}

        {tab === "billing" && (hidden("billing") ? <HiddenGroup id="chi-phi" title="Chi phí và thanh toán" icon={<DollarOutlined />} /> : (
          <Group id="chi-phi" title="Chi phí và thanh toán" icon={<DollarOutlined />} extra={!editing && (canCollect || canVoidPayment) ? <Space size={8}>
            {canVoidPayment && <Button icon={<UndoOutlined />} onClick={() => setVoidTarget({ visitId: visit.id, label: visit.visitCode ?? "phiếu khám" })}>Hủy khoản thu</Button>}
            {canCollect && billing && <Button type="primary" icon={<DollarOutlined />} onClick={() => setPayTarget({ visitId: visit.id, label: visit.visitCode ?? "phiếu khám", patientCode: shown.patientCode ?? undefined, due: billing.payment.due, paid: billing.payment.paid, paymentCount: regularPayments })}>Thu tiền</Button>}
          </Space> : undefined}>
            <FieldGrid>
              <Field label="Phí khám (đ)">
                {editing ? <InputNumber variant="borderless" min={0} step={1000} precision={0} value={draft.serviceFee} onChange={(value) => set("serviceFee", Number(value ?? 0))} formatter={(value) => `${value ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, ".")} parser={(value) => Number((value ?? "").replace(/\./g, ""))} /> : money(visit.serviceFee)}
              </Field>
              <Field label="Cận lâm sàng">{money(editing ? clsAmount : visit.paraclinicalAmount)}</Field>
              {visit.prescription.billedWithVisit && <Field label="Toa thuốc">{money(rxAmount)}</Field>}
              <Field label="Tổng phải thu"><strong style={{ color: "var(--primary-dark)", fontSize: 16 }}>{money(total)}</strong></Field>
              {cashier && billing && <Field label="Đã thu">{money(billing.payment.paid)}</Field>}
              {cashier && billing && billing.payment.outstanding > 0 && <Field label="Còn nợ"><strong style={{ color: "var(--warning)" }}>{money(billing.payment.outstanding)}</strong></Field>}
            </FieldGrid>
            {billing && !creating && (
              <>
                <ClinicTable
                  dataSource={billing.lines} rowKey={(line, index) => `${line.label}-${index}`} pagination={false} size="small" scroll={{ x: 480 }}
                  columns={[
                    { title: "Khoản", dataIndex: "label" }, { title: "SL", dataIndex: "quantity", width: 70, align: "right" },
                    { title: "Đơn giá", dataIndex: "unitPrice", width: 120, align: "right", render: (value: number) => money(value) },
                    { title: "Thành tiền", dataIndex: "amount", width: 130, align: "right", render: (value: number) => money(value) },
                  ]}
                  summary={() => <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={3} align="right"><strong>Tổng phải thu</strong></Table.Summary.Cell><Table.Summary.Cell index={1} align="right"><strong>{money(visit.totalAmount)}</strong></Table.Summary.Cell></Table.Summary.Row>}
                />
                {billing.payment.paymentEnabled && (
                  <div style={{ display: "grid", gap: 4 }}>
                    {billing.payment.payments.length === 0 ? <Tag color="warning" style={{ width: "fit-content" }}>Chưa thu tiền</Tag> : billing.payment.payments.map((payment) => (
                      <Flex key={payment.id} gap={8} align="center" wrap>
                        <Tag color={payment.kind === "PARACLINICAL_PREPAY" ? "cyan" : "green"} style={{ marginInlineEnd: 0 }}>{payment.kind === "PARACLINICAL_PREPAY" ? "Thu trước CLS" : "Đã thu"}</Tag>
                        <strong>{money(payment.amount)}</strong><Text type="secondary">{payment.method ? METHOD_LABEL[payment.method] : "Ghi nợ"}{payment.receiptCode ? ` · ${payment.receiptCode}` : ""} · {formatClinicTime(payment.paidAt)}</Text>
                      </Flex>
                    ))}
                  </div>
                )}
              </>
            )}
          </Group>
        ))}
      </main>
      <CollectPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onDone={() => { setPayTarget(null); router.refresh(); }} />
      <VoidPaymentModal target={voidTarget} onClose={() => setVoidTarget(null)} onDone={() => { setVoidTarget(null); router.refresh(); }} />
      {can("visit.view") && hiddenGroups.length > 0 && <Text type="secondary" style={{ fontSize: 12 }}>Một số nhóm dữ liệu ẩn theo quyền của bạn.</Text>}
    </div>
  );
}
