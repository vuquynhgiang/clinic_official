"use client";

import Link from "next/link";
import { Note } from "@/app/components/note";
import { useState } from "react";
import { App, Button, Flex, Input, InputNumber, Switch, Tag, Tooltip, Typography, Select } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { useWriteLocked } from "@/app/components/permissions";
import { BrandSection } from "./brand-section";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { PRESET_LABELS, STAGE_LABELS, WORKFLOW_PRESETS, WORKFLOW_STAGES, type Stages, type StoredPreset, type WorkflowStage } from "@/shared/workflow";

const { Text } = Typography;

type Workflow = { preset: StoredPreset; express: boolean; stages: Stages; effectiveStages: Stages; presets: Record<string, { stages: Stages; express: boolean }>; rules: { required: string[]; forbidden: string[] } };
type NationalRx = { enabled: boolean; facilityInsuranceCode: string; facilityLinkCode: string; ready: boolean; doctors: Array<{ id: string; displayName: string; ready: boolean }>; dataGaps: { medicines: number; patientsWithoutBirthDate: number; minorsWithoutGuardian: number } };
type Settings = { nationalRx: NationalRx; businessName: string | null; businessType: "CLINIC" | "PHARMACY"; subscription: { status: string | null; validUntil: string | null } | null; paraclinicalAvailable: boolean; paraclinicalPayTiming: "AT_END" | "BEFORE_PERFORMING"; assistantMonthlyCredits: number | null; workflow: Workflow | null; openParaclinicalVisits?: number; updatedAt: string | null };

const TYPE_LABEL = { CLINIC: "Phòng khám", PHARMACY: "Nhà thuốc" } as const;
const STATUS_LABEL: Record<string, string> = { TRIAL: "Dùng thử", ACTIVE: "Đang hoạt động", GRACE_PERIOD: "Ân hạn", SUSPENDED: "Tạm ngưng (chỉ xem)", ARCHIVED: "Đã lưu trữ" };
const STAGE_HINT: Partial<Record<WorkflowStage, string>> = { DOCTOR: "Bắt buộc với phòng khám.", PARACLINICAL: "Cần gói cước có tính năng Cận lâm sàng." };

const row = { display: "grid", gridTemplateColumns: "180px minmax(0, 1fr)", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: "1px solid var(--line)" } as const;

