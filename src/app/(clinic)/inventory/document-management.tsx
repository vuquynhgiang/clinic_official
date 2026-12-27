"use client";

import { locationSelectOptions, type LocationOption } from "@/shared/location-option";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { generateUUID } from "@/app/uuid";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { DetailPicker } from "./detail-picker";
import {
  Alert, Button, Card, Col, DatePicker, Flex, Form, Input, InputNumber, Modal, Row, Select, Space, Tag, Typography
} from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { PlusOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, StopOutlined, UploadOutlined } from "@ant-design/icons";
import { VoidReasonModal } from "./void-reason-modal";
import { DocumentImportDialog } from "@/app/components/document-import-dialog";
import dayjs from "dayjs";
import { useConfirm } from "@/app/confirm";
import { useHydrated } from "@/app/components/use-hydrated";

const { Text } = Typography;
const { TextArea } = Input;

export type DocumentKind = "COUNT" | "TRANSFER" | "DISPATCH";
export type StockOption = { id: string; locationId: string; medicineId: string; lotId: string; qtyOnHand: number; medicine: { id: string; name: string; unitBase: string }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: { id: string; code: string; level: number } };
export type DocumentLine = { id: string; locationId?: string; sourceLocationId?: string; destinationLocationId?: string; medicineId: string; lotId: string; expectedQty?: number; actualQty?: number; quantity: number; medicine: { id: string; name: string; unitBase: string }; lot: { id: string; lotNumber: string; expiredDate: string | null }; location?: { id: string; code: string; level: number }; sourceLocation?: { id: string; code: string; level: number }; destinationLocation?: { id: string; code: string; level: number } };
export type DocumentItem = { id: string; code: string; date: string; reason: string; status: "DRAFT" | "CONFIRMED" | "CLOSED" | "CANCELLED"; dispatchType?: "HUY" | "TRA_NHA_CUNG_CAP"; supplierId?: string | null; supplierName?: string | null; voidReason?: string | null; voidedAt?: string | null; lines: DocumentLine[] };
export type { LocationOption };
type SupplierOption = { id: string; name: string };
/** Giá trị ô nhà cung cấp: id nhà cung cấp có sẵn, hoặc `new:<tên>` để server tạo mới khi lưu (D60). */
const NEW_SUPPLIER = "new:";

const statusLabels = { DRAFT: "Nháp", CONFIRMED: "Đã xác nhận", CLOSED: "Đã khóa", CANCELLED: "Đã hủy" } as const;
const statusColors = { DRAFT: "warning", CONFIRMED: "green", CLOSED: "default", CANCELLED: "error" } as const;

function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function lineKey(line: Pick<DocumentLine, "locationId" | "sourceLocationId" | "medicineId" | "lotId">) { return `${line.locationId ?? line.sourceLocationId}:${line.medicineId}:${line.lotId}`; }

function normalizeItem(kind: DocumentKind, item: DocumentItem): DocumentItem {
  const raw = item as DocumentItem & { countCode?: string; countDate?: string; transferCode?: string; transferDate?: string; dispatchCode?: string; dispatchDate?: string; createdAt?: string; dispatchType?: "HUY" | "TRA_NHA_CUNG_CAP"; supplierName?: string | null; supplier?: { id: string; name: string } | null; voidedAt?: string | null };
  const code = item.code || (kind === "COUNT" ? raw.countCode : kind === "TRANSFER" ? raw.transferCode : raw.dispatchCode) || "";
  const date = item.date || (kind === "COUNT" ? raw.countDate : kind === "TRANSFER" ? raw.transferDate : raw.dispatchDate) || raw.createdAt || "";
  return { ...item, code, date, dispatchType: item.dispatchType ?? raw.dispatchType, supplierId: item.supplierId ?? raw.supplier?.id ?? null, supplierName: raw.supplier?.name ?? item.supplierName ?? raw.supplierName, voidedAt: item.voidedAt ?? raw.voidedAt ?? null, lines: item.lines.map((line) => ({ ...line, quantity: line.quantity ?? line.actualQty ?? 0, actualQty: line.actualQty ?? line.expectedQty ?? 0, expectedQty: line.expectedQty ?? 0 })) };
}

