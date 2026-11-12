"use client";

import { useState } from "react";
import { Alert, DatePicker, Form, Input, Modal, Select } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { PatientSuggestions } from "@/app/(clinic)/patients/patient-suggestions";
import { clinicToday } from "@/shared/clinic-date";
import { Note } from "@/app/components/note";

export type QuickPatient = { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
type Candidate = { id: string; patientCode: string; fullName: string; gender: string; phoneRaw: string | null };
type Values = { fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw?: string | null; birthDate?: Dayjs | null };

/**
 * Tạo nhanh hồ sơ bệnh nhân ngay tại chỗ lấy số thứ tự và đặt lịch hẹn khi người đến chưa có trong danh sách: chỉ họ tên, giới tính, SĐT, ngày sinh.
 * Hồ sơ đầy đủ (địa chỉ, giấy tờ, người giám hộ...) bổ sung sau ở màn Bệnh nhân. Dưới ô họ tên có gợi ý hồ sơ đã có; chọn một dòng thì dùng luôn hồ sơ đó.
 * Server vẫn kiểm tra trùng khi lưu: nếu nghi trùng thì liệt kê để chọn hồ sơ cũ hoặc xác nhận vẫn tạo mới.
 */
export function QuickPatientModal({ open, initialName, onClose, onDone }: { open: boolean; initialName: string; onClose: () => void; onDone: (patient: QuickPatient) => void }) {
  const [form] = Form.useForm<Values>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const name = (Form.useWatch("fullName", form) as string | undefined) ?? "";
  const phone = (Form.useWatch("phoneRaw", form) as string | null | undefined) ?? "";
  const birth = Form.useWatch("birthDate", form) as Dayjs | null | undefined;

  function reset() { setError(""); setCandidates([]); setConfirmDuplicate(false); setDismissed(false); setIdempotencyKey(crypto.randomUUID()); }

  async function pickExisting(id: string) {
    const response = await apiFetch<{ item: QuickPatient }>(`/api/clinical/patients/${encodeURIComponent(id)}`);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể mở hồ sơ bệnh nhân.")); return; }
    onDone({ id: response.data.item.id, patientCode: response.data.item.patientCode, fullName: response.data.item.fullName, phoneRaw: response.data.item.phoneRaw });
  }

  async function submit(values: Values) {
    setSaving(true); setError("");
    try {
      const response = await apiFetch<{ item: QuickPatient }>("/api/clinical/patients", {
        method: "POST", idempotencyKey,
        body: { fullName: values.fullName.trim(), gender: values.gender, birthDate: values.birthDate ? values.birthDate.format("YYYY-MM-DD") : null, birthYear: null, phoneRaw: values.phoneRaw?.trim() || null, address: null, notes: null, ...(confirmDuplicate ? { confirmDuplicate: true } : {}) },
      });
      if (!response.ok) {
        const err = response.networkError ? undefined : response.data.error;
        const found = (err?.candidates ?? []) as Candidate[];
        if (err?.code === "DUPLICATE_CANDIDATES" && found.length > 0) { setCandidates(found); setConfirmDuplicate(true); setIdempotencyKey(crypto.randomUUID()); setError("Có hồ sơ trùng hoặc gần trùng. Chọn hồ sơ đã có, hoặc bấm Tạo hồ sơ lần nữa nếu đây là người khác."); return; }
        setError(apiErrorMessage(response, "Không thể tạo hồ sơ bệnh nhân."));
        return;
      }
      const item = response.data.item;
      onDone({ id: item.id, patientCode: item.patientCode, fullName: item.fullName, phoneRaw: item.phoneRaw });
    } finally { setSaving(false); }
  }

  return (
    <Modal
      open={open} onCancel={onClose} destroyOnHidden centered width={600}
      title={<ModalTitle icon={<PlusOutlined />}>Tạo nhanh hồ sơ bệnh nhân</ModalTitle>}
      okText={confirmDuplicate ? "Vẫn tạo hồ sơ mới" : "Tạo hồ sơ"} cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => form.submit()}
      afterOpenChange={(visible) => { if (visible) { reset(); form.setFieldsValue({ fullName: initialName, gender: "Chưa xác định" }); } }}
    >
      {error && (candidates.length > 0 ? <Note style={{ marginBottom: 12 }}>{error}</Note> : <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />)}
      {candidates.length > 0 && (
        <div style={{ display: "grid", gap: 2, marginBottom: 12 }}>
          {candidates.map((candidate) => (
            <a key={candidate.id} role="button" onClick={() => void pickExisting(candidate.id)} style={{ color: "var(--ink)" }}>
              <strong>{candidate.fullName}</strong> - {candidate.patientCode} - {candidate.gender}{candidate.phoneRaw ? ` - ${candidate.phoneRaw}` : ""}
            </a>
          ))}
        </div>
      )}
      <Form form={form} {...STD_FORM_PROPS} onFinish={submit} initialValues={{ gender: "Chưa xác định" }} disabled={saving}>
        <Form.Item name="fullName" label="Họ tên" rules={[{ required: true, whitespace: true, message: "Nhập họ tên." }, { max: 200, message: "Họ tên tối đa 200 ký tự." }]}>
          <Input autoFocus maxLength={200} />
        </Form.Item>
        {!dismissed && (
          <Form.Item label=" " colon={false} className="std-suggest-row">
            <PatientSuggestions query={{ name, birthDate: birth ? birth.format("YYYY-MM-DD") : "", phone, nationalId: "", healthId: "", insuranceNumber: "" }} onPick={(id) => void pickExisting(id)} onDismiss={() => setDismissed(true)} />
          </Form.Item>
        )}
        <Form.Item name="gender" label="Giới tính">
          <Select options={[{ value: "Nam" }, { value: "Nữ" }, { value: "Khác" }, { value: "Chưa xác định" }]} />
        </Form.Item>
        <Form.Item name="phoneRaw" label="Số điện thoại"><Input maxLength={50} placeholder="Ví dụ: 0912 345 678" /></Form.Item>
        <Form.Item name="birthDate" label="Ngày sinh" extra="Nên nhập để tránh trùng hồ sơ; cần có ngày sinh đầy đủ khi kê đơn thuốc quốc gia.">
          <DatePicker style={{ width: "100%" }} format="DD/MM/YYYY" placeholder="Chọn ngày sinh" disabledDate={(day) => day.isAfter(dayjs(clinicToday()))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
