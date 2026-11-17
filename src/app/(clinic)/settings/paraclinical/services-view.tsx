"use client";

import { useState } from "react";
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Switch, Tag, Tooltip, type TableColumnsType } from "antd";
import { EditOutlined, PlusOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { RESULT_LAYOUT_LABEL, RESULT_LAYOUTS, MAX_IMAGES_LIMIT, IMAGE_FITS, IMAGE_FIT_LABEL, MAX_IMAGES_PER_ROW, type ImageFit, resolveServicePrint, type ResultLayout, type ServicePrintConfig } from "@/shared/paraclinical-print";
import { SignersEditor } from "../print/signers-editor";
import { Note } from "@/app/components/note";

type Service = { id: string; code: string; name: string; price: number; description: string | null; defaultConclusion: string | null; printConfig: unknown; active: boolean };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

export function ParaclinicalServicesView({ active, initial }: { active: boolean; initial: Service[] }) {
  const nav = useSectionNav(["info", "print"]);
  const { message } = App.useApp();
  const locked = useWriteLocked("paraclinical.catalog", useSubscriptionReadOnly());
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [form] = Form.useForm<{ code: string; name: string; price: number; description: string; defaultConclusion: string; active: boolean }>();
  // Cấu hình in kết quả riêng của dịch vụ đang sửa (ngoài form vì có danh sách người ký).
  const [print, setPrint] = useState<ServicePrintConfig>(resolveServicePrint(null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function reload() {
    const response = await apiFetch<{ items: Service[] }>("/api/clinical/paraclinical/services?all=1");
    if (response.ok) setItems(response.data.items);
  }

  function openForm(target: Service | "new") {
    nav.setActive("info");
    setError(""); setEditing(target);
    form.resetFields();
    form.setFieldsValue(target === "new" ? { price: 0, active: true } : { ...target, description: target.description ?? "", defaultConclusion: target.defaultConclusion ?? "" });
    setPrint(resolveServicePrint(target === "new" ? null : target.printConfig));
  }

  async function submit() {
    const values = await form.validateFields();
    // Cấu hình mặc định thì không lưu gì (null) để dịch vụ theo mẫu chung.
    const isDefault = print.layout === "TWO_COLUMN" && !print.title.trim() && print.maxImages === null && print.signers === null && print.imagesPerRow === null && print.imageFit === "CONTAIN";
    const printConfig = isDefault ? null : { ...print, title: print.title.trim() };
    setSaving(true); setError("");
    const response = editing === "new"
      ? await apiFetch("/api/clinical/paraclinical/services", { method: "POST", body: { code: values.code, name: values.name, price: values.price, description: values.description ?? "", defaultConclusion: values.defaultConclusion ?? "", printConfig } })
      : await apiFetch(`/api/clinical/paraclinical/services/${(editing as Service).id}`, { method: "PATCH", body: { name: values.name, price: values.price, description: values.description ?? "", defaultConclusion: values.defaultConclusion ?? "", printConfig, active: values.active } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu dịch vụ.")); return; }
    setEditing(null); message.success("Đã lưu dịch vụ."); await reload();
  }

  const columns: TableColumnsType<Service> = [
    { title: "Mã", dataIndex: "code", width: 160 },
    { title: "Tên dịch vụ", dataIndex: "name", width: 220 },
    { title: "Mô tả", dataIndex: "description", width: 320, render: (value: string | null) => value ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--muted)" }}>{value}</div> : <span style={{ color: "var(--muted)" }}>—</span> },
    { title: "Giá", dataIndex: "price", width: 150, align: "right", render: (value: number) => money(value) },
    { title: "Trạng thái", dataIndex: "active", width: 130, render: (value: boolean) => value ? <Tag color="green" style={{ marginInlineEnd: 0 }}>Đang dùng</Tag> : <Tag style={{ marginInlineEnd: 0 }}>Ngừng dùng</Tag> },
    { title: "", key: "actions", width: 70, align: "right", render: (_value, service) => <Tooltip title={locked ? READ_ONLY_HINT : "Sửa"}><Button type="text" icon={<EditOutlined />} disabled={locked} aria-label={`Sửa ${service.name}`} onClick={() => openForm(service)} /></Tooltip> },
  ];

  if (!active) return <Note>Chặng Cận lâm sàng chưa chạy. Bật chặng này trong Thông tin doanh nghiệp (quy trình khám, cần gói có tính năng cận lâm sàng) để quản lý danh mục dịch vụ.</Note>;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={() => openForm("new")} disabled={locked} title={locked ? READ_ONLY_HINT : undefined}><PlusOutlined /> Thêm mới</button>
      </div>
      <ClinicTable<Service> className="list-table" rowKey="id" columns={columns} dataSource={items} pagination={false} scroll={{ x: 1000 }} locale={{ emptyText: "Chưa có dịch vụ nào." }} />
      <Modal
        open={editing !== null} onCancel={() => setEditing(null)} destroyOnHidden centered width={680}
        title={<ModalTitle icon={editing === "new" ? <PlusOutlined /> : <EditOutlined />}>{editing === "new" ? "Thêm dịch vụ" : "Sửa dịch vụ"}</ModalTitle>}
        okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submit()}
      >
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <SectionTabs nav={nav} items={[{ key: "info", label: "Thông tin dịch vụ" }, { key: "print", label: "Mẫu in kết quả" }]} />
        <SectionScroll nav={nav}>
        <Form form={form} {...STD_FORM_PROPS}>
          <SectionAnchor nav={nav} id="info" title="Thông tin dịch vụ" first />
          <Form.Item name="code" label="Mã" rules={[{ required: true, message: "Nhập mã dịch vụ." }]} extra={editing === "new" ? "Gồm chữ không dấu, số, dấu chấm, gạch ngang; không đổi được sau khi tạo." : undefined}>
            <Input maxLength={30} disabled={editing !== "new"} />
          </Form.Item>
          <Form.Item name="name" label="Tên dịch vụ" rules={[{ required: true, message: "Nhập tên dịch vụ." }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="price" label="Giá (đ)" rules={[{ required: true, type: "number", min: 0, message: "Nhập giá." }]}><InputNumber style={{ width: "100%" }} min={0} step={1000} precision={0} /></Form.Item>
          <Form.Item name="description" label="Mô tả mẫu" extra="Hiện sẵn ở ô Mô tả tổn thương khi kỹ thuật viên ghi kết quả; họ chỉnh lại được cho từng bệnh nhân.">
            <Input.TextArea maxLength={5000} autoSize={{ minRows: 6, maxRows: 16 }} placeholder={"GAN: Cấu trúc đồng dạng, bờ đều, kích thước không lớn...\nTÚI MẬT - OMC: Túi mật và OMC không giãn..."} />
          </Form.Item>
          <Form.Item name="defaultConclusion" label="Kết luận mặc định" extra="Điền sẵn ở ô Kết luận khi ghi kết quả, kỹ thuật viên sửa được. Để trống thì dùng câu mặc định chung.">
            <Input.TextArea maxLength={1000} autoSize={{ minRows: 1, maxRows: 4 }} placeholder="Ví dụ: Chưa phát hiện bất thường trên siêu âm." />
          </Form.Item>
          {editing !== "new" && <Form.Item name="active" label="Đang dùng" valuePropName="checked"><Switch /></Form.Item>}

          <SectionAnchor nav={nav} id="print" title="Mẫu in kết quả" />
          <Form.Item label="Bố cục">
            <Select<ResultLayout> style={{ width: "100%" }} value={print.layout} onChange={(layout) => setPrint((previous) => ({ ...previous, layout }))} options={RESULT_LAYOUTS.map((layout) => ({ value: layout, label: `${RESULT_LAYOUT_LABEL[layout].label}: ${RESULT_LAYOUT_LABEL[layout].hint}` }))} />
          </Form.Item>
          <Form.Item label="Tiêu đề phiếu" extra="Trống thì không in dòng tiêu đề riêng.">
            <Input value={print.title} maxLength={200} placeholder="Ví dụ: PHIẾU KẾT QUẢ SIÊU ÂM BỤNG TỔNG QUÁT" onChange={(event) => setPrint((previous) => ({ ...previous, title: event.target.value }))} />
          </Form.Item>
          {print.layout !== "TEXT_ONLY" && (
            <Form.Item label="Số ảnh in tối đa" extra={`Trống là in hết, tối đa ${MAX_IMAGES_LIMIT}.`}>
              <InputNumber style={{ width: 160 }} min={1} max={MAX_IMAGES_LIMIT} precision={0} value={print.maxImages} onChange={(value) => setPrint((previous) => ({ ...previous, maxImages: value === null ? null : Number(value) }))} />
            </Form.Item>
          )}
          {print.layout !== "TEXT_ONLY" && (
            <>
              <Form.Item label="Số ảnh mỗi hàng" extra="Tự động: 1 ảnh in một cột, từ 2 ảnh trở lên in hai cột.">
                <Select<number | null> style={{ width: 200 }} value={print.imagesPerRow} onChange={(imagesPerRow) => setPrint((previous) => ({ ...previous, imagesPerRow }))} options={[{ value: null, label: "Tự động" }, ...Array.from({ length: MAX_IMAGES_PER_ROW }, (_, index) => ({ value: index + 1, label: `${index + 1} ảnh` }))]} />
              </Form.Item>
              <Form.Item label="Khung ảnh">
                <Select<ImageFit> style={{ width: 280 }} value={print.imageFit} onChange={(imageFit) => setPrint((previous) => ({ ...previous, imageFit }))} options={IMAGE_FITS.map((fit) => ({ value: fit, label: IMAGE_FIT_LABEL[fit] }))} />
              </Form.Item>
            </>
          )}
          <Form.Item label="Người ký">
            <div style={{ display: "grid", gap: 6 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}><Switch checked={print.signers !== null} onChange={(checked) => setPrint((previous) => ({ ...previous, signers: checked ? [{ key: "SPECIALIST", label: "BÁC SĨ CHUYÊN KHOA" }] : null }))} />Dùng người ký riêng cho dịch vụ này</span>
              {print.signers !== null
                ? <SignersEditor docType="CLS_RESULT" value={print.signers} onChange={(signers) => setPrint((previous) => ({ ...previous, signers }))} locked={locked} />
                : <span style={{ color: "var(--muted)", fontSize: 12 }}>Đang theo người ký của mẫu “Kết quả cận lâm sàng” trong tab Mẫu in.</span>}
            </div>
          </Form.Item>
        </Form>
        </SectionScroll>
      </Modal>
    </div>
  );
}
