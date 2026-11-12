"use client";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { MEDICINE_BASE_UNIT_LABELS, type MedicineBaseUnitLabel } from "@/shared/medicine-units";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dayjs from "dayjs";
import { Alert, Button, DatePicker, Flex, Form, Input, InputNumber, Modal, Popconfirm, Select, Table, Tag, Tooltip, Typography } from "antd";
import { CheckCircleFilled, CloseCircleFilled, DeleteOutlined, PlusOutlined, WarningFilled } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";
import type { DispatchDraftLine, DraftMedicineOption, DraftView, ReceiptDraftLine } from "@/server/assistant/domain/draft-types";

const { Text } = Typography;
const Req = ({ children }: { children: string }) => <span>{children} <span style={{ color: "var(--danger)" }}>*</span></span>;
const SAVE_DELAY_MS = 600;
const DATE_FORMAT = "DD/MM/YYYY";

type LinePatch = Record<string, unknown>;
type Pending = { header: Record<string, unknown>; lines: Map<string, LinePatch>; removeKeys: Set<string> };
const emptyPending = (): Pending => ({ header: {}, lines: new Map(), removeKeys: new Set() });

async function readError(response: Response, fallback: string): Promise<string> {
  try { return ((await response.json()) as { error?: { message?: string } }).error?.message ?? fallback; } catch { return fallback; }
}

/**
 * Thẻ phiếu nháp do trợ lý tạo. Sửa dòng được lưu tự động (debounce) về server; nút Xác nhận là đường duy nhất ghi vào kho,
 * server kiểm lại toàn bộ dữ liệu và tồn kho ở bước này nên số liệu hiển thị ở đây chỉ để người dùng xem và sửa.
 */