export function SettingsWorkspace({ initial, brandColor = null }: { initial: Settings; brandColor?: string | null }) {
  const { message, modal } = App.useApp();
  const subscriptionReadOnly = useSubscriptionReadOnly();
  // Tên doanh nghiệp và quy trình khám là hai quyền riêng (org.manage, workflow.manage).
  const nameLocked = useWriteLocked("org.manage", subscriptionReadOnly);
  const workflowLocked = useWriteLocked("workflow.manage", subscriptionReadOnly);
  const readOnly = nameLocked && workflowLocked;
  const [settings, setSettings] = useState(initial);
  const [name, setName] = useState(initial.businessName ?? "");
  const [preset, setPreset] = useState<StoredPreset>(initial.workflow?.preset ?? "EXPRESS");
  const [stages, setStages] = useState<Stages | null>(initial.workflow?.stages ?? null);
  const [express, setExpress] = useState(initial.workflow?.express ?? true);
  const [payTiming, setPayTiming] = useState(initial.paraclinicalPayTiming);
  const [credits, setCredits] = useState<number | null>(initial.assistantMonthlyCredits);
  const [insuranceCode, setInsuranceCode] = useState(initial.nationalRx.facilityInsuranceCode);
  const [linkCode, setLinkCode] = useState(initial.nationalRx.facilityLinkCode);
  const [nationalEnabled, setNationalEnabled] = useState(initial.nationalRx.enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const workflow = settings.workflow;
  const nationalDirty = insuranceCode.trim() !== settings.nationalRx.facilityInsuranceCode || linkCode.trim() !== settings.nationalRx.facilityLinkCode || nationalEnabled !== settings.nationalRx.enabled;
  const dirty = nationalDirty || credits !== settings.assistantMonthlyCredits || name.trim() !== (settings.businessName ?? "") || payTiming !== settings.paraclinicalPayTiming || (workflow !== null && (preset !== workflow.preset || express !== workflow.express || WORKFLOW_STAGES.some((stage) => stages?.[stage] !== workflow.stages[stage])));

  function choosePreset(next: StoredPreset) {
    if (!workflow || next === "CUSTOM") return;
    const definition = workflow.presets[next];
    setPreset(next); setStages(definition.stages); setExpress(definition.express);
  }

  async function save() {
    // Tắt chặng Cận lâm sàng khi còn phiếu có chỉ định chưa có kết quả (D54): cảnh báo trước. Tắt rồi vẫn xem được kết quả cũ và hủy được chỉ định mở trên phiếu.
    const turningOffParaclinical = Boolean(settings.workflow?.effectiveStages.PARACLINICAL) && stages !== null && stages !== undefined && !stages.PARACLINICAL;
    const open = settings.openParaclinicalVisits ?? 0;
    if (turningOffParaclinical && open > 0) {
      const confirmed = await modal.confirm({
        title: "Tắt chặng Cận lâm sàng?",
        content: `Còn ${open} phiếu khám có chỉ định cận lâm sàng chưa có kết quả. Sau khi tắt, các chỉ định này không thực hiện hay ghi kết quả được nữa; chỉ xem được và hủy được trên từng phiếu để hoàn thành phiếu.`,
        okText: "Vẫn tắt", cancelText: "Không tắt", okButtonProps: { danger: true },
      });
      if (!confirmed) return;
    }
    setSaving(true); setError("");
    const body = { businessName: name.trim() || null, ...(credits !== settings.assistantMonthlyCredits ? { assistantMonthlyCredits: credits } : {}), ...(nationalDirty ? { nationalRx: { enabled: nationalEnabled, facilityInsuranceCode: insuranceCode.trim(), facilityLinkCode: linkCode.trim() } } : {}), ...(payTiming !== settings.paraclinicalPayTiming ? { paraclinicalPayTiming: payTiming } : {}), ...(workflow && stages ? { workflow: preset === "CUSTOM" ? { stages, express } : { preset } } : {}) };
    const response = await apiFetch<Settings>("/api/settings", { method: "PUT", body });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu cấu hình.")); return; }
    setSettings(response.data); setCredits(response.data.assistantMonthlyCredits); setName(response.data.businessName ?? ""); setPayTiming(response.data.paraclinicalPayTiming);
    setInsuranceCode(response.data.nationalRx.facilityInsuranceCode); setLinkCode(response.data.nationalRx.facilityLinkCode); setNationalEnabled(response.data.nationalRx.enabled);
    if (response.data.workflow) { setPreset(response.data.workflow.preset); setStages(response.data.workflow.stages); setExpress(response.data.workflow.express); }
    message.success("Đã lưu cấu hình.");
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Flex align="center" justify="flex-end" gap={16} wrap>
        <Button type="primary" icon={<SaveOutlined />} onClick={() => void save()} loading={saving} disabled={!dirty || readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Lưu</Button>
      </Flex>
      {error && <Note tone="danger">{error}</Note>}

      <section aria-labelledby="settings-business">
        <h2 id="settings-business" style={{ fontSize: 16, margin: "0 0 4px" }}>Thông tin doanh nghiệp</h2>
        <div style={row}>
          <label htmlFor="settings-name">Tên</label>
          <Input id="settings-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={200} placeholder="Tên phòng khám" disabled={nameLocked} style={{ maxWidth: 420 }} />
        </div>
        <div style={row}>
          <label htmlFor="settings-assistant-credits">Credit Trợ lý AI</label>
          <span>
            <InputNumber id="settings-assistant-credits" value={credits} onChange={(value) => setCredits(value === null ? null : Math.floor(Number(value)))} min={0} max={10000000} precision={0} placeholder="Không giới hạn" disabled={nameLocked} style={{ width: 160 }} />
            <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>Mỗi tài khoản mỗi tháng; để trống là không giới hạn.</Text>
          </span>
        </div>
        {settings.businessType === "CLINIC" && (
          <>
            <div style={row}>
              <label htmlFor="settings-insurance-code">Mã bảo hiểm cơ sở KCB</label>
              <span>
                <Input id="settings-insurance-code" value={insuranceCode} onChange={(event) => setInsuranceCode(event.target.value)} maxLength={5} disabled={nameLocked} style={{ width: 140 }} />
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>Đúng 5 ký tự; là 5 ký tự đầu của mã đơn thuốc quốc gia.</Text>
              </span>
            </div>
            <div style={row}>
              <label htmlFor="settings-link-code">Mã liên thông cơ sở</label>
              <span>
                <Input id="settings-link-code" value={linkCode} onChange={(event) => setLinkCode(event.target.value)} maxLength={50} disabled={nameLocked} style={{ maxWidth: 280 }} />
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>Do Hệ thống đơn thuốc quốc gia cấp.</Text>
              </span>
            </div>
            <div style={row}>
              <span>Đơn thuốc quốc gia</span>
              <span>
                <Switch checked={nationalEnabled} disabled={nameLocked || (!nationalEnabled && !(insuranceCode.trim() && linkCode.trim()))} onChange={setNationalEnabled} />
                <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                  {nationalEnabled ? "Đang bật. " : insuranceCode.trim() && linkCode.trim() ? "Đang tắt: hệ thống chạy như cũ. " : "Nhập đủ hai mã trước khi bật. "}
                  Bác sĩ đủ hồ sơ hành nghề: {settings.nationalRx.doctors.filter((doctor) => doctor.ready).length}/{settings.nationalRx.doctors.length}
                  {settings.nationalRx.doctors.some((doctor) => !doctor.ready) && <> (thiếu: {settings.nationalRx.doctors.filter((doctor) => !doctor.ready).map((doctor) => doctor.displayName).join(", ")})</>}
                  . Nhập số chứng chỉ và mã liên thông ở <Link href="/settings/staff">Nhân viên</Link>.
                  <br />Thiếu dữ liệu để kê đơn: {settings.nationalRx.dataGaps.medicines} thuốc (thiếu số đăng ký, hoạt chất hoặc đơn vị kê, xem ở <Link href="/settings/medicines">Danh mục thuốc</Link>), {settings.nationalRx.dataGaps.patientsWithoutBirthDate} bệnh nhân chưa có ngày sinh đầy đủ, {settings.nationalRx.dataGaps.minorsWithoutGuardian} trẻ dưới 72 tháng chưa có người giám hộ.
                </Text>
              </span>
            </div>
          </>
        )}
        <div style={row}>
          <span>Loại hình</span>
          <span><Tag>{TYPE_LABEL[settings.businessType]}</Tag><Text type="secondary" style={{ fontSize: 12 }}>Do quản trị hệ thống thiết lập, không đổi được.</Text></span>
        </div>
        <div style={{ ...row, borderBottom: "none" }}>
          <span>Thuê bao</span>
          <span>
            {settings.subscription?.status ? <Tag color={settings.subscription.status === "SUSPENDED" || settings.subscription.status === "ARCHIVED" ? "error" : settings.subscription.status === "GRACE_PERIOD" ? "warning" : "success"}>{STATUS_LABEL[settings.subscription.status] ?? settings.subscription.status}</Tag> : <Text type="secondary">Chưa kết nối quản trị hệ thống.</Text>}
            {settings.subscription?.validUntil && <Text type="secondary" style={{ fontSize: 12 }}>Tham khảo hạn đến {formatDateOnlyVi(settings.subscription.validUntil)}.</Text>}
          </span>
        </div>
      </section>

      <BrandSection initialColor={brandColor} />

      {workflow && stages && (
        <section aria-labelledby="settings-workflow">
          <h2 id="settings-workflow" style={{ fontSize: 16, margin: "0 0 4px" }}>Quy trình khám</h2>
          <div style={row}>
            <span>Mẫu quy trình</span>
            <div className="gcal-views" role="radiogroup" aria-label="Mẫu quy trình">
              {WORKFLOW_PRESETS.map((value) => (
                <button key={value} type="button" role="radio" aria-checked={preset === value} className={`gcal-pill${preset === value ? " gcal-pill-active" : ""}`} onClick={() => choosePreset(value)} disabled={workflowLocked}>{PRESET_LABELS[value]}</button>
              ))}
              {preset === "CUSTOM" && <span className="gcal-pill gcal-pill-active" aria-current="true">{PRESET_LABELS.CUSTOM}</span>}
            </div>
          </div>
          {WORKFLOW_STAGES.filter((stage) => stage !== "SALES").map((stage) => {
            const required = workflow.rules.required.includes(stage);
            const unavailable = stage === "PARACLINICAL" && !settings.paraclinicalAvailable && !stages[stage];
            return (
              <div key={stage} style={row}>
                <span>{STAGE_LABELS[stage]}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <Tooltip title={required ? STAGE_HINT[stage] : unavailable ? STAGE_HINT[stage] : undefined}>
                    <Switch checked={stages[stage]} disabled={required || unavailable || workflowLocked} aria-label={`Bật chặng ${STAGE_LABELS[stage]}`} onChange={(checked) => { setStages({ ...stages, [stage]: checked }); setPreset("CUSTOM"); }} />
                  </Tooltip>
                  {STAGE_HINT[stage] && <Text type="secondary" style={{ fontSize: 12 }}>{STAGE_HINT[stage]}</Text>}
                  {stage === "PARACLINICAL" && stages[stage] && !workflow.effectiveStages[stage] && <Tag color="warning">Gói hiện tại không còn tính năng này</Tag>}
                </span>
              </div>
            );
          })}
          <div style={{ ...row, borderBottom: "none" }}>
            <span>Express</span>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Switch checked={express} disabled={workflowLocked} aria-label="Một người làm mọi chặng trên một màn hình" onChange={(checked) => { setExpress(checked); setPreset("CUSTOM"); }} />
              <Text type="secondary" style={{ fontSize: 12 }}>Một người làm mọi chặng đang bật trên một màn hình.</Text>
            </span>
          </div>
          {stages.PARACLINICAL && stages.CASHIER && !express && (
            <div style={{ ...row, borderBottom: "none", borderTop: "1px solid var(--line)" }}>
              <span>Thu tiền cận lâm sàng</span>
              <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Select<"AT_END" | "BEFORE_PERFORMING"> value={payTiming} onChange={setPayTiming} disabled={workflowLocked} style={{ minWidth: 220 }} aria-label="Thời điểm thu tiền cận lâm sàng" options={[{ value: "AT_END", label: "Thu một lần ở cuối" }, { value: "BEFORE_PERFORMING", label: "Thu trước khi thực hiện" }]} />
                <Text type="secondary" style={{ fontSize: 12 }}>Đổi chỉ áp cho chỉ định tạo từ sau đó.</Text>
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
