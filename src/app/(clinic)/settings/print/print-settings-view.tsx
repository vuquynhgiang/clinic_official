"use client";

import { STD_FORM_PROPS } from "@/app/components/std-form";
import { useRef, useState } from "react";
import { Alert, App, Button, Form, Input, Space } from "antd";
import { DeleteOutlined, UploadOutlined } from "@ant-design/icons";
import { SaveOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch, fetchWithRefresh } from "@/app/api-client";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { ClinicLetterhead, signDateLine } from "@/app/visits/print-header";
import { formatDateOnlyVi, clinicToday } from "@/shared/clinic-date";
import { PrintTemplateEditor, type TemplateItem } from "./print-template-editor";
import type { PrintIdentityView } from "@/server/settings/application/print-identity";

type Values = Omit<PrintIdentityView, "updatedAt" | "hasLogo">;
const pickValues = (item: PrintIdentityView): Values => ({ displayName: item.displayName, tagline: item.tagline, workingHours: item.workingHours, address: item.address, contact: item.contact, signPlace: item.signPlace });
const KEYS: Array<keyof Values> = ["displayName", "tagline", "workingHours", "address", "contact", "signPlace"];

/** Nhận diện phòng khám trên mọi phiếu in (phiếu khám, kết quả CLS, chỉ định, toa, phiếu thu), kèm khung xem trước. */
export function PrintSettingsView({ initial, businessName, templates }: { initial: PrintIdentityView; businessName: string; templates: TemplateItem[] }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("print.manage", useSubscriptionReadOnly());
  const [saved, setSaved] = useState<Values>(pickValues(initial));
  const [values, setValues] = useState<Values>(pickValues(initial));
  const [logo, setLogo] = useState<{ has: boolean; version: number }>({ has: initial.hasLogo, version: 1 });
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = KEYS.some((key) => values[key].trim() !== saved[key]);
  const set = (key: keyof Values, value: string) => setValues((previous) => ({ ...previous, [key]: value }));

  async function save() {
    setSaving(true); setError("");
    const response = await apiFetch<{ item: PrintIdentityView }>("/api/settings/print", { method: "PUT", body: Object.fromEntries(KEYS.map((key) => [key, values[key].trim()])) });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu cấu hình mẫu in.")); return; }
    const next = pickValues(response.data.item);
    setSaved(next); setValues(next);
    message.success("Đã lưu mẫu in.");
  }

  async function uploadLogo(file: File) {
    setLogoBusy(true); setError("");
    const form = new FormData();
    form.append("logo", file);
    // apiFetch luôn gửi JSON nên tải tệp phải đi bằng fetchWithRefresh.
    const response = await fetchWithRefresh("/api/settings/print/logo", { method: "POST", body: form });
    setLogoBusy(false);
    if (logoInput.current) logoInput.current.value = "";
    if (!response.ok) { setError((await response.json().catch(() => null))?.error?.message ?? "Không thể lưu logo."); return; }
    setLogo((previous) => ({ has: true, version: previous.version + 1 })); message.success("Đã lưu logo.");
  }
  async function removeLogo() {
    setLogoBusy(true); setError("");
    const response = await apiFetch("/api/settings/print/logo", { method: "DELETE" });
    setLogoBusy(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể xóa logo.")); return; }
    setLogo((previous) => ({ has: false, version: previous.version + 1 })); message.success("Đã xóa logo.");
  }

  const preview = { logoUrl: logo.has ? `/api/settings/print/logo?v=${logo.version}` : null, name: values.displayName.trim() || businessName || "TH CLINIC", tagline: values.tagline.trim(), workingHours: values.workingHours.trim(), address: values.address.trim(), contact: values.contact.trim(), signPlace: values.signPlace.trim() };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>Thông tin này in ở đầu mọi phiếu: phiếu khám, kết quả cận lâm sàng, phiếu chỉ định, đơn thuốc và phiếu thu. Dòng nào để trống thì không in.</span>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || locked} title={locked ? READ_ONLY_HINT : undefined} onClick={() => void save()}>Lưu</Button>
      </div>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 24, alignItems: "start" }} className="print-settings-grid">
        <Form {...STD_FORM_PROPS}>
          <Form.Item label="Logo" extra="Ảnh JPG, PNG hoặc WebP, tối đa 2 MB; in ở đầu mọi phiếu. Lưu ngay khi chọn ảnh.">
            <input ref={logoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadLogo(file); }} />
            <Space>
              <Button icon={<UploadOutlined />} loading={logoBusy} disabled={locked} onClick={() => logoInput.current?.click()}>{logo.has ? "Đổi logo" : "Tải logo lên"}</Button>
              {logo.has && <Button danger icon={<DeleteOutlined />} disabled={locked || logoBusy} onClick={() => void removeLogo()}>Xóa logo</Button>}
            </Space>
          </Form.Item>
          <Form.Item label="Tên in" extra={businessName ? `Để trống thì dùng tên doanh nghiệp: ${businessName}.` : "Để trống thì dùng tên doanh nghiệp."}>
            <Input value={values.displayName} onChange={(event) => set("displayName", event.target.value)} maxLength={200} disabled={locked} placeholder="Ví dụ: Phòng khám Đa khoa An Phúc" />
          </Form.Item>
          <Form.Item label="Khẩu hiệu hoặc chuyên khoa">
            <Input.TextArea value={values.tagline} onChange={(event) => set("tagline", event.target.value)} maxLength={300} autoSize={{ minRows: 1, maxRows: 3 }} disabled={locked} placeholder="Ví dụ: Bụng, tuyến giáp, vú, khớp..." />
          </Form.Item>
          <Form.Item label="Giờ làm việc">
            <Input value={values.workingHours} onChange={(event) => set("workingHours", event.target.value)} maxLength={300} disabled={locked} placeholder="Ví dụ: (Ngoài giờ: 17-20h từ T2-T6 & cả ngày T7 - CN)" />
          </Form.Item>
          <Form.Item label="Địa chỉ">
            <Input value={values.address} onChange={(event) => set("address", event.target.value)} maxLength={300} disabled={locked} />
          </Form.Item>
          <Form.Item label="Liên hệ (số điện thoại, email)">
            <Input value={values.contact} onChange={(event) => set("contact", event.target.value)} maxLength={300} disabled={locked} placeholder="Ví dụ: Bs. A (0900000000) - Bs. B (0911111111)" />
          </Form.Item>
          <Form.Item label="Nơi ký" extra="In trước chữ ký, ví dụ “Bình Sơn, ngày 11/11/2026”. Để trống thì chỉ in “Ngày …”." style={{ marginBottom: 0 }}>
            <Input value={values.signPlace} onChange={(event) => set("signPlace", event.target.value)} maxLength={100} disabled={locked} />
          </Form.Item>
        </Form>
        <div>
          <div style={{ marginBottom: 8, color: "var(--muted)", fontSize: 12 }}>Xem trước</div>
          <div className="print-sheet print-sheet-ultrasound" style={{ border: "1px solid var(--line)", borderRadius: 8, boxShadow: "var(--shadow-sm)" }}>
            <ClinicLetterhead identity={preview} />
            <div className="print-date" style={{ marginTop: 16 }}>{signDateLine(preview, formatDateOnlyVi(clinicToday()))}</div>
          </div>
        </div>
      </div>
      <PrintTemplateEditor initial={templates} locked={locked} />
    </div>
  );
}