export function DraftCard({ draft: initial }: { draft: DraftView }) {
  const [draft, setDraft] = useState<DraftView>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "confirm" | "cancel">("");
  const pending = useRef<Pending>(emptyPending());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const identityKeys = useRef<Set<string>>(new Set()); // dòng vừa đổi thuốc/lô: lấy lại tên, mã vạch, lô từ server sau khi lưu
  const [attempted, setAttempted] = useState(false); // đã bấm Xác nhận khi còn thiếu trường bắt buộc: hiện viền đỏ ở trường còn thiếu
  const [creatingFor, setCreatingFor] = useState<ReceiptDraftLine | null>(null);
  const confirmKey = useRef(crypto.randomUUID()); // cùng một khóa cho mọi lần bấm Xác nhận của thẻ này: bấm lặp không tạo phiếu thứ hai
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const editable = draft.status === "PENDING_CONFIRMATION";
  const hasIssues = draft.issues.length > 0 || Object.keys(draft.lineIssues).length > 0;

  async function flush(): Promise<boolean> {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const queued = pending.current;
    if (Object.keys(queued.header).length === 0 && queued.lines.size === 0 && queued.removeKeys.size === 0) return true;
    pending.current = emptyPending();
    const identity = new Set(identityKeys.current);
    identityKeys.current.clear();
    setBusy("save");
    try {
      const response = await fetch(`/api/assistant/drafts/${draft.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(Object.keys(queued.header).length > 0 ? { header: queued.header } : {}),
          lines: [...queued.lines.entries()].map(([key, patch]) => ({ key, ...patch })), removeKeys: [...queued.removeKeys],
        }),
      });
      if (!response.ok) throw new Error(await readError(response, "Không thể lưu chỉnh sửa."));
      const saved = ((await response.json()) as { draft: DraftView }).draft;
      // Giữ dữ liệu người dùng đang gõ, chỉ lấy kết quả kiểm tra mới từ server.
      const savedLines = new Map((saved.payload.lines as { key: string }[]).map((line) => [line.key, line as unknown as Record<string, unknown>]));
      const identityFields = saved.kind === "RECEIPT"
        ? ["medicineId", "medicineName", "medicineCode", "rawName", "needsReview", "purchasePrice"]
        : ["medicineId", "medicineName", "medicineCode", "rawName", "locationId", "locationCode", "lotId", "lotNumber"];
      setDraft((current) => ({
        ...current, issues: saved.issues, lineIssues: saved.lineIssues, warnings: saved.warnings, status: saved.status,
        payload: {
          ...current.payload,
          lines: (current.payload.lines as { key: string }[]).map((line) => {
            const fresh = identity.has(line.key) ? savedLines.get(line.key) : undefined;
            return fresh ? { ...line, ...Object.fromEntries(identityFields.map((field) => [field, fresh[field]])) } : line;
          }),
        },
      }) as DraftView);
      if (saved.issues.length === 0 && Object.keys(saved.lineIssues).length === 0) { setError(""); setAttempted(false); }
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể lưu chỉnh sửa.");
      return false;
    } finally { setBusy(""); }
  }

  function schedule() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, SAVE_DELAY_MS);
  }

  function setHeader(patch: Record<string, unknown>) {
    setDraft((current) => ({ ...current, payload: { ...current.payload, ...patch } }) as DraftView);
    Object.assign(pending.current.header, patch);
    schedule();
  }
  function setLine(key: string, patch: LinePatch) {
    setDraft((current) => ({ ...current, payload: { ...current.payload, lines: (current.payload.lines as { key: string }[]).map((line) => (line.key === key ? { ...line, ...patch } : line)) } }) as DraftView);
    pending.current.lines.set(key, { ...(pending.current.lines.get(key) ?? {}), ...patch });
    schedule();
  }
  function removeLine(key: string) {
    setDraft((current) => ({ ...current, payload: { ...current.payload, lines: (current.payload.lines as { key: string }[]).filter((line) => line.key !== key) } }) as DraftView);
    pending.current.removeKeys.add(key);
    pending.current.lines.delete(key);
    schedule();
  }

  /** Đổi thuốc/lô của dòng: lưu ngay (không chờ debounce) để cập nhật tên, mã vạch và kiểm tra lại. */
  function chooseIdentity(key: string, patch: LinePatch) {
    identityKeys.current.add(key);
    setLine(key, patch);
    void flush();
  }

  async function confirm() {
    if (!(await flush())) return;
    setBusy("confirm"); setError("");
    try {
      const response = await fetch(`/api/assistant/drafts/${draft.id}/confirm`, { method: "POST", headers: { "Idempotency-Key": confirmKey.current } });
      if (!response.ok) throw new Error(await readError(response, "Không thể xác nhận phiếu."));
      setDraft(((await response.json()) as { draft: DraftView }).draft);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể xác nhận phiếu."); }
    finally { setBusy(""); }
  }

  async function cancel() {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; pending.current = emptyPending(); }
    setBusy("cancel"); setError("");
    try {
      const response = await fetch(`/api/assistant/drafts/${draft.id}/cancel`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể hủy phiếu."));
      setDraft(((await response.json()) as { draft: DraftView }).draft);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể hủy phiếu."); }
    finally { setBusy(""); }
  }

  const lineNote = (key: string) => (attempted ? draft.lineIssues[key] ?? [] : []).map((message) => <Text key={message} type="danger" style={{ display: "block", fontSize: 12 }}>{message}</Text>);
  const plain = (value: string | number | null | undefined) => <Text style={{ lineHeight: "24px" }}>{value === null || value === undefined || value === "" ? "—" : typeof value === "number" ? new Intl.NumberFormat("vi-VN").format(value) : value}</Text>;
  const bad = (empty: boolean) => (attempted && empty ? ("error" as const) : undefined);
  const title = draft.kind === "RECEIPT" ? "Phiếu nhập kho (nháp)" : draft.payload.dispatchType === "HUY" ? "Phiếu xuất hủy (nháp)" : "Phiếu trả nhà cung cấp (nháp)";

  const codeColumn = <T extends { medicineCode?: string | null }>() => ({ title: "Mã SP", key: "code", width: 130, render: (_: unknown, line: T) => <Text type={line.medicineCode ? undefined : "secondary"} style={{ fontSize: 12, lineHeight: "24px" }}>{line.medicineCode ?? "—"}</Text> });
  const filterOption = (input: string, option?: { label?: unknown; barcode?: string | null }) => `${String(option?.label ?? "")} ${option?.barcode ?? ""}`.toLowerCase().includes(input.trim().toLowerCase());
  // Dòng phụ dưới ô chọn thuốc: biểu tượng trạng thái (cảnh báo = khớp chưa chắc chắn, lỗi = chưa khớp) đứng trước tên đã ghi nhận.
  const rawNameHint = (line: { rawName?: string | null; medicineId: string | null; medicineName: string; needsReview?: boolean }) => {
    const unmatched = !line.medicineId;
    if (!unmatched && !line.needsReview && !(line.rawName && line.rawName !== line.medicineName)) return null;
    const icon = unmatched
      ? <Tooltip title="Chưa khớp thuốc nào trong danh mục"><Text type="danger"><CloseCircleFilled aria-label="Chưa khớp" /></Text></Tooltip>
      : line.needsReview ? <Tooltip title="Khớp chưa chắc chắn, hãy kiểm tra lại"><Text type="warning"><WarningFilled aria-label="Cần kiểm tra" /></Text></Tooltip> : null;
    return <Text type="secondary" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2, fontSize: 12 }}>{icon}<span>Tên ghi nhận: {line.rawName ?? line.medicineName}</span></Text>;
  };

  const medicineOptions = draft.kind === "RECEIPT" ? draft.medicines.map((medicine) => ({ value: medicine.id, label: medicine.name, barcode: medicine.barcode })) : [];
  const stockProducts = draft.kind === "DISPATCH" ? [...new Map(draft.stock.map((item) => [item.medicineId, { value: item.medicineId, label: item.medicineName, barcode: item.barcode }])).values()] : [];

  const receiptColumns = [
    codeColumn<ReceiptDraftLine>(),
    { title: <Req>Thuốc</Req>, key: "name", width: 300, render: (_: unknown, line: ReceiptDraftLine) => (
      <div>
        {!editable ? <Text strong style={{ lineHeight: "24px" }}>{line.medicineName}</Text> : <Flex gap={6} align="center">
          <Select<string> size="small" showSearch={{ filterOption }} style={{ flex: 1, minWidth: 0 }} disabled={!editable} value={line.medicineId ?? undefined} placeholder="Chọn thuốc" status={line.medicineId ? undefined : "error"}
            options={medicineOptions} onChange={(value) => chooseIdentity(line.key, { medicineId: value })} aria-label="Thuốc" />
          {editable && !line.medicineId ? <Tooltip title="Tạo nhanh thuốc mới"><Button size="small" icon={<PlusOutlined />} onClick={() => setCreatingFor(line)} aria-label={`Tạo nhanh thuốc mới cho ${line.rawName ?? line.medicineName}`} /></Tooltip> : null}
        </Flex>}
        {rawNameHint(line)}{lineNote(line.key)}
      </div>
    ) },
    { title: "Lô", key: "lot", width: 120, render: (_: unknown, line: ReceiptDraftLine) => !editable ? plain(line.lotNumber) : <Input size="small" disabled={!editable} value={line.lotNumber} placeholder="Tự động" maxLength={100} onChange={(event) => setLine(line.key, { lotNumber: event.target.value })} aria-label="Số lô" /> },
    { title: <Req>Hạn dùng</Req>, key: "expiry", width: 150, render: (_: unknown, line: ReceiptDraftLine) => !editable ? plain(line.expiryDate ? dayjs(line.expiryDate).format(DATE_FORMAT) : null) : <DatePicker size="small" status={bad(!line.expiryDate)} disabled={!editable} format={DATE_FORMAT} value={line.expiryDate ? dayjs(line.expiryDate) : null} onChange={(value) => setLine(line.key, { expiryDate: value ? value.format("YYYY-MM-DD") : null })} aria-label="Hạn dùng" /> },
    { title: "Đơn vị tính", key: "unit", width: 90, render: () => plain("Cái") },
    { title: <Req>SL</Req>, key: "qty", width: 90, render: (_: unknown, line: ReceiptDraftLine) => !editable ? plain(line.quantity) : <InputNumber size="small" disabled={!editable} min={1} max={100000} precision={0} value={line.quantity} onChange={(value) => value !== null && setLine(line.key, { quantity: value })} aria-label="Số lượng" /> },
    { title: <Req>Đơn giá</Req>, key: "buy", width: 130, render: (_: unknown, line: ReceiptDraftLine) => !editable ? plain(line.purchasePrice) : <InputNumber size="small" status={bad(line.purchasePrice === null)} disabled={!editable} min={0} precision={0} value={line.purchasePrice} onChange={(value) => setLine(line.key, { purchasePrice: value })} aria-label="Đơn giá (giá mua)" /> },
    { title: "Trị giá", key: "amount", width: 130, align: "right" as const, render: (_: unknown, line: ReceiptDraftLine) => plain(line.purchasePrice === null ? null : line.quantity * line.purchasePrice) },
    { title: "", key: "remove", width: 44, render: (_: unknown, line: ReceiptDraftLine) => editable ? <Tooltip title="Xóa dòng"><Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa dòng" onClick={() => removeLine(line.key)} /></Tooltip> : null },
  ];
  const dispatchColumns = [
    codeColumn<DispatchDraftLine>(),
    { title: <Req>Thuốc</Req>, key: "name", width: 280, render: (_: unknown, line: DispatchDraftLine) => (
      <div>
        {!editable ? <Text strong style={{ lineHeight: "24px" }}>{line.medicineName}</Text> : <Select<string> size="small" showSearch={{ filterOption }} style={{ width: "100%" }} value={line.medicineId ?? undefined} placeholder="Chọn thuốc còn tồn" status={line.medicineId ? undefined : "error"}
          options={line.medicineId && !stockProducts.some((item) => item.value === line.medicineId) ? [...stockProducts, { value: line.medicineId, label: line.medicineName, barcode: line.medicineCode ?? null }] : stockProducts}
          onChange={(value) => chooseIdentity(line.key, { medicineId: value })} aria-label="Thuốc" />}
        {rawNameHint(line)}{lineNote(line.key)}
      </div>
    ) },
    { title: <Req>Lô · vị trí</Req>, key: "lot", width: 250, render: (_: unknown, line: DispatchDraftLine) => !editable ? <Text style={{ lineHeight: "24px" }}>{line.lotNumber ? `${line.lotNumber} · ${line.locationCode ?? ""}` : "—"}</Text> : (
      <Select<string> size="small" style={{ width: "100%" }} disabled={!editable || !line.medicineId} placeholder="Chọn lô và vị trí" status={line.medicineId && !line.lotId ? "error" : undefined}
        value={line.lotId && line.locationId ? `${line.lotId}|${line.locationId}` : undefined}
        options={draft.kind === "DISPATCH" ? draft.stock.filter((item) => item.medicineId === line.medicineId).map((item) => ({ value: `${item.lotId}|${item.locationId}`, label: `${item.lotNumber} · ${item.locationCode} (tồn ${item.qtyOnHand})` })) : []}
        onChange={(value) => { const [lotId, locationId] = value.split("|"); chooseIdentity(line.key, { medicineId: line.medicineId, lotId, locationId }); }} aria-label="Lô và vị trí" />
    ) },
    { title: <Req>SL</Req>, key: "qty", width: 90, render: (_: unknown, line: DispatchDraftLine) => !editable ? plain(line.quantity) : <InputNumber size="small" disabled={!editable} min={1} max={100000} precision={0} value={line.quantity} onChange={(value) => value !== null && setLine(line.key, { quantity: value })} aria-label="Số lượng" /> },
    { title: "", key: "remove", width: 44, render: (_: unknown, line: DispatchDraftLine) => editable ? <Tooltip title="Xóa dòng"><Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa dòng" onClick={() => removeLine(line.key)} /></Tooltip> : null },
  ];

  return (
    <div className="assistant-card assistant-draft">
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Text strong className="assistant-card-title">{title}</Text>
        {draft.status === "CONFIRMED" ? <Tag color="success">Đã xác nhận</Tag> : draft.status === "CANCELLED" ? <Tag>Đã hủy</Tag> : draft.status === "EXPIRED" ? <Tag>Hết hạn</Tag> : <Tag color="processing">Chờ xác nhận</Tag>}
      </Flex>

      {draft.kind === "RECEIPT" ? (
        <div className="assistant-minimal-fields assistant-form-rows">
          <div className="assistant-form-row"><Text strong className="assistant-form-label"><Req>Vị trí nhập:</Req></Text>
            <Select size="small" style={{ minWidth: 260 }} status={bad(!draft.payload.locationId)} disabled={!editable} placeholder="Chọn vị trí" value={draft.payload.locationId ?? undefined} options={draft.locations.map((item) => ({ value: item.id, label: item.label }))} onChange={(value) => setHeader({ locationId: value })} showSearch optionFilterProp="label" aria-label="Vị trí nhập" />
          </div>
          <div className="assistant-form-row"><Text strong className="assistant-form-label">Ngày nhập:</Text>
            <DatePicker size="small" disabled={!editable} format={DATE_FORMAT} allowClear={false} value={dayjs(draft.payload.receiptDate)} onChange={(value) => value && setHeader({ receiptDate: value.format("YYYY-MM-DD") })} aria-label="Ngày nhập" />
          </div>
          <div className="assistant-form-row"><Text strong className="assistant-form-label">Ghi chú:</Text>
            <Input size="small" style={{ flex: 1 }} disabled={!editable} value={draft.payload.notes ?? ""} placeholder="Thêm ghi chú (không bắt buộc)" maxLength={500} onChange={(event) => setHeader({ notes: event.target.value })} aria-label="Ghi chú" />
          </div>
        </div>
      ) : (
        <div className="assistant-minimal-fields assistant-form-rows">
          <div className="assistant-form-row"><Text strong className="assistant-form-label">Loại xuất:</Text>
            <Select size="small" style={{ minWidth: 200 }} disabled={!editable} value={draft.payload.dispatchType} options={[{ value: "HUY", label: "Hủy thuốc" }, { value: "TRA_NHA_CUNG_CAP", label: "Trả nhà cung cấp" }]} onChange={(value) => setHeader({ dispatchType: value })} aria-label="Loại xuất" />
          </div>
          {draft.payload.dispatchType === "TRA_NHA_CUNG_CAP" ? (
            <div className="assistant-form-row"><Text strong className="assistant-form-label"><Req>Nhà cung cấp:</Req></Text>
              <Input size="small" style={{ flex: 1 }} status={bad(!draft.payload.supplierName?.trim())} disabled={!editable} value={draft.payload.supplierName ?? ""} maxLength={200} onChange={(event) => setHeader({ supplierName: event.target.value })} aria-label="Nhà cung cấp" />
            </div>
          ) : null}
          <div className="assistant-form-row"><Text strong className="assistant-form-label"><Req>Lý do:</Req></Text>
            <Input size="small" style={{ flex: 1 }} status={bad(!draft.payload.reason.trim())} disabled={!editable} value={draft.payload.reason} placeholder="Nhập lý do xuất kho" maxLength={500} onChange={(event) => setHeader({ reason: event.target.value })} aria-label="Lý do" />
          </div>
        </div>
      )}

      <Table<ReceiptDraftLine & DispatchDraftLine> className="assistant-minimal-table" size="small" pagination={false} style={{ marginTop: 12 }} scroll={{ x: "max-content" }} rowKey="key"
        dataSource={draft.payload.lines as (ReceiptDraftLine & DispatchDraftLine)[]} columns={(draft.kind === "RECEIPT" ? receiptColumns : dispatchColumns) as never} />

      {draft.kind === "RECEIPT" ? <Flex justify="flex-end" style={{ marginTop: 8 }}><Text>Tổng trị giá: <Text strong>{new Intl.NumberFormat("vi-VN").format(draft.payload.lines.reduce((sum, line) => sum + line.quantity * (line.purchasePrice ?? 0), 0))} ₫</Text></Text></Flex> : null}
      {error ? <Alert style={{ marginTop: 12 }} type="error" showIcon message={error} /> : null}

      {draft.status === "CONFIRMED" ? (
        <Flex justify="space-between" align="center" wrap gap={8} style={{ marginTop: 12 }}>
          <Flex align="center" gap={8}>
            <Text type="success"><CheckCircleFilled aria-hidden /></Text>
            <Text>Đã ghi nhận phiếu <Text strong type="success">{draft.documentCode ?? ""}</Text></Text>
          </Flex>
          <Link href={draft.kind === "RECEIPT" ? "/inventory/receipts" : "/inventory/dispatch"}>Xem trong {draft.kind === "RECEIPT" ? "Nhập kho" : "Xuất kho"}</Link>
        </Flex>
      ) : editable ? (
        <Flex justify="flex-end" gap={8} style={{ marginTop: 12 }}>
          <Button danger disabled={busy === "confirm"} loading={busy === "cancel"} onClick={() => void cancel()}>Hủy</Button>
          <Popconfirm title="Ghi nhận phiếu vào kho?" description="Thao tác này cập nhật tồn kho thật." okText="Xác nhận" cancelText="Quay lại" onConfirm={() => void confirm()} disabled={hasIssues || busy !== ""}>
            <Button type="primary" disabled={busy === "cancel"} loading={busy === "confirm" || busy === "save"} onClick={() => { if (hasIssues) { setAttempted(true); setError("Vui lòng điền đủ các trường bắt buộc (*) và chọn thuốc cho mọi dòng."); } }}>Xác nhận</Button>
          </Popconfirm>
        </Flex>
      ) : null}

      <QuickCreateMedicineModal line={creatingFor} onClose={() => setCreatingFor(null)} onCreated={(medicine, key) => {
        setCreatingFor(null);
        setDraft((current) => (current.kind === "RECEIPT" ? { ...current, medicines: [...current.medicines, medicine].sort((a, b) => a.name.localeCompare(b.name, "vi")) } : current));
        chooseIdentity(key, { medicineId: medicine.id });
      }} />
    </div>
  );
}

type NewMedicineValues = { name: string; medicineType: "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế"; unitBase: MedicineBaseUnitLabel; conversionUnit: number; purchasePrice: number };

/** Tạo nhanh thuốc vào danh mục (cùng API và công thức giá với màn OCR nhập kho; không ảnh hưởng tồn kho) để dòng nháp có thuốc. */
function QuickCreateMedicineModal({ line, onClose, onCreated }: { line: ReceiptDraftLine | null; onClose: () => void; onCreated: (medicine: DraftMedicineOption, lineKey: string) => void }) {
  const [form] = Form.useForm<NewMedicineValues>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!line || saving) return;
    const values = await form.validateFields();
    setSaving(true); setError("");
    const conversionUnit = values.unitBase === "Cái" ? 1 : values.conversionUnit;
    const price = Math.round((values.purchasePrice / conversionUnit) * 1.2);
    const result = await apiFetch<{ item: { id: string; name: string; barcode: string | null } }>("/api/medicines", { body: { name: values.name.trim(), medicineType: values.medicineType, unitBase: values.unitBase, conversionUnit, purchasePrice: values.purchasePrice, price, reorderThreshold: 0 } });
    setSaving(false);
    if (!result.ok) { setError(apiErrorMessage(result, "Không thể tạo thuốc mới.")); return; }
    onCreated({ id: result.data.item.id, name: result.data.item.name, barcode: result.data.item.barcode ?? null }, line.key);
  }

  return (
    <Modal open={line !== null} title={<ModalTitle icon={<PlusOutlined />}>Tạo nhanh thuốc mới</ModalTitle>} onCancel={onClose} onOk={() => void save()} okText="Tạo thuốc" confirmLoading={saving} centered destroyOnHidden
      afterOpenChange={(open) => {
        if (!open || !line) return;
        setError("");
        form.setFieldsValue({ name: (line.rawName ?? line.medicineName).replace(/\([^)]*\)/g, "").trim(), medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: 1, purchasePrice: line.purchasePrice ?? 0 });
      }}>
      {error ? <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} /> : null}
      <Form form={form} {...STD_FORM_PROPS}>
        <Form.Item name="name" label="Tên thuốc" rules={[{ required: true, message: "Nhập tên thuốc" }]}><Input maxLength={200} /></Form.Item>
        <>
          <Form.Item name="medicineType" label="Loại"><Select options={["Thuốc uống", "Thuốc tiêm", "Dụng cụ y tế"].map((value) => ({ value }))} /></Form.Item>
          <Form.Item name="unitBase" label="Đơn vị bán"><Select options={MEDICINE_BASE_UNIT_LABELS.map((unit) => ({ value: unit }))} /></Form.Item>
        </>
        <>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.unitBase !== next.unitBase}>{({ getFieldValue }) => (
            <Form.Item name="conversionUnit" label="Số Cái mỗi đơn vị bán" rules={[{ required: true }]}>
              <InputNumber min={1} precision={0} disabled={getFieldValue("unitBase") === "Cái"} style={{ width: "100%" }} />
            </Form.Item>
          )}</Form.Item>
          <Form.Item name="purchasePrice" label="Giá mua / đơn vị bán" rules={[{ required: true }]}><InputNumber min={0} precision={0} style={{ width: "100%" }} /></Form.Item>
        </>
        <Text type="secondary" style={{ fontSize: 12 }}>Giá bán mặc định = giá mua theo Cái + 20%, chỉnh lại ở danh mục thuốc nếu cần.</Text>
      </Form>
    </Modal>
  );
}
