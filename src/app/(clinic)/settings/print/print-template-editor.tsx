"use client";

import { useMemo, useState } from "react";
import { Alert, App, Button, Input, Popconfirm, Segmented, Select, Space, Tag } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined, PlusOutlined, SaveOutlined, UndoOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { PrintPatientBlock, PrintSheet, PrintSignatures } from "@/app/visits/print-blocks";
import {
  FONT_SIZE_LABEL, FONT_SIZES, PAPER_SIZES, PATIENT_FIELDS, PRINT_DOC_LABEL, PRINT_DOC_TYPES, PRINT_DOCS, SIGNERS,
  type PatientFieldKey, type PrintDocType, type PrintSigner, type PrintTemplate, type SignerKey,
} from "@/shared/print-templates";

export type TemplateItem = { docType: PrintDocType; custom: boolean; template: PrintTemplate };

const SAMPLE_VALUES: Record<PatientFieldKey, string> = {
  fullName: "Nguyễn Văn A", gender: "Nam", birthYear: "1990", birthDate: "15/03/1990", patientCode: "BN260001-001", phone: "0900000000",
  address: "1 Lê Lợi, Phường 1, Thành phố Huế", visitCode: "PK171126-001", visitDate: "17/11/2026", diagnosis: "Đau khớp gối phải",
};
const SAMPLE_NAMES: Record<SignerKey, string> = { TREATING_DOCTOR: "BS. Trần B", SPECIALIST: "BS. Lê C", CASHIER: "Thu ngân D", PATIENT: "Nguyễn Văn A", PRINTER: "Người in E" };

const move = <T,>(list: T[], index: number, delta: number): T[] => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

