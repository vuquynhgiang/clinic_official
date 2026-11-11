"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, App, Button, Form, Input, Switch, Tag } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import type { DoctorReadiness, NationalRxSettingsView as Settings } from "@/server/integrations/national-rx/settings";

type Values = { facilityInsuranceCode: string; facilityLinkCode: string };

/** Cấu hình cơ sở cho Hệ thống đơn thuốc quốc gia: mã bảo hiểm 5 ký tự (đầu mã đơn 14 ký tự), mã liên thông cơ sở và công tắc bật; kèm danh sách bác sĩ đã đủ hồ sơ hành nghề chưa. */
export function NationalRxSettingsView({ initial, initialDoctors }: { initial: Settings; initialDoctors: DoctorReadiness[] }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("integration.manage", useSubscriptionReadOnly());
  const [saved, setSaved] = useState<Settings>(initial);
  const [values, setValues] = useState<Values>({ facilityInsuranceCode: initial.facilityInsuranceCode, facilityLinkCode: initial.facilityLinkCode });
  const [enabled, setEnabled] = useState(initial.enabled);
  const [doctors, setDoctors] = useState(initialDoctors);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = enabled !== saved.enabled || values.facilityInsuranceCode.trim() !== saved.facilityInsuranceCode || values.facilityLinkCode.trim() !== saved.facilityLinkCode;
  const ready = Boolean(values.facilityInsuranceCode.trim() && values.facilityLinkCode.trim());
  const doctorsReady = doctors.filter((doctor) => doctor.ready).length;

  async function save() {
    setSaving(true); setError("");
    const response = await apiFetch<{ item: Settings; doctors: DoctorReadiness[] }>("/api/settings/national-rx", { method: "PUT", body: { enabled, facilityInsuranceCode: values.facilityInsuranceCode.trim(), facilityLinkCode: values.facilityLinkCode.trim() } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu cấu hình.")); return; }
    const { item } = response.data;
    setSaved(item); setEnabled(item.enabled); setValues({ facilityInsuranceCode: item.facilityInsuranceCode, facilityLinkCode: item.facilityLinkCode }); setDoctors(response.data.doctors);
    message.success("Đã lưu cấu hình.");
  }

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 820 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>Thông tin để cấp mã đơn thuốc và liên thông Hệ thống đơn thuốc quốc gia. Tắt thì hệ thống chạy như cũ, không thêm ràng buộc nào khi kê đơn.</span>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || locked} title={locked ? READ_ONLY_HINT : undefined} onClick={() => void save()}>Lưu</Button>
      </div>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}

      <Form layout="vertical" requiredMark={false}>
        <Form.Item label="Mã bảo hiểm cơ sở khám chữa bệnh" extra="Đúng 5 ký tự chữ hoặc số; là 5 ký tự đầu của mã đơn thuốc (dạng xxxxxyyyyyyy-z). Chưa có mã thì đăng ký trên donthuocquocgia.vn.">
          <Input value={values.facilityInsuranceCode} maxLength={5} disabled={locked} style={{ maxWidth: 160 }} onChange={(event) => setValues((previous) => ({ ...previous, facilityInsuranceCode: event.target.value }))} />
        </Form.Item>
        <Form.Item label="Mã liên thông cơ sở" extra="Do Hệ thống đơn thuốc quốc gia cấp để đăng nhập cơ sở. Mật khẩu kết nối sẽ nhập ở bước kết nối.">
          <Input value={values.facilityLinkCode} maxLength={50} disabled={locked} style={{ maxWidth: 320 }} onChange={(event) => setValues((previous) => ({ ...previous, facilityLinkCode: event.target.value }))} />
        </Form.Item>
        <Form.Item label="Bật tính năng đơn thuốc quốc gia" extra={ready ? undefined : "Nhập đủ hai mã trên trước khi bật."} style={{ marginBottom: 0 }}>
          <Switch checked={enabled} disabled={locked || (!ready && !enabled)} onChange={setEnabled} />
        </Form.Item>
      </Form>

      <section>
        <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>Bác sĩ kê đơn</h2>
        <div style={{ color: "var(--muted)", fontSize: 13, marginBottom: 8 }}>
          {doctors.length === 0 ? "Chưa có tài khoản bác sĩ." : <>Đủ hồ sơ hành nghề (số chứng chỉ và mã liên thông): <strong style={{ color: "var(--ink)" }}>{doctorsReady}/{doctors.length}</strong>. Nhập ở <Link href="/settings/staff">Nhân viên</Link> → biểu tượng Hồ sơ hành nghề.</>}
        </div>
        <ClinicTable<DoctorReadiness>
          rowKey="id" dataSource={doctors} pagination={false} locale={{ emptyText: "Chưa có tài khoản bác sĩ." }}
          columns={[
            { title: "Bác sĩ", dataIndex: "displayName" },
            { title: "Số chứng chỉ hành nghề", dataIndex: "practiceLicenseNo", render: (value: string) => value || <span style={{ color: "var(--muted)" }}>Chưa có</span> },
            { title: "Mã liên thông", dataIndex: "nationalRxCode", render: (value: string) => value || <span style={{ color: "var(--muted)" }}>Chưa có</span> },
            { title: "Trạng thái", dataIndex: "ready", width: 130, render: (value: boolean) => value ? <Tag color="green" style={{ marginInlineEnd: 0 }}>Đủ hồ sơ</Tag> : <Tag color="warning" style={{ marginInlineEnd: 0 }}>Thiếu</Tag> },
          ]}
        />
      </section>
    </div>
  );
}
