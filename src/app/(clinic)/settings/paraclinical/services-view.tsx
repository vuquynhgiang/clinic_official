"use client";

import { useState } from "react";
import { Alert, App, Button, Form, Input, InputNumber, Modal, Switch, Tag, Tooltip, type TableColumnsType } from "antd";
import { EditOutlined, PlusOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";

type Service = { id: string; code: string; name: string; price: number; description: string | null; active: boolean };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const required = (text: string) => <span>{text} <span style={{ color: "var(--danger)" }}>*</span></span>;

export function ParaclinicalServicesView({ active, initial }: { active: boolean; initial: Service[] }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("paraclinical.catalog", useSubscriptionReadOnly());
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [form] = Form.useForm<{ code: string; name: string; price: number; description: string; active: boolean }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function reload() {
    const response = await apiFetch<{ items: Service[] }>("/api/clinical/paraclinical/services?all=1");
    if (response.ok) setItems(response.data.items);
  }

  function openForm(target: Service | "new") {
    setError(""); setEditing(target);
    form.resetFields();
    form.setFieldsValue(target === "new" ? { price: 0, active: true } : { ...target, description: target.description ?? "" });
  }

  async function submit() {
    const values = await form.validateFields();
    setSaving(true); setError("");
    const response = editing === "new"
      ? await apiFetch("/api/clinical/paraclinical/services", { method: "POST", body: { code: values.code, name: values.name, price: values.price, description: values.description ?? "" } })
      : await apiFetch(`/api/clinical/paraclinical/services/${(editing as Service).id}`, { method: "PATCH", body: { name: values.name, price: values.price, description: values.description ?? "", active: values.active } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu dịch vụ.")); return; }
    setEditing(null); message.success("Đã lưu dịch vụ."); await reload();
  }

  const columns: TableColumnsType<Service> = [
    { title: "Mã", dataIndex: "code", width: 160 },
    { title: "Tên dịch vụ", dataIndex: "name" },
    { title: "Mô tả", dataIndex: "description", width: 560, render: (value: string | null) => value ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--muted)" }}>{value}</div> : <span style={{ color: "var(--muted)" }}>—</span> },
    { title: "Giá", dataIndex: "price", width: 150, align: "right", render: (value: number) => money(value) },
    { title: "Trạng thái", dataIndex: "active", width: 130, render: (value: boolean) => value ? <Tag color="green" style={{ marginInlineEnd: 0 }}>Đang dùng</Tag> : <Tag style={{ marginInlineEnd: 0 }}>Ngừng dùng</Tag> },
    { title: "", key: "actions", width: 70, align: "right", render: (_value, service) => <Tooltip title={locked ? READ_ONLY_HINT : "Sửa"}><Button type="text" icon={<EditOutlined />} disabled={locked} aria-label={`Sửa ${service.name}`} onClick={() => openForm(service)} /></Tooltip> },
  ];

  if (!active) return <Alert type="info" showIcon title="Chặng Cận lâm sàng chưa chạy. Bật chặng này trong Thông tin doanh nghiệp (quy trình khám, cần gói có tính năng cận lâm sàng) để quản lý danh mục dịch vụ." />;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button type="primary" icon={<PlusOutlined />} disabled={locked} title={locked ? READ_ONLY_HINT : undefined} onClick={() => openForm("new")}>Thêm dịch vụ</Button>
      </div>
      <ClinicTable<Service> className="list-table" rowKey="id" columns={columns} dataSource={items} pagination={false} locale={{ emptyText: "Chưa có dịch vụ nào." }} />
      <Modal
        open={editing !== null} onCancel={() => setEditing(null)} destroyOnHidden width={620}
        title={<ModalTitle icon={editing === "new" ? <PlusOutlined /> : <EditOutlined />}>{editing === "new" ? "Thêm dịch vụ" : "Sửa dịch vụ"}</ModalTitle>}
        okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submit()}
      >
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item name="code" label={required("Mã")} rules={[{ required: true, message: "Nhập mã dịch vụ." }]} extra={editing === "new" ? "Gồm chữ không dấu, số, dấu chấm, gạch ngang; không đổi được sau khi tạo." : undefined}>
            <Input maxLength={30} disabled={editing !== "new"} />
          </Form.Item>
          <Form.Item name="name" label={required("Tên dịch vụ")} rules={[{ required: true, message: "Nhập tên dịch vụ." }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="price" label={required("Giá (đ)")} rules={[{ required: true, type: "number", min: 0, message: "Nhập giá." }]}><InputNumber style={{ width: "100%" }} min={0} step={1000} precision={0} /></Form.Item>
          <Form.Item name="description" label="Mô tả mẫu" extra="Hiện sẵn ở ô Mô tả tổn thương khi kỹ thuật viên ghi kết quả; họ chỉnh lại được cho từng bệnh nhân." style={editing !== "new" ? undefined : { marginBottom: 0 }}>
            <Input.TextArea maxLength={5000} autoSize={{ minRows: 6, maxRows: 16 }} placeholder={"GAN: Cấu trúc đồng dạng, bờ đều, kích thước không lớn...\nTÚI MẬT - OMC: Túi mật và OMC không giãn..."} />
          </Form.Item>
          {editing !== "new" && <Form.Item name="active" label="Đang dùng" valuePropName="checked" style={{ marginBottom: 0 }}><Switch /></Form.Item>}
        </Form>
      </Modal>
    </div>
  );
}
