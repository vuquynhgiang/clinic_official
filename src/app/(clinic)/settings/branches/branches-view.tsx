"use client";

import { useState } from "react";
import { Note } from "@/app/components/note";
import { App, Button, Form, Input, Modal, Switch, Tag, Tooltip, Typography, type TableColumnsType } from "antd";
import { EditOutlined, PlusOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";

const { Text } = Typography;
type Branch = { id: string; code: string; name: string; address: string | null; phone: string | null; active: boolean; warehouseCount: number };
type FormValues = { code?: string; name: string; address?: string; phone?: string; active?: boolean };

/** Chi nhánh do chủ phòng khám tự khai báo; kho thuộc từng chi nhánh cấu hình ở tab Kho. */
export function BranchesView({ initial }: { initial: Branch[] }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("org.manage", useSubscriptionReadOnly());
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function reload() {
    const response = await apiFetch<{ items: Branch[] }>("/api/settings/branches");
    if (response.ok) setItems(response.data.items);
  }
  function openForm(target: Branch | "new") {
    setError(""); setEditing(target); form.resetFields();
    form.setFieldsValue(target === "new" ? {} : { code: target.code, name: target.name, address: target.address ?? "", phone: target.phone ?? "", active: target.active });
  }
  async function submit() {
    const values = await form.validateFields();
    setSaving(true); setError("");
    const body = { name: values.name, address: values.address ?? "", phone: values.phone ?? "" };
    const response = editing === "new"
      ? await apiFetch("/api/settings/branches", { method: "POST", body: { ...body, ...(values.code ? { code: values.code } : {}) } })
      : await apiFetch(`/api/settings/branches/${(editing as Branch).id}`, { method: "PATCH", body: { ...body, active: values.active } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu chi nhánh.")); return; }
    setEditing(null); message.success("Đã lưu chi nhánh."); await reload();
  }

  const columns: TableColumnsType<Branch> = [
    { title: "Mã", dataIndex: "code", width: 120 },
    { title: "Chi nhánh", dataIndex: "name", width: 240, render: (value: string) => <strong>{value}</strong> },
    { title: "Địa chỉ", dataIndex: "address", render: (value: string | null) => value ?? <Text type="secondary">—</Text> },
    { title: "Điện thoại", dataIndex: "phone", width: 150, render: (value: string | null) => value ?? <Text type="secondary">—</Text> },
    { title: "Số kho", dataIndex: "warehouseCount", width: 90, align: "right" },
    { title: "Trạng thái", dataIndex: "active", width: 130, render: (value: boolean) => <Tag color={value ? "success" : "default"} style={{ marginInlineEnd: 0 }}>{value ? "Hoạt động" : "Ngừng"}</Tag> },
    { title: "", key: "actions", width: 70, align: "right", render: (_value, branch) => <Tooltip title={locked ? READ_ONLY_HINT : "Sửa"}><Button type="text" icon={<EditOutlined />} disabled={locked} aria-label={`Sửa ${branch.name}`} onClick={() => openForm(branch)} /></Tooltip> },
  ];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={() => openForm("new")} disabled={locked} title={locked ? READ_ONLY_HINT : undefined}><PlusOutlined /> Thêm mới</button>
      </div>
      <ClinicTable<Branch> className="list-table" rowKey="id" columns={columns} dataSource={items} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: "Chưa có chi nhánh nào." }} />
      <Modal
        open={editing !== null} onCancel={() => setEditing(null)} destroyOnHidden centered width={600}
        title={<ModalTitle icon={editing === "new" ? <PlusOutlined /> : <EditOutlined />}>{editing === "new" ? "Thêm chi nhánh" : "Sửa chi nhánh"}</ModalTitle>}
        okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submit()}
      >
        {error && <Note tone="danger" style={{ marginBottom: 12 }}>{error}</Note>}
        <Form form={form} {...STD_FORM_PROPS}>
          <Form.Item name="code" label="Mã" extra={editing === "new" ? "Để trống để tự cấp (CN-01, CN-02…); không đổi được sau khi tạo." : undefined}>
            <Input maxLength={20} disabled={editing !== "new"} />
          </Form.Item>
          <Form.Item name="name" label="Tên chi nhánh" rules={[{ required: true, message: "Nhập tên chi nhánh." }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="address" label="Địa chỉ"><Input maxLength={500} /></Form.Item>
          <Form.Item name="phone" label="Điện thoại"><Input maxLength={30} /></Form.Item>
          {editing !== "new" && <Form.Item name="active" label="Đang hoạt động" valuePropName="checked"><Switch /></Form.Item>}
        </Form>
      </Modal>
    </div>
  );
}