export function InventoryDocumentManagement({ kind, initialItems, initialTotal, initialTotalPages, initialNextCode, stockOptions, locations }: { kind: DocumentKind; initialItems: DocumentItem[]; initialTotal: number; initialTotalPages: number; initialNextCode: string; stockOptions: StockOption[]; locations: LocationOption[] }) {
  const nav = useSectionNav(["info", "detail"]);
  const can = useCan();
  const [excelOpen, setExcelOpen] = useState(false);
  void initialTotalPages;
  const route = kind === "COUNT" ? "count" : kind === "TRANSFER" ? "transfers" : "dispatch";
  const title = kind === "COUNT" ? "Kiểm kê" : kind === "TRANSFER" ? "Chuyển kho" : "Xuất kho";
  
  const [items, setItems] = useState(initialItems.map((item) => normalizeItem(kind, item)));
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [statuses, setStatuses] = useState<string[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<readonly React.Key[]>([]);
  const [open, setOpen] = useState(false);
  const confirmKeysRef = useRef(new Map<string, string>());
  const createKeyRef = useRef<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  const [formCode, setFormCode] = useState(initialNextCode);
  const [nextCode, setNextCode] = useState(initialNextCode);
  const [draftLines, setDraftLines] = useState<DocumentLine[]>([]);
  const [destinationId, setDestinationId] = useState("");
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<DocumentItem | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierSearch, setSupplierSearch] = useState("");

  // Trả nhà cung cấp chọn từ danh mục (D60); chỉ màn xuất kho cần danh sách này.
  useEffect(() => {
    if (kind !== "DISPATCH") return;
    void fetch("/api/inventory/suppliers").then((response) => response.ok ? response.json() : { items: [] }).then((body: { items?: SupplierOption[] }) => setSuppliers(body.items ?? [])).catch(() => setSuppliers([]));
  }, [kind]);
  
  const [detailPickerOpen, setDetailPickerOpen] = useState(false);
  const [selectedStockIds, setSelectedStockIds] = useState<string[]>([]);
  const [detailSearch, setDetailSearch] = useState("");
  const previewRequestRef = useRef(0);
  
  const [form] = Form.useForm();
  const confirm = useConfirm();
  const hydrated = useHydrated();

  // Thanh tìm kiếm chung (icon cạnh chuông): từ khóa mã phiếu/lý do/thuốc + lọc trạng thái phiếu.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã phiếu, lý do, thuốc",
    groups: [{ key: "status", options: (Object.keys(statusLabels) as Array<keyof typeof statusLabels>).map((value) => ({ value, label: statusLabels[value] })) }],
    state: { query: submittedSearch, filters: { status: statuses } },
    onChange: (next) => { setSubmittedSearch(next.query); setStatuses(next.filters.status ?? []); void load(1, next.query, next.filters.status ?? []); },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load đọc state hiện tại mỗi lần render.
  }), [submittedSearch, statuses]);
  usePageSearch(searchConfig);

  async function load(targetPage = page, searchValue = submittedSearch, statusFilter = statuses) {
    try {
      const query = new URLSearchParams({ page: String(targetPage), pageSize: "20" });
      if (searchValue.trim()) query.set("search", searchValue.trim());
      if (statusFilter.length > 0) query.set("status", statusFilter.join(","));
      const response = await fetch(`/api/inventory/${route}?${query.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải danh sách phiếu.");
      if (body.nextCode) { setNextCode(body.nextCode); if (!editingId) setFormCode(body.nextCode); }
      setItems((body.items ?? []).map((item: unknown) => normalizeItem(kind, item as DocumentItem)));
      setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setListError("");
    } catch (caught) { setListError(caught instanceof Error ? caught.message : "Không thể tải danh sách phiếu."); }
  }

  async function loadNextCode(targetDate: string) {
    const requestId = ++previewRequestRef.current;
    try {
      const response = await fetch(`/api/inventory/${route}?page=1&pageSize=1&date=${encodeURIComponent(targetDate)}`);
      const body = await response.json();
      if (requestId !== previewRequestRef.current) return;
      if (response.ok && body.nextCode) { setNextCode(body.nextCode); if (!editingId) setFormCode(body.nextCode); }
    } catch { /* IGNORE */ }
  }

  function resetForm() {
    const today = clinicToday();
    createKeyRef.current = generateUUID();
    setEditingId(null);
    setFormCode(nextCode);
    setDraftLines([]);
    setSelectedStockIds([]);
    setDetailSearch("");
    setDestinationId("");
    setError("");
    form.resetFields();
    form.setFieldsValue({ date: dayjs(today), reason: "", dispatchType: "HUY", supplier: undefined });
    void loadNextCode(today);
    nav.setActive("info"); setOpen(true);
  }

  async function closeForm() {
    if ((draftLines.length > 0 || form.isFieldsTouched()) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", content: "Các dữ liệu đang nhập sẽ bị mất.", okText: "Đóng phiếu", cancelText: "Tiếp tục nhập", danger: true })) return;
    setOpen(false);
  }

  function edit(item: DocumentItem) {
    createKeyRef.current = null;
    setEditingId(item.id);
    setFormCode(item.code);
    setDraftLines(item.lines.map((line) => ({ ...line })));
    setSelectedStockIds([]);
    setDetailSearch("");
    setError("");
    const locId = item.lines.find((line) => line.destinationLocationId)?.destinationLocationId ?? "";
    setDestinationId(locId);
    form.setFieldsValue({
      date: dayjs(item.date ? item.date.slice(0, 10) : clinicToday()),
      reason: item.reason,
      dispatchType: item.dispatchType ?? "HUY",
      supplier: item.supplierId ?? (item.supplierName ? `${NEW_SUPPLIER}${item.supplierName}` : undefined),
      destinationId: locId
    });
    nav.setActive("info"); setOpen(true);
  }

  function updateLine(index: number, value: number) {
    setDraftLines((current) => current.map((line, lineIndex) => lineIndex === index ? kind === "COUNT" ? { ...line, actualQty: value, quantity: value } : { ...line, quantity: value } : line));
  }

  function removeLine(index: number) { setDraftLines((current) => current.filter((_, lineIndex) => lineIndex !== index)); }

  function openDetailPicker() {
    setSelectedStockIds(draftLines.map((line) => stockOptions.find((stock) => lineKey(line) === lineKey(stock))?.id).filter((id): id is string => Boolean(id)));
    setDetailSearch("");
    setDetailPickerOpen(true);
  }

  function confirmDetailPicker() {
    const selected = selectedStockIds.map((id) => stockOptions.find((stock) => stock.id === id)).filter((stock): stock is StockOption => Boolean(stock));
    const preserved = draftLines.filter((line) => !stockOptions.some((stock) => lineKey(line) === lineKey(stock)));
    const nextLines = selected.map((stock) => {
      const existing = draftLines.find((line) => lineKey(line) === lineKey(stock));
      if (existing) return { ...existing, ...(kind === "TRANSFER" && destinationId ? { destinationLocationId: destinationId, destinationLocation: locations.find((l) => l.id === destinationId) } : {}) };
      if (kind === "COUNT") return { id: `new-${stock.id}`, locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, expectedQty: stock.qtyOnHand, actualQty: stock.qtyOnHand, quantity: stock.qtyOnHand, medicine: stock.medicine, lot: stock.lot, location: stock.location };
      if (kind === "TRANSFER") return { id: `new-${stock.id}-${destinationId || "pending"}`, sourceLocationId: stock.locationId, destinationLocationId: destinationId || undefined, medicineId: stock.medicineId, lotId: stock.lotId, quantity: 1, medicine: stock.medicine, lot: stock.lot, sourceLocation: stock.location, destinationLocation: locations.find((l) => l.id === destinationId) };
      return { id: `new-${stock.id}`, locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId, quantity: 1, medicine: stock.medicine, lot: stock.lot, location: stock.location };
    });
    setDraftLines([...preserved, ...nextLines]);
    setDetailPickerOpen(false);
    setError("");
  }

  async function save() {
    try {
      const values = await form.validateFields();
      if (!values.reason?.trim() || draftLines.length === 0) { setError("Cần nhập lý do và ít nhất một detail."); return; }
      if (kind === "TRANSFER" && draftLines.some((line) => !(line.destinationLocationId ?? destinationId))) { setError("Chọn vị trí đích trước khi lưu phiếu chuyển kho."); return; }
      
      const lines = draftLines.map((line) => kind === "COUNT" ? { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, actualQty: Number(line.actualQty) } : kind === "TRANSFER" ? { sourceLocationId: line.sourceLocationId, destinationLocationId: line.destinationLocationId ?? destinationId, medicineId: line.medicineId, lotId: line.lotId, quantity: Number(line.quantity) } : { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, quantity: Number(line.quantity) });
      const supplierValue: string | undefined = values.dispatchType === "TRA_NHA_CUNG_CAP" ? values.supplier : undefined;
      const supplier = !supplierValue ? {} : supplierValue.startsWith(NEW_SUPPLIER) ? { supplierName: supplierValue.slice(NEW_SUPPLIER.length) } : { supplierId: supplierValue };
      const payload = kind === "DISPATCH" ? { date: values.date.format("YYYY-MM-DD"), dispatchType: values.dispatchType, ...supplier, reason: values.reason, lines } : { date: values.date.format("YYYY-MM-DD"), reason: values.reason, lines };
      
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (!editingId) {
        createKeyRef.current ??= generateUUID();
        headers["Idempotency-Key"] = createKeyRef.current;
      }
      
      const response = await fetch(editingId ? `/api/inventory/${route}/${editingId}` : `/api/inventory/${route}`, { method: editingId ? "PATCH" : "POST", headers, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể lưu phiếu.");
      setOpen(false);
      await load(editingId ? page : 1);
    } catch (caught) {
      if (caught instanceof Error) setError(caught.message);
      else if (typeof caught === "object" && caught !== null && "errorFields" in caught) { /* validateFields error, do nothing */ }
      else setError("Không thể lưu phiếu.");
    }
  }

  async function transition(item: DocumentItem, action: "confirm" | "cancel") {
    if (action === "cancel" && !await confirm({ title: `Hủy phiếu ${item.code}?`, content: "Phiếu nháp bị hủy sẽ không tạo ledger.", okText: "Hủy phiếu", cancelText: "Giữ lại", danger: true })) return;
    if (action === "confirm" && !await confirm({ title: `Xác nhận phiếu ${item.code}?`, content: `Phiếu có ${item.lines.length} dòng và sẽ bị khóa sau khi ghi nhận tồn kho.`, okText: "Xác nhận", cancelText: "Kiểm tra lại" })) return;
    setBusyId(item.id); setListError("");
    try {
      const idempotencyKey = action === "confirm" ? (confirmKeysRef.current.get(item.id) ?? generateUUID()) : undefined;
      if (idempotencyKey) confirmKeysRef.current.set(item.id, idempotencyKey);
      const response = await fetch(`/api/inventory/${route}/${item.id}/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: action === "confirm" ? JSON.stringify({ idempotencyKey }) : undefined });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể xử lý phiếu.");
      if (action === "confirm") confirmKeysRef.current.delete(item.id);
      await load(page);
    } catch (caught) { setListError(caught instanceof Error ? caught.message : "Không thể xử lý phiếu."); }
    finally { setBusyId(null); }
  }

  /** Hủy phiếu đã xác nhận (D59): server ghi bút toán đảo; lý do bắt buộc. */
  async function voidConfirmed(reason: string) {
    if (!voidTarget) return;
    const response = await fetch(`/api/inventory/${route}/${voidTarget.id}/void`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message ?? "Không thể hủy phiếu.");
    setVoidTarget(null);
    await load(page);
  }

  const listColumns = [
    { title: "Mã phiếu", dataIndex: "code", width: 150, render: (v: string) => <Text strong>{v}</Text> },
    { title: "Ngày tạo", dataIndex: "date", width: 120, render: (v: string) => formatDateOnlyVi(v) },
    ...(kind === "DISPATCH" ? [{ title: "Loại xuất", dataIndex: "dispatchType", width: 150, render: (v: string) => v === "HUY" ? "Hủy thuốc" : "Trả nhà cung cấp" }] : []),
    { title: "Lý do", width: 250, render: (_: unknown, r: DocumentItem) => <><Text>{r.reason}</Text>{r.supplierName && <><br/><Text type="secondary" style={{ fontSize: 12 }}>Nhà cung cấp: {r.supplierName}</Text></>}</> },
    { title: "Số dòng", width: 100, render: (_: unknown, r: DocumentItem) => `${r.lines.length} dòng` },
    { title: "Trạng thái", dataIndex: "status", width: 140, render: (s: DocumentItem["status"], r: DocumentItem) => <div className="cell-stack"><Tag color={statusColors[s]} style={{ marginInlineEnd: 0 }}>{statusLabels[s]}</Tag>{r.voidedAt && r.voidReason && <Text type="secondary" style={{ fontSize: 12 }}>Hủy sau xác nhận: {r.voidReason}</Text>}</div> },
    { title: "Thao tác", width: 150, align: "center" as const, render: (_: unknown, r: DocumentItem) => r.status === "DRAFT" ? (
      <Space>
        <Button type="text" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); edit(r); }} title="Sửa phiếu nháp" aria-label={`Sửa phiếu ${r.code}`} />
        <Button type="text" icon={<CheckOutlined className="document-confirm-icon" />} onClick={(e) => { e.stopPropagation(); void transition(r, "confirm"); }} disabled={busyId === r.id} title="Xác nhận" aria-label={`Xác nhận phiếu ${r.code}`} />
        <Button type="text" danger icon={<CloseOutlined />} onClick={(e) => { e.stopPropagation(); void transition(r, "cancel"); }} disabled={busyId === r.id} title="Hủy phiếu" aria-label={`Hủy phiếu ${r.code}`} />
      </Space>
    ) : r.status === "CONFIRMED" && kind !== "COUNT" ? (
      <Button type="text" danger icon={<StopOutlined />} onClick={(e) => { e.stopPropagation(); setVoidTarget(r); }} disabled={!can("stock.adjust") || busyId === r.id} title={can("stock.adjust") ? "Hủy phiếu đã xác nhận (ghi bút toán đảo)" : READ_ONLY_HINT} aria-label={`Hủy phiếu đã xác nhận ${r.code}`} />
    ) : <Text type="secondary" style={{ fontSize: 12 }}>Đã khóa</Text> }
  ];

  const expandedRowRender = (record: DocumentItem) => (
    <Card size="small" variant="borderless" className="document-expanded-card">
      <ClinicTable
        dataSource={record.lines}
        rowKey="id"
        pagination={false}
        size="small"
        columns={[
          { title: "Thuốc", width: 200, render: (_: unknown, r: DocumentLine) => <div className="cell-stack"><Text strong>{r.medicine.name}</Text><Text type="secondary" style={{ fontSize: 12 }}>Cái</Text></div> },
          { title: "Lô", width: 150, render: (_: unknown, r: DocumentLine) => <div className="cell-stack"><Text strong>{r.lot.lotNumber}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.lot.expiredDate ? formatDateOnlyVi(r.lot.expiredDate) : "Không hạn"}</Text></div> },
          { title: "Vị trí / đích", width: 150, render: (_: unknown, r: DocumentLine) => kind === "TRANSFER" ? `${r.sourceLocation?.code ?? "—"} → ${r.destinationLocation?.code ?? "—"}` : r.location?.code ?? "—" },
          { title: "Số lượng", width: 150, render: (_: unknown, r: DocumentLine) => kind === "COUNT" ? <div className="cell-stack"><Text>Hệ thống {formatNumber(r.expectedQty ?? 0)}</Text><Text type="secondary" style={{ fontSize: 12 }}>Thực tế {formatNumber(r.actualQty ?? 0)} · Δ {formatNumber((r.actualQty ?? 0) - (r.expectedQty ?? 0))}</Text></div> : <Text strong>{formatNumber(r.quantity)}</Text> },
          ...(kind === "COUNT" ? [{ title: "Chi tiết", width: 150, render: (_: unknown, r: DocumentLine) => `Chênh lệch ${formatNumber((r.actualQty ?? 0) - (r.expectedQty ?? 0))}` }] : [])
        ]}
      />
    </Card>
  );

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {listError && <Alert type="error" title={listError} showIcon closable onClose={() => setListError("")} style={{ marginBottom: 0 }} />}
      
      <div className="document-panel">
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title={<>{title}</>} note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã phiếu, lý do hoặc thuốc; lọc theo trạng thái phiếu." />
          <Space>
            <Button icon={<UploadOutlined />} onClick={() => setExcelOpen(true)} disabled={!can("stock.adjust")} title={can("stock.adjust") ? "Tạo phiếu nháp từ file .xlsx hoặc .csv" : READ_ONLY_HINT}>Tạo từ Excel</Button>
            <DocumentImportDialog kind={kind === "COUNT" ? "count" : kind === "TRANSFER" ? "transfer" : "dispatch"} open={excelOpen} onClose={() => setExcelOpen(false)} onCreated={() => void load(1)} />
            <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={resetForm} disabled={!can("stock.adjust")} title={can("stock.adjust") ? undefined : READ_ONLY_HINT}><PlusOutlined /> Thêm mới</button>
          </Space>
        </Flex>

        <ClinicTable
          className="list-table"
          dataSource={items}
          rowKey="id"
          pagination={{ current: page, pageSize: 20, total, onChange: (p) => load(p), showSizeChanger: false, placement: ["bottomCenter"] }}
          columns={listColumns}
          expandable={{ expandedRowRender, expandedRowKeys: expandedKeys, onExpand: (expanded, record) => setExpandedKeys(expanded ? [record.id] : []) }}
          scroll={{ x: 1000 }}
          onRow={(record) => ({ onClick: () => setExpandedKeys(expandedKeys.includes(record.id) ? [] : [record.id]), style: { cursor: "pointer" } })}
        />
      </div>

      {hydrated && <Modal open={open} title={<ModalTitle icon={editingId ? <EditOutlined /> : <PlusOutlined />}>{editingId ? `Sửa phiếu ${title.toLowerCase()}` : `Thêm phiếu ${title.toLowerCase()}`}</ModalTitle>} onCancel={closeForm} onOk={save} okText={editingId ? "Lưu thay đổi" : "Lưu phiếu nháp"} width="min(940px, calc(100vw - 32px))" centered destroyOnHidden forceRender>
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        
        <SectionTabs nav={nav} items={[{ key: "info", label: "Thông tin phiếu" }, { key: "detail", label: `Chi tiết ${kind === "COUNT" ? "tồn kho" : "thuốc"}` }]} />
        <SectionScroll nav={nav}>
        <Form form={form} {...STD_FORM_PROPS}>
          <SectionAnchor nav={nav} id="info" title="Thông tin phiếu" first />
          <Row gutter={16}>
            <Col xs={24} md={8}><Form.Item label="Mã phiếu"><Input value={formCode} readOnly /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="date" label="Ngày tạo" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} onChange={(d) => { if (!editingId && d) void loadNextCode(d.format("YYYY-MM-DD")); }} /></Form.Item></Col>
            {kind === "DISPATCH" && (
              <Col xs={24} md={8}>
                <Form.Item name="dispatchType" label="Loại xuất">
                  <Select onChange={(val) => form.setFieldsValue({ dispatchType: val })}>
                    <Select.Option value="HUY">Hủy thuốc</Select.Option>
                    <Select.Option value="TRA_NHA_CUNG_CAP">Trả nhà cung cấp</Select.Option>
                  </Select>
                </Form.Item>
              </Col>
            )}
          </Row>
          
          <Row gutter={16}>
            {kind === "DISPATCH" && (
              <Form.Item noStyle shouldUpdate={(prev, curr) => prev.dispatchType !== curr.dispatchType}>
                {({ getFieldValue }) => getFieldValue("dispatchType") === "TRA_NHA_CUNG_CAP" ? (
                  <Col xs={24} md={12}><Form.Item name="supplier" label="Nhà cung cấp" rules={[{ required: true, message: "Chọn nhà cung cấp." }]} extra="Chọn từ danh mục; gõ tên mới để thêm nhanh khi lưu phiếu.">
                    <Select
                      showSearch={{ optionFilterProp: "label", onSearch: setSupplierSearch }}
                      placeholder="Chọn nhà cung cấp"
                      options={[
                        ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name })),
                        ...(() => {
                          const typed = supplierSearch.trim();
                          const current: string | undefined = form.getFieldValue("supplier");
                          const values = [typed && !suppliers.some((supplier) => supplier.name.toLocaleLowerCase("vi") === typed.toLocaleLowerCase("vi")) ? typed : "", current?.startsWith(NEW_SUPPLIER) ? current.slice(NEW_SUPPLIER.length) : ""].filter((name, index, all) => name && all.indexOf(name) === index);
                          return values.map((name) => ({ value: `${NEW_SUPPLIER}${name}`, label: `+ Thêm "${name}"` }));
                        })(),
                      ]}
                    />
                  </Form.Item></Col>
                ) : null}
              </Form.Item>
            )}
            <Col xs={24} md={kind === "DISPATCH" ? 12 : 24}><Form.Item name="reason" label="Lý do" rules={[{ required: true }]}><TextArea rows={2} maxLength={2000} /></Form.Item></Col>
          </Row>

          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 18 }}>
            <SectionAnchor nav={nav} id="detail" title={`Chi tiết ${kind === "COUNT" ? "tồn kho" : "thuốc"}`} style={{ flex: 1, margin: 0 }} />
            <Space>
            {kind === "TRANSFER" && (
              <Form.Item name="destinationId" noStyle>
                <Select placeholder="Chọn vị trí đích" style={{ width: 320 }} showSearch={{ optionFilterProp: "label" }} options={locationSelectOptions(locations)} onChange={(val) => {
                  setDestinationId(val);
                  setDraftLines((current) => current.map((line) => ({ ...line, destinationLocationId: val || undefined, destinationLocation: locations.find((l) => l.id === val) })));
                }}>
                </Select>
              </Form.Item>
            )}
            <Button onClick={openDetailPicker} icon={<PlusOutlined />}>Thêm thuốc</Button>
          </Space>
          </div>
          <div style={{ marginTop: 8 }}>
            {draftLines.length ? (
              <ClinicTable
                dataSource={draftLines} rowKey="id" size="small" pagination={false} locale={{ emptyText: "Chưa có thuốc trong phiếu" }} scroll={{ x: 800 }}
                columns={[
                  { title: "Thuốc", render: (_: unknown, r: DocumentLine) => <div className="cell-stack"><Text strong>{r.medicine.name}</Text><Text type="secondary" style={{ fontSize: 12 }}>Cái</Text></div>, width: 200 },
                  { title: "Lô / vị trí", render: (_: unknown, r: DocumentLine) => `${r.lot.lotNumber} · ${r.location?.code ?? r.sourceLocation?.code ?? "—"}`, width: 200 },
                  { title: kind === "COUNT" ? "Số thực tế" : "Số lượng", width: 120, render: (_: unknown, r: DocumentLine, i: number) => <InputNumber min={kind === "COUNT" ? 0 : 1} step={1} value={(kind === "COUNT" ? r.actualQty ?? 0 : r.quantity) as unknown as number} onChange={(val) => updateLine(i, Number(val || 0))} style={{ width: "100%" }} /> },
                  { title: "Thao tác", width: 80, align: "center", render: (_: unknown, r: DocumentLine, i: number) => <Button type="text" danger icon={<DeleteOutlined />} onClick={() => removeLine(i)} aria-label={`Xóa thuốc ${r.medicine.name}`} /> }
                ]}
                footer={kind === "COUNT" ? () => (
                  <Space orientation="vertical" style={{ width: "100%" }}>
                    <Text strong>Preview chênh lệch</Text>
                    {draftLines.map((line) => <Text key={line.id} style={{ display: "block" }}>{line.medicine.name}: {formatNumber((line.actualQty ?? 0) - (line.expectedQty ?? 0))}</Text>)}
                  </Space>
                ) : undefined}
              />
            ) : <p className="document-empty-lines">Chưa có thuốc. Bấm &quot;Thêm thuốc&quot; để chọn từ tồn theo vị trí.</p>}
          </div>
        </Form>
        </SectionScroll>
      </Modal>}
      <VoidReasonModal open={voidTarget !== null} title={voidTarget ? `Hủy phiếu ${voidTarget.code} đã xác nhận?` : ""} description={kind === "TRANSFER" ? "Hàng sẽ được chuyển ngược về vị trí nguồn. Không hủy được nếu hàng ở vị trí đích đã bán, chuyển hoặc xuất tiếp." : "Hàng đã xuất sẽ được nhập lại đúng vị trí và lô cũ."} onCancel={() => setVoidTarget(null)} onSubmit={voidConfirmed} />

      {detailPickerOpen && <DetailPicker route={route} stockOptions={stockOptions} selectedIds={selectedStockIds} search={detailSearch} onSearchChange={setDetailSearch} onToggle={(id) => setSelectedStockIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])} onConfirm={confirmDetailPicker} onClose={() => setDetailPickerOpen(false)} />}
    </div>
  );
}