/** Cấu hình mẫu in theo loại phiếu: khổ giấy, cỡ chữ, trường thông tin (bật tắt, đổi thứ tự) và người ký, kèm xem trước bằng dữ liệu mẫu. */
export function PrintTemplateEditor({ initial, locked }: { initial: TemplateItem[]; locked: boolean }) {
  const { message } = App.useApp();
  const [items, setItems] = useState(initial);
  const [docType, setDocType] = useState<PrintDocType>("VISIT");
  const current = items.find((item) => item.docType === docType)!;
  const [draft, setDraft] = useState<PrintTemplate>(current.template);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const definition = PRINT_DOCS[docType];
  const dirty = JSON.stringify(draft) !== JSON.stringify(current.template);

  function selectDocType(next: PrintDocType) {
    setDocType(next); setDraft(items.find((item) => item.docType === next)!.template); setError("");
  }
  function commit(item: TemplateItem) {
    setItems((previous) => previous.map((entry) => entry.docType === item.docType ? item : entry));
    setDraft(item.template);
  }

  async function save() {
    setSaving(true); setError("");
    const response = await apiFetch<{ item: TemplateItem }>("/api/settings/print/templates", { method: "PUT", body: { docType, config: draft } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu mẫu in.")); return; }
    commit(response.data.item); message.success(`Đã lưu mẫu ${PRINT_DOC_LABEL[docType].toLowerCase()}.`);
  }
  async function reset() {
    setSaving(true); setError("");
    const response = await apiFetch<{ item: TemplateItem }>(`/api/settings/print/templates?docType=${docType}`, { method: "DELETE" });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể khôi phục mẫu mặc định.")); return; }
    commit(response.data.item); message.success("Đã khôi phục mẫu mặc định.");
  }

  const unusedFields = useMemo(() => definition.fields.filter((key) => !draft.patientFields.includes(key)), [definition, draft.patientFields]);
  const unusedSigners = (Object.keys(SIGNERS) as SignerKey[]).filter((key) => definition.signers.includes(key) && !draft.signers.some((signer) => signer.key === key));
  const setSigners = (signers: PrintSigner[]) => setDraft((previous) => ({ ...previous, signers }));

  return (
    <section aria-labelledby="print-templates" style={{ display: "grid", gap: 14 }}>
      <div>
        <h2 id="print-templates" style={{ fontSize: 16, margin: "0 0 4px" }}>Mẫu theo loại phiếu</h2>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>Chọn trường thông tin và người ký cho từng loại phiếu. Nội dung chính của phiếu (bảng thuốc, kết quả, tiền...) giữ nguyên.</span>
      </div>
      <Segmented<PrintDocType> value={docType} onChange={selectDocType} options={PRINT_DOC_TYPES.map((type) => ({ value: type, label: PRINT_DOC_LABEL[type] }))} style={{ width: "fit-content", maxWidth: "100%", overflowX: "auto" }} />
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}

      <div className="print-settings-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 24, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
            <label style={{ display: "grid", gap: 4 }}><span>Khổ giấy</span>
              <Segmented value={draft.paper} disabled={locked} onChange={(paper) => setDraft((previous) => ({ ...previous, paper }))} options={[...PAPER_SIZES]} /></label>
            <label style={{ display: "grid", gap: 4 }}><span>Cỡ chữ</span>
              <Segmented value={draft.fontSize} disabled={locked} onChange={(fontSize) => setDraft((previous) => ({ ...previous, fontSize }))} options={FONT_SIZES.map((size) => ({ value: size, label: FONT_SIZE_LABEL[size] }))} /></label>
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Thông tin bệnh nhân và phiếu</div>
            {draft.patientFields.length === 0 && <div style={{ color: "var(--muted)", fontSize: 13 }}>Chưa chọn trường nào: phiếu không in khối thông tin này.</div>}
            <div style={{ display: "grid", gap: 4 }}>
              {draft.patientFields.map((key, index) => (
                <div key={key} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ flex: 1 }}>{PATIENT_FIELDS[key].label}</span>
                  <Button size="small" type="text" icon={<ArrowUpOutlined />} aria-label={`Đưa ${PATIENT_FIELDS[key].label} lên`} disabled={locked || index === 0} onClick={() => setDraft((previous) => ({ ...previous, patientFields: move(previous.patientFields, index, -1) }))} />
                  <Button size="small" type="text" icon={<ArrowDownOutlined />} aria-label={`Đưa ${PATIENT_FIELDS[key].label} xuống`} disabled={locked || index === draft.patientFields.length - 1} onClick={() => setDraft((previous) => ({ ...previous, patientFields: move(previous.patientFields, index, 1) }))} />
                  <Button size="small" type="text" danger icon={<CloseOutlined />} aria-label={`Bỏ ${PATIENT_FIELDS[key].label}`} disabled={locked} onClick={() => setDraft((previous) => ({ ...previous, patientFields: previous.patientFields.filter((field) => field !== key) }))} />
                </div>
              ))}
            </div>
            {unusedFields.length > 0 && !locked && (
              <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ color: "var(--muted)", fontSize: 12 }}>Thêm:</span>
                {unusedFields.map((key) => <Tag key={key} style={{ cursor: "pointer", marginInlineEnd: 0 }} onClick={() => setDraft((previous) => ({ ...previous, patientFields: [...previous.patientFields, key] }))}><PlusOutlined /> {PATIENT_FIELDS[key].label}</Tag>)}
              </div>
            )}
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Người ký cuối phiếu</div>
            {draft.signers.length === 0 && <div style={{ color: "var(--muted)", fontSize: 13 }}>Chưa có người ký: phiếu không in khối chữ ký.</div>}
            <div style={{ display: "grid", gap: 8 }}>
              {draft.signers.map((signer, index) => (
                <div key={signer.key} style={{ display: "grid", gridTemplateColumns: "150px minmax(0, 1fr) auto", gap: 6, alignItems: "center" }}>
                  <div><div>{SIGNERS[signer.key].label}</div><div style={{ color: "var(--muted)", fontSize: 11 }}>{SIGNERS[signer.key].hint}</div></div>
                  <Input value={signer.label} maxLength={60} disabled={locked} aria-label={`Chức danh in cho ${SIGNERS[signer.key].label}`} onChange={(event) => setSigners(draft.signers.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} />
                  <Space size={0}>
                    <Button size="small" type="text" icon={<ArrowUpOutlined />} aria-label="Đưa người ký lên" disabled={locked || index === 0} onClick={() => setSigners(move(draft.signers, index, -1))} />
                    <Button size="small" type="text" icon={<ArrowDownOutlined />} aria-label="Đưa người ký xuống" disabled={locked || index === draft.signers.length - 1} onClick={() => setSigners(move(draft.signers, index, 1))} />
                    <Button size="small" type="text" danger icon={<CloseOutlined />} aria-label="Bỏ người ký" disabled={locked} onClick={() => setSigners(draft.signers.filter((_item, position) => position !== index))} />
                  </Space>
                </div>
              ))}
            </div>
            {unusedSigners.length > 0 && draft.signers.length < 4 && !locked && (
              <Select<SignerKey> style={{ marginTop: 8, minWidth: 220 }} placeholder="Thêm người ký" value={null} onChange={(key) => setSigners([...draft.signers, { key, label: SIGNERS[key].label }])} options={unusedSigners.map((key) => ({ value: key, label: SIGNERS[key].label }))} />
            )}
          </div>

          <Space>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || locked} onClick={() => void save()}>Lưu mẫu này</Button>
            {current.custom && (
              <Popconfirm title="Khôi phục mẫu mặc định?" description="Mẫu riêng của loại phiếu này sẽ bị xóa." okText="Khôi phục" cancelText="Đóng" onConfirm={() => void reset()} disabled={locked}>
                <Button icon={<UndoOutlined />} disabled={locked || saving}>Khôi phục mặc định</Button>
              </Popconfirm>
            )}
          </Space>
        </div>

        <div>
          <div style={{ marginBottom: 8, color: "var(--muted)", fontSize: 12 }}>Xem trước (dữ liệu mẫu)</div>
          <PrintSheet template={draft} className="print-preview-sheet" pageStyle={false}>
            <PrintPatientBlock fields={draft.patientFields} values={SAMPLE_VALUES} />
            <PrintSignatures signers={draft.signers} names={SAMPLE_NAMES} dateLine="Ngày 17/11/2026" />
          </PrintSheet>
        </div>
      </div>
    </section>
  );
}
