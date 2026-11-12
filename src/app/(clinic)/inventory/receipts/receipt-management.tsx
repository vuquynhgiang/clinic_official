"use client";

import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { generateUUID } from "@/app/uuid";
import {
  Alert, Button, Card, Col, DatePicker, Flex, Form, Input, InputNumber, Modal, Row, Select, Space, Tag, Typography
} from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { PaperClipOutlined, PlusOutlined, ScanOutlined, SearchOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useConfirm } from "@/app/confirm";
import { useRouter } from "next/navigation";

const { Text, Title } = Typography;

type Option = { id: string; name?: string; code?: string; level?: number; unitBase?: string; purchasePrice?: number; price?: number };
type ReceiptLine = { medicineId: string; lotNumber: string; expiredDate: string; quantity: string; purchasePrice: string };
type ReceiptItem = { id: string; receiptCode: string; receiptDate: string; notes?: string | null; status: "DRAFT" | "CONFIRMED" | "CLOSED"; attachments?: Array<{ id: string; fileName: string }>; location: { id?: string; code: string }; lines: Array<{ id: string; medicineId: string; lotNumber: string; expiredDate: string; quantity: number; purchasePrice: number; medicine: { name: string; unitBase: string } }> };

function lotNumberForDate(value: string) { const [year, month, day] = value.split("-"); return `${day ?? ""}${month ?? ""}${year ?? ""}`; }
function dateForInput(value: string) { return value.slice(0, 10); }
function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
export function toggleExpandedReceipt(currentId: string | null, nextId: string) { return currentId === nextId ? null : nextId; }
// purchasePrice không auto-fill từ medicine.purchasePrice: giá mua mặc định của thuốc tính theo
// đơn vị bán (vd theo Hộp), còn dòng phiếu nhập luôn nhập giá theo Cái (khớp quantity) — hai đơn vị khác nhau.
function defaultLine(medicine?: Option): ReceiptLine { return { medicineId: medicine?.id ?? "", lotNumber: "", expiredDate: "", quantity: "1", purchasePrice: "0" }; }

export function ReceiptManagement({ locations, medicines }: { locations: Option[]; medicines: Option[] }) {
  const nav = useSectionNav(["info", "detail"]);
  const can = useCan();
  const [items, setItems] = useState<ReceiptItem[]>([]);
  const createKeyRef = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [selectedLineIndexes, setSelectedLineIndexes] = useState<number[]>([]);
  const [selectedMedicineIds, setSelectedMedicineIds] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [statuses, setStatuses] = useState<string[]>([]);
  const statusesRef = useRef<string[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const previewRequestRef = useRef(0);
  const [listError, setListError] = useState("");
  const [closingId, setClosingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<readonly React.Key[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const [form] = Form.useForm();
  const confirm = useConfirm();
  const router = useRouter();

  useEffect(() => { setHydrated(true); }, []);

  const load = useCallback(async (targetPage: number, searchValue: string) => {
    setLoading(true);
    const query = new URLSearchParams({ page: String(targetPage), pageSize: "10" });
    if (searchValue.trim()) query.set("search", searchValue.trim());
    if (statusesRef.current.length > 0) query.set("status", statusesRef.current.join(","));
    const result = await apiFetch<{ items?: ReceiptItem[]; page?: number; total?: number }>(`/api/inventory/receipts?${query.toString()}`);
    setLoading(false);
    if (!result.ok) { setListError(apiErrorMessage(result, "Không thể tải danh sách phiếu nhập kho.")); return; }
    setListError(""); setItems(result.data.items ?? []); setPage(result.data.page ?? targetPage); setTotal(result.data.total ?? 0);
  }, []);

  // Thanh tìm kiếm chung (icon cạnh chuông): từ khóa mã phiếu/vị trí/thuốc + lọc trạng thái phiếu.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã phiếu, vị trí, thuốc",
    groups: [{ key: "status", options: [{ value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Đã xác nhận" }, { value: "CLOSED", label: "Đã đóng" }] }],
    state: { query: submittedSearch, filters: { status: statuses } },
    onChange: (next) => {
      statusesRef.current = next.filters.status ?? [];
      setSubmittedSearch(next.query); setStatuses(statusesRef.current); void load(1, next.query);
    },
  }), [load, submittedSearch, statuses]);
  usePageSearch(searchConfig);

  async function loadNextCode(date: string) {
    const requestId = ++previewRequestRef.current;
    try {
      const response = await fetch(`/api/inventory/receipts?page=1&pageSize=1&date=${encodeURIComponent(date)}`);
      const body = await response.json();
      if (requestId !== previewRequestRef.current) return;
      if (response.ok && body.nextReceiptCode) setCode(body.nextReceiptCode);
    } catch { /* IGNORE */ }
  }

  useEffect(() => { const timer = window.setTimeout(() => { void load(1, ""); }, 0); return () => window.clearTimeout(timer); }, [load]);

  function openCreate() {
    nav.setActive("info");
    createKeyRef.current = generateUUID();
    setEditingId(null); setError(""); setLines([]); setSelectedLineIndexes([]);
    form.setFieldsValue({ receiptDate: dayjs(clinicToday()), locationId: locations[0]?.id ?? "", notes: "" });
    void loadNextCode(clinicToday());
    setOpen(true);
  }

  function openEdit(item: ReceiptItem) {
    createKeyRef.current = null; setEditingId(item.id); setError(""); setCode(item.receiptCode);
    const locId = item.location.id ?? locations.find((location) => location.code === item.location.code)?.id ?? "";
    setLines(item.lines.map((line) => ({ medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: dateForInput(line.expiredDate), quantity: String(line.quantity), purchasePrice: String(line.purchasePrice) })));
    setSelectedLineIndexes([]);
    form.setFieldsValue({ receiptDate: dayjs(item.receiptDate), locationId: locId, notes: item.notes ?? "" });
    setOpen(true);
  }

  function updateLine(index: number, changes: Partial<ReceiptLine>) { setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...changes } : line)); }
  function openPicker() { setSelectedMedicineIds(lines.map((line) => line.medicineId)); setPickerSearch(""); setPickerOpen(true); }
  async function closeCreate() {
    if ((lines.length > 0 || form.isFieldsTouched()) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", content: "Các dữ liệu đang nhập sẽ bị mất.", okText: "Đóng phiếu", cancelText: "Tiếp tục nhập", danger: true })) return;
    setOpen(false);
  }
  function confirmPicker() { setLines(selectedMedicineIds.map((id) => lines.find((line) => line.medicineId === id) ?? defaultLine(medicines.find((medicine) => medicine.id === id)))); setSelectedLineIndexes([]); setPickerOpen(false); }
  function removeSelectedLines() { setLines((current) => current.filter((_, index) => !selectedLineIndexes.includes(index))); setSelectedLineIndexes([]); }
  function changePurchase(index: number, value: string) { updateLine(index, { purchasePrice: value }); }

  async function finalizeReceipt(item: ReceiptItem, action: "CONFIRM" | "CLOSE") {
    const message = action === "CONFIRM" ? `Xác nhận phiếu ${item.receiptCode} và ghi nhận nhập kho?` : `Đóng phiếu ${item.receiptCode} mà không ghi nhận nhập kho?`;
    if (!await confirm({ title: action === "CONFIRM" ? "Xác nhận phiếu nhập kho?" : "Đóng phiếu nhập kho?", content: message, okText: action === "CONFIRM" ? "Xác nhận" : "Đóng phiếu", cancelText: "Hủy", danger: action === "CLOSE" })) return;
    setListError(""); setClosingId(item.id);
    try {
      const result = await apiFetch(`/api/inventory/receipts/${item.id}/close`, { body: { action } });
      if (!result.ok) { setListError(apiErrorMessage(result, "Không thể xử lý phiếu nhập kho.")); return; }
      await load(page, submittedSearch);
    } finally { setClosingId(null); }
  }

  async function submit() {
    if (submitting) return;
    try {
      const values = await form.validateFields();
      if (lines.length === 0) { setError("Phải chọn ít nhất 1 detail thuốc."); return; }
      setSubmitting(true); setError("");
      const payload = {
        receiptDate: values.receiptDate.format("YYYY-MM-DD"),
        locationId: values.locationId,
        notes: values.notes,
        lines: lines.map((line) => ({ ...line, lotNumber: line.lotNumber || lotNumberForDate(values.receiptDate.format("YYYY-MM-DD")), quantity: Number(line.quantity), purchasePrice: Number(line.purchasePrice) }))
      };
      const result = await apiFetch(editingId ? `/api/inventory/receipts/${editingId}` : "/api/inventory/receipts", { method: editingId ? "PATCH" : "POST", body: payload, idempotencyKey: !editingId ? createKeyRef.current ?? undefined : undefined });
      if (!result.ok) { setError(apiErrorMessage(result, "Không thể lưu phiếu nhập kho.")); return; }
      createKeyRef.current = null; setOpen(false); setEditingId(null); await load(editingId ? page : 1, submittedSearch);
    } catch {
      // validation error
    } finally { setSubmitting(false); }
  }

  const filteredMedicines = medicines.filter((medicine) => (medicine.name ?? "").toLocaleLowerCase().includes(pickerSearch.trim().toLocaleLowerCase()));

  const listColumns = [
    { title: "Mã phiếu", dataIndex: "receiptCode", width: 150, render: (v: string) => <Text strong>{v}</Text> },
    { title: "Ngày nhập", dataIndex: "receiptDate", width: 120, render: (v: string) => formatDateOnlyVi(v) },
    { title: "Vị trí", dataIndex: ["location", "code"], width: 120 },
    { title: "Ghi chú", dataIndex: "notes", width: 250, ellipsis: true },
    { title: "Trạng thái", dataIndex: "status", width: 120, render: (s: string) => <Tag color={s === "DRAFT" ? "warning" : s === "CONFIRMED" ? "green" : "default"}>{s === "DRAFT" ? "Nháp" : s === "CONFIRMED" ? "Đã xác nhận" : "Đã đóng"}</Tag> },
    { title: "Thao tác", width: 120, align: "center" as const, render: (_: unknown, r: ReceiptItem) => r.status === "DRAFT" ? (
      <Space>
        <Button type="text" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); openEdit(r); }} title="Sửa phiếu nháp" aria-label={`Sửa phiếu ${r.receiptCode}`} />
        <Button type="text" icon={<CheckOutlined className="receipt-confirm-icon" />} onClick={(e) => { e.stopPropagation(); void finalizeReceipt(r, "CONFIRM"); }} disabled={closingId === r.id} title="Xác nhận" aria-label={`Xác nhận phiếu ${r.receiptCode}`} />
        <Button type="text" danger icon={<CloseOutlined />} onClick={(e) => { e.stopPropagation(); void finalizeReceipt(r, "CLOSE"); }} disabled={closingId === r.id} title="Đóng phiếu" aria-label={`Đóng phiếu ${r.receiptCode}`} />
      </Space>
    ) : <Text type="secondary" style={{ fontSize: 12 }}>Đã khóa</Text> }
  ];

  const expandedRowRender = (record: ReceiptItem) => (
    <Card size="small" variant="borderless" className="receipt-expanded-card">
      {record.attachments && record.attachments.length > 0 && (
        <Space size={8} wrap style={{ marginBottom: 8 }}>
          <Text type="secondary">Chứng từ:</Text>
          {record.attachments.map((attachment) => <a key={attachment.id} href={`/api/inventory/receipts/${record.id}/attachments/${attachment.id}`} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}><PaperClipOutlined /> {attachment.fileName}</a>)}
        </Space>
      )}
      <ClinicTable
        dataSource={record.lines}
        rowKey="id"
        pagination={false}
        size="small"
        columns={[
          { title: "Thuốc", dataIndex: ["medicine", "name"], width: 200 },
          { title: "Số lô", dataIndex: "lotNumber", width: 100 },
          { title: "Hạn dùng", dataIndex: "expiredDate", width: 120, render: (v: string) => formatDateOnlyVi(v) },
          { title: "Số lượng", dataIndex: "quantity", width: 100, align: "right" as const },
          { title: "Đơn vị", width: 90, render: () => "Cái" },
          { title: "Đơn giá (Giá mua)", dataIndex: "purchasePrice", width: 150, align: "right" as const, render: (v: number) => `${formatVnd(v)} ₫` },
          { title: "Trị giá", width: 150, align: "right" as const, render: (_: unknown, line: { quantity: number; purchasePrice: number }) => `${formatVnd(line.quantity * line.purchasePrice)} ₫` },
        ]}
      />
      <Flex justify="flex-end" style={{ marginTop: 8 }}><Text>Tổng trị giá: <Text strong>{formatVnd(record.lines.reduce((sum, line) => sum + line.quantity * line.purchasePrice, 0))} ₫</Text></Text></Flex>
    </Card>
  );

  return (
    <div className="receipt-workspace">
      {listError && <Alert type="error" title={listError} showIcon closable onClose={() => setListError("")} style={{ marginBottom: 0 }} />}
      
      <div className="receipt-panel">
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title="Danh sách phiếu nhập kho" note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã phiếu, vị trí hoặc thuốc; lọc theo trạng thái phiếu." />
          <Space>
            <Button icon={<ScanOutlined />} onClick={() => router.push("/inventory/receipts/ocr")}>Tạo từ ảnh (OCR)</Button>
            <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={openCreate} disabled={!can("stock.receive")} title={can("stock.receive") ? undefined : READ_ONLY_HINT}><PlusOutlined /> Thêm mới</button>
          </Space>
        </Flex>

        <ClinicTable
          className="list-table"
          dataSource={items}
          rowKey="id"
          loading={loading}
          pagination={{ current: page, pageSize: 10, total, onChange: (p) => void load(p, submittedSearch), showSizeChanger: false, placement: ["bottomCenter"] }}
          columns={listColumns}
          expandable={{ expandedRowRender, expandedRowKeys: expandedKeys, onExpand: (expanded, record) => setExpandedKeys(expanded ? [record.id] : []) }}
          scroll={{ x: 900 }}
          onRow={(record) => ({ onClick: () => setExpandedKeys(expandedKeys.includes(record.id) ? [] : [record.id]), style: { cursor: "pointer" } })}
        />
      </div>

      {hydrated && <Modal open={open} title={<ModalTitle icon={editingId ? <EditOutlined /> : <PlusOutlined />}>{editingId ? "Sửa phiếu nhập kho" : "Thêm phiếu nhập kho"}</ModalTitle>} onCancel={closeCreate} onOk={submit} confirmLoading={submitting} okText="Lưu phiếu" width="min(940px, calc(100vw - 32px))" centered destroyOnHidden forceRender>
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <SectionTabs nav={nav} items={[{ key: "info", label: "Thông tin phiếu" }, { key: "detail", label: "Chi tiết thuốc nhập" }]} />
        <SectionScroll nav={nav}>
        <Form form={form} {...STD_FORM_PROPS}>
          <SectionAnchor nav={nav} id="info" title="Thông tin phiếu" first />
          <Row gutter={16}>
            <Col xs={24} md={6}><Form.Item label="Mã phiếu"><Input value={code} disabled placeholder={editingId ? "" : "Hệ thống tự cấp"} /></Form.Item></Col>
            <Col xs={24} md={6}><Form.Item name="locationId" label="Vị trí kệ" rules={[{ required: true }]}><Select>{locations.map((item) => <Select.Option key={item.id} value={item.id}>Tầng {item.level}</Select.Option>)}</Select></Form.Item></Col>
            <Col xs={24} md={6}><Form.Item name="receiptDate" label="Ngày nhập kho" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} onChange={(d) => { if (!editingId && d) void loadNextCode(d.format("YYYY-MM-DD")); }} /></Form.Item></Col>
            <Col xs={24} md={6}><Form.Item name="notes" label="Ghi chú nhập"><Input placeholder="Nhập ghi chú nếu có" /></Form.Item></Col>
          </Row>
        </Form>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 18 }}>
          <SectionAnchor nav={nav} id="detail" title="Chi tiết thuốc nhập" style={{ flex: 1, margin: 0 }} />
          <Space><Button type="primary" onClick={openPicker} icon={<PlusOutlined />}>Thêm thuốc</Button><Button danger disabled={selectedLineIndexes.length === 0} onClick={removeSelectedLines} icon={<DeleteOutlined />}>Xóa thuốc đã chọn</Button></Space>
        </div>
        <div style={{ marginTop: 8 }}>
          <ClinicTable
            dataSource={lines} rowKey="medicineId" size="small" pagination={false} locale={{ emptyText: "Chưa có thuốc trong phiếu nhập" }} scroll={{ x: 800 }}
            rowSelection={{ selectedRowKeys: selectedLineIndexes.map((index) => lines[index]?.medicineId).filter(Boolean), onChange: (selectedRowKeys) => setSelectedLineIndexes((selectedRowKeys as string[]).map((medicineId) => lines.findIndex((line) => line.medicineId === medicineId)).filter((index) => index >= 0)) }}
            columns={[
              { title: "Thuốc", render: (_: unknown, r: ReceiptLine) => medicines.find((item) => item.id === r.medicineId)?.name ?? "—", width: 200 },
              { title: "Số lượng", width: 100, render: (_: unknown, r: ReceiptLine, i: number) => <InputNumber min={1} value={r.quantity as unknown as number} onChange={(val) => updateLine(i, { quantity: String(val || 1) })} style={{ width: "100%" }} /> },
              { title: "Đơn vị", width: 100, render: () => "Cái" },
              { title: "Số lô", width: 120, render: (_: unknown, r: ReceiptLine, i: number) => <Input value={r.lotNumber || lotNumberForDate(form.getFieldValue("receiptDate")?.format("YYYY-MM-DD") || clinicToday())} onChange={(e) => updateLine(i, { lotNumber: e.target.value })} /> },
              { title: "Hạn dùng", width: 150, render: (_: unknown, r: ReceiptLine, i: number) => <DatePicker value={r.expiredDate ? dayjs(r.expiredDate) : null} format="DD/MM/YYYY" onChange={(d) => updateLine(i, { expiredDate: d ? d.format("YYYY-MM-DD") : "" })} style={{ width: "100%" }} /> },
              { title: "Đơn giá (Giá mua)", width: 150, render: (_: unknown, r: ReceiptLine, i: number) => <InputNumber min={0} step={1000} value={r.purchasePrice as unknown as number} onChange={(val) => changePurchase(i, String(val || 0))} style={{ width: "100%" }} /> },
              { title: "Trị giá", width: 140, align: "right" as const, render: (_: unknown, r: ReceiptLine) => `${formatVnd((Number(r.quantity) || 0) * (Number(r.purchasePrice) || 0))} ₫` },
            ]}
          />
          <Flex justify="flex-end" style={{ marginTop: 8 }}><Text>Tổng trị giá: <Text strong>{formatVnd(lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.purchasePrice) || 0), 0))} ₫</Text></Text></Flex>
        </div>
        </SectionScroll>
      </Modal>}

      {hydrated && <Modal open={pickerOpen} title={<ModalTitle icon={<SearchOutlined />}>Chọn thuốc đang sử dụng</ModalTitle>} onCancel={() => setPickerOpen(false)} onOk={confirmPicker} okText="OK" width="min(800px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }} styles={{ body: { maxWidth: "100%", overflowX: "hidden" } }}>
        <Input placeholder="Tìm theo tên thuốc" value={pickerSearch} onChange={e => setPickerSearch(e.target.value)} prefix={<SearchOutlined />} style={{ marginBottom: 16 }} />
          <ClinicTable
          dataSource={filteredMedicines} rowKey="id" size="small" scroll={{ y: 400 }} pagination={false}
          rowSelection={{ selectedRowKeys: selectedMedicineIds, onChange: (selectedKeys) => setSelectedMedicineIds(selectedKeys as string[]), preserveSelectedRowKeys: true }}
          columns={[
            { title: "Tên thuốc", dataIndex: "name" },
            { title: "Đơn vị", dataIndex: "unitBase", width: 120 },
            { title: "Giá mua (theo đơn vị)", dataIndex: "purchasePrice", width: 150, render: (v: number) => formatVnd(v ?? 0) },
          ]}
        />
      </Modal>}
    </div>
  );
}
