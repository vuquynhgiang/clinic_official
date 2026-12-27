"use client";

import { locationLabel, locationSelectOptions, type LocationOption } from "@/shared/location-option";
import { fillRemaining, groupByLocation, isFullyAllocated, maxAt, remainingQty, setAllocation, withLineQuantity, type Allocation } from "./receipt-allocations";
import { defaultEntry, hasBaseUnitChoice, smallUnitOf, switchEntryUnit, toStored, type Entry } from "./receipt-entry-unit";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { generateUUID } from "@/app/uuid";
import {
  Alert, Button, Card, Checkbox, DatePicker, Flex, Form, Input, InputNumber, Modal, Popover, Segmented, Select, Space, Tag, Tooltip, Typography
} from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { useHydrated } from "@/app/components/use-hydrated";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { AppstoreOutlined, ControlOutlined, EnvironmentOutlined, PaperClipOutlined, PlusOutlined, ScanOutlined, SearchOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, StopOutlined, UploadOutlined } from "@ant-design/icons";
import { VoidReasonModal } from "../void-reason-modal";
import { DocumentImportDialog } from "@/app/components/document-import-dialog";
import { useTableColumns } from "@/app/table-preferences";
import dayjs from "dayjs";
import { useConfirm } from "@/app/confirm";
import { useRouter } from "next/navigation";

const { Text } = Typography;

type Option = { id: string; name?: string; code?: string; level?: number; unitBase?: string; conversionUnit?: number; prescribingUnit?: string | null; purchasePrice?: number; price?: number };
/** Đơn vị tính của dòng nhập: số lượng tính theo đơn vị nhỏ nhất (đơn vị kê đơn, mặc định Cái). */
const unitOf = (medicine?: Option) => smallUnitOf(medicine);

/** Cột bảng dòng thuốc (kéo thả đổi vị trí, kéo mép đổi độ rộng) và bảng danh sách phiếu (sắp xếp, đổi độ rộng, ẩn hiện). */
const LINE_COLUMN_KEYS = ["medicine", "quantity", "unit", "lot", "expiry", "price", "amount"] as const;
type LineColumnKey = (typeof LINE_COLUMN_KEYS)[number];
const LINE_LABEL: Record<LineColumnKey, string> = { medicine: "Thuốc", quantity: "Số lượng", unit: "Đơn vị tính", lot: "Số lô", expiry: "Hạn dùng", price: "Đơn giá", amount: "Trị giá" };
const LINE_WIDTH: Record<LineColumnKey, number> = { medicine: 190, quantity: 100, unit: 110, lot: 110, expiry: 140, price: 110, amount: 110 };
const LIST_COLUMN_KEYS = ["receiptCode", "receiptDate", "supplier", "location", "notes", "createdBy", "updatedBy", "status", "actions"] as const;
type ListColumnKey = (typeof LIST_COLUMN_KEYS)[number];
const LIST_LABEL: Record<ListColumnKey, string> = { receiptCode: "Mã phiếu", receiptDate: "Ngày nhập", supplier: "Nhà cung cấp", location: "Vị trí", notes: "Ghi chú", createdBy: "Người tạo", updatedBy: "Cập nhật gần nhất", status: "Trạng thái", actions: "Thao tác" };
const LIST_WIDTH: Record<ListColumnKey, number> = { receiptCode: 150, receiptDate: 120, supplier: 170, location: 190, notes: 160, createdBy: 150, updatedBy: 160, status: 120, actions: 120 };
/** Cột danh sách → trường sắp xếp phía server. */
const LIST_SORT_FIELD: Partial<Record<ListColumnKey, string>> = { receiptCode: "receiptCode", receiptDate: "receiptDate", status: "status", createdBy: "createdAt", updatedBy: "updatedAt" };
type Supplier = { id: string; name: string; taxCode: string | null; phone: string | null; address: string | null };
type Trace = { createdBy: string | null; createdAt: string | null; updatedBy: string | null; updatedAt: string | null };
const dateTime = (iso: string | null) => iso ? new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "";
const traceText = (who: string | null, at: string | null) => who || at ? <span className="cell-stack"><span>{who ?? "—"}</span><Text type="secondary" style={{ fontSize: 12 }}>{dateTime(at)}</Text></span> : "—";
/** quantity/purchasePrice: theo đơn vị nhỏ nhất (giá trị được lưu); entry*: ô người dùng gõ, có thể theo đơn vị cơ sở (xem receipt-entry-unit.ts). */
type ReceiptLine = Entry & { medicineId: string; lotNumber: string; expiredDate: string; quantity: string; purchasePrice: string; allocations: Allocation[] };
type ReceiptItem = { id: string; receiptCode: string; receiptDate: string; notes?: string | null; status: "DRAFT" | "CONFIRMED" | "CLOSED" | "CANCELLED"; voidReason?: string | null; voidedAt?: string | null; attachments?: Array<{ id: string; fileName: string }>; supplier: { id: string; name: string } | null; trace: Trace; lines: Array<{ id: string; medicineId: string; lotNumber: string; expiredDate: string; quantity: number; purchasePrice: number; medicine: { name: string; unitBase: string; prescribingUnit?: string | null }; allocations: Array<{ id: string; locationId: string; quantity: number; location: { id: string; code: string } }> }> };

function lotNumberForDate(value: string) { const [year, month, day] = value.split("-"); return `${day ?? ""}${month ?? ""}${year ?? ""}`; }
function dateForInput(value: string) { return value.slice(0, 10); }
function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
export function toggleExpandedReceipt(currentId: string | null, nextId: string) { return currentId === nextId ? null : nextId; }
/** Phần được lưu của dòng (theo đơn vị nhỏ nhất); ô nhập entry* chỉ dùng trên giao diện. */
const storedLine = ({ medicineId, lotNumber, expiredDate, quantity, purchasePrice, allocations }: ReceiptLine) => ({ medicineId, lotNumber, expiredDate, quantity, purchasePrice, allocations });

// Dòng mới: thuốc có quy đổi > 1 mặc định nhập theo đơn vị cơ sở (vd Hộp, như hóa đơn) với giá mua của danh mục (cũng theo đơn vị cơ sở);
// giá trị lưu (quantity, purchasePrice) luôn quy về đơn vị nhỏ nhất.
function defaultLine(medicine?: Option, locationId?: string): ReceiptLine {
  const entry = defaultEntry(medicine);
  const stored = toStored(entry, medicine?.conversionUnit);
  return { ...entry, medicineId: medicine?.id ?? "", lotNumber: "", expiredDate: "", quantity: String(stored.quantity), purchasePrice: String(stored.purchasePrice), allocations: locationId ? [{ locationId, quantity: stored.quantity }] : [] };
}

/** Tóm tắt vị trí của một phiếu cho cột danh sách: mã vị trí duy nhất, hoặc "n vị trí" khi nhiều. */
function locationSummary(item: ReceiptItem): string {
  const codes = [...new Set(item.lines.flatMap((line) => line.allocations.map((allocation) => allocation.location.code)))];
  if (codes.length === 0) return "Chưa chia";
  return codes.length <= 2 ? codes.join(", ") : `${codes.length} vị trí`;
}

/** Chia số lượng của một dòng vào các vị trí: danh sách (vị trí + số lượng), thêm/bỏ vị trí; thiếu thì báo phần chưa chia. */
function AllocationEditor({ line, locations, onChange }: { line: ReceiptLine; locations: LocationOption[]; onChange: (allocations: Allocation[]) => void }) {
  const used = new Set(line.allocations.map((item) => item.locationId));
  const remaining = remainingQty(line);
  return (
    <div style={{ display: "grid", gap: 6, maxWidth: 640 }}>
      {line.allocations.map((item) => (
        <Flex key={item.locationId} gap={8} align="center">
          <Select variant="underlined" style={{ flex: 1, minWidth: 260 }} value={item.locationId} showSearch={{ optionFilterProp: "label" }} aria-label="Vị trí nhập" options={locationSelectOptions(locations, (location) => location.id !== item.locationId && used.has(location.id))}
            onChange={(next) => onChange(line.allocations.map((entry) => entry.locationId === item.locationId ? { ...entry, locationId: next } : entry))} />
          <InputNumber variant="underlined" min={1} max={maxAt(line, item.locationId)} precision={0} value={item.quantity} style={{ width: 110 }} aria-label="Số lượng tại vị trí" onChange={(value) => onChange(setAllocation(line.allocations, item.locationId, Number(value) || 0))} />
          <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ vị trí" onClick={() => onChange(line.allocations.filter((entry) => entry.locationId !== item.locationId))} />
        </Flex>
      ))}
      <Flex gap={8} align="center" wrap>
        <Select variant="underlined" style={{ width: 320 }} placeholder="Thêm vị trí" value={null} disabled={remaining <= 0} showSearch={{ optionFilterProp: "label" }} aria-label="Thêm vị trí" options={locationSelectOptions(locations, (location) => used.has(location.id))}
          onChange={(locationId) => { if (locationId) onChange([...line.allocations, { locationId, quantity: remaining }]); }} />
        <Text type="secondary" style={{ fontSize: 12 }}>{remaining > 0 ? `Còn ${remaining} chưa chia vào vị trí nào` : "Đã chia đủ số lượng"}</Text>
      </Flex>
    </div>
  );
}

/** View "theo vị trí": gom các dòng theo vị trí nhận hàng; thêm thuốc vào vị trí, đổi số lượng hoặc bỏ. Cùng dữ liệu với view theo thuốc. */
function LocationView({ lines, locations, medicines, extraLocationIds, onExtraChange, onLineAllocations }: { lines: ReceiptLine[]; locations: LocationOption[]; medicines: Option[]; extraLocationIds: string[]; onExtraChange: (ids: string[]) => void; onLineAllocations: (lineIndex: number, allocations: Allocation[]) => void }) {
  const groups = groupByLocation(lines);
  const ids = [...groups.keys(), ...extraLocationIds.filter((id) => !groups.has(id))];
  const optionOf = (id: string) => locations.find((location) => location.id === id);
  const nameOf = (line: ReceiptLine) => `${medicines.find((item) => item.id === line.medicineId)?.name ?? "—"}${line.lotNumber ? ` · lô ${line.lotNumber}` : ""}`;
  const pending = lines.map((line, index) => ({ line, index, remaining: remainingQty(line) })).filter((entry) => entry.remaining > 0);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {ids.length === 0 && <Text type="secondary">Chưa có thuốc nào được xếp vào vị trí. Chọn vị trí bên dưới để bắt đầu.</Text>}
      {ids.map((locationId) => {
        const entries = groups.get(locationId) ?? [];
        const total = entries.reduce((sum, entry) => sum + entry.quantity, 0);
        const location = optionOf(locationId);
        const addable = pending.filter((entry) => !entries.some((item) => item.lineIndex === entry.index));
        return (
          <Card key={locationId} size="small" title={<Text strong>{location ? locationLabel(location) : "Vị trí"}</Text>} extra={<Text type="secondary">{total} sản phẩm</Text>}>
            <ClinicTable<{ lineIndex: number; quantity: number }>
              dataSource={entries} rowKey="lineIndex" size="small" pagination={false} locale={{ emptyText: "Chưa có thuốc tại vị trí này" }} scroll={{ x: 520 }}
              columns={[
                { title: "Thuốc", render: (_: unknown, entry) => nameOf(lines[entry.lineIndex]!) },
                { title: "Số lượng", width: 130, render: (_: unknown, entry) => <InputNumber variant="underlined" min={1} max={maxAt(lines[entry.lineIndex]!, locationId)} precision={0} value={entry.quantity} style={{ width: 100 }} aria-label={`Số lượng tại vị trí, ${nameOf(lines[entry.lineIndex]!)}`} onChange={(value) => onLineAllocations(entry.lineIndex, setAllocation(lines[entry.lineIndex]!.allocations, locationId, Number(value) || 0))} /> },
                { title: "Chưa chia", width: 100, align: "right" as const, render: (_: unknown, entry) => remainingQty(lines[entry.lineIndex]!) || "—" },
                { title: "", width: 50, align: "center" as const, render: (_: unknown, entry) => <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ khỏi vị trí" onClick={() => onLineAllocations(entry.lineIndex, setAllocation(lines[entry.lineIndex]!.allocations, locationId, 0))} /> },
              ]}
            />
            <Select variant="underlined" style={{ width: 360, marginTop: 8 }} placeholder="Thêm thuốc vào vị trí này" value={null} disabled={addable.length === 0} showSearch={{ optionFilterProp: "label" }} aria-label="Thêm thuốc vào vị trí này"
              options={addable.map((entry) => ({ value: entry.index, label: `${nameOf(entry.line)} (còn ${entry.remaining})` }))}
              onChange={(index) => { if (index !== null && index !== undefined) onLineAllocations(index, setAllocation(lines[index]!.allocations, locationId, remainingQty(lines[index]!))); }} />
          </Card>
        );
      })}
      <Select variant="underlined" style={{ width: 360 }} placeholder="Thêm vị trí" value={null} showSearch={{ optionFilterProp: "label" }} aria-label="Thêm vị trí" options={locationSelectOptions(locations, (location) => ids.includes(location.id))} onChange={(id) => { if (id) onExtraChange([...extraLocationIds, id]); }} />
      {pending.length > 0 && <Text type="secondary" style={{ fontSize: 12 }}>Chưa chia vị trí: {pending.map((entry) => `${nameOf(entry.line)} (${entry.remaining})`).join("; ")}.</Text>}
    </div>
  );
}

export function ReceiptManagement({ locations, medicines, suppliers: initialSuppliers }: { locations: LocationOption[]; medicines: Option[]; suppliers: Supplier[] }) {
  const nav = useSectionNav(["info", "detail"]);
  const can = useCan();
  const [excelOpen, setExcelOpen] = useState(false);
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
  const [voidTarget, setVoidTarget] = useState<ReceiptItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<readonly React.Key[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"medicine" | "location">("medicine");
  // Vị trí mặc định cho dòng mới thêm; view theo vị trí còn có thể mở thêm vị trí trống để chọn thuốc vào.
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialSuppliers);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [supplierSaving, setSupplierSaving] = useState(false);
  const [supplierError, setSupplierError] = useState("");
  const [supplierForm] = Form.useForm<{ name: string; taxCode?: string; phone?: string; address?: string }>();
  const [sort, setSort] = useState<{ field: string; dir: "asc" | "desc" } | null>(null);
  const sortRef = useRef<{ field: string; dir: "asc" | "desc" } | null>(null);
  const lineColumns = useTableColumns<LineColumnKey>("thclinic.receipt-lines", LINE_COLUMN_KEYS, LINE_WIDTH);
  const listColumnPrefs = useTableColumns<ListColumnKey>("thclinic.receipts", LIST_COLUMN_KEYS, LIST_WIDTH);
  const [extraLocationIds, setExtraLocationIds] = useState<string[]>([]);
  const [lineOpen, setLineOpen] = useState<Record<string, boolean>>({});
  const hydrated = useHydrated();

  const [form] = Form.useForm();
  // Vị trí nhập mặc định (không bắt buộc): thuốc mới thêm tự xếp vào đây; có thể bỏ trống rồi chia vị trí sau.
  const defaultLocationId = (Form.useWatch("defaultLocationId", form) as string | undefined) ?? "";
  const confirm = useConfirm();
  const router = useRouter();

  const load = useCallback(async (targetPage: number, searchValue: string, targetSort = sortRef.current) => {
    setLoading(true);
    const query = new URLSearchParams({ page: String(targetPage), pageSize: "10" });
    if (searchValue.trim()) query.set("search", searchValue.trim());
    if (statusesRef.current.length > 0) query.set("status", statusesRef.current.join(","));
    if (targetSort) { query.set("sort", targetSort.field); query.set("dir", targetSort.dir); }
    const result = await apiFetch<{ items?: ReceiptItem[]; page?: number; total?: number }>(`/api/inventory/receipts?${query.toString()}`);
    setLoading(false);
    if (!result.ok) { setListError(apiErrorMessage(result, "Không thể tải danh sách phiếu nhập kho.")); return; }
    setListError(""); setItems(result.data.items ?? []); setPage(result.data.page ?? targetPage); setTotal(result.data.total ?? 0);
  }, []);

  // Thanh tìm kiếm chung (icon cạnh chuông): từ khóa mã phiếu/vị trí/thuốc + lọc trạng thái phiếu.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã phiếu, vị trí, thuốc",
    groups: [{ key: "status", options: [{ value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Đã xác nhận" }, { value: "CLOSED", label: "Đã đóng" }, { value: "CANCELLED", label: "Đã hủy" }] }],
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
    setEditingId(null); setError(""); setLines([]); setSelectedLineIndexes([]); setView("medicine"); setExtraLocationIds([]); setLineOpen({});
    form.resetFields(); form.setFieldsValue({ receiptDate: dayjs(clinicToday()), notes: "", supplierId: undefined, defaultLocationId: locations.length === 1 ? locations[0]!.id : undefined });
    void loadNextCode(clinicToday());
    setOpen(true);
  }

  function openEdit(item: ReceiptItem) {
    createKeyRef.current = null; setEditingId(item.id); setError(""); setCode(item.receiptCode);
    // Phiếu đã lưu mở lại theo đơn vị nhỏ nhất (đúng giá trị đã lưu); vẫn đổi sang đơn vị cơ sở được ở từng dòng.
    setLines(item.lines.map((line) => ({ entryUnit: "small" as const, entryQuantity: line.quantity, entryPrice: line.purchasePrice, medicineId: line.medicineId, lotNumber: line.lotNumber, expiredDate: dateForInput(line.expiredDate), quantity: String(line.quantity), purchasePrice: String(line.purchasePrice), allocations: line.allocations.map((allocation) => ({ locationId: allocation.locationId, quantity: allocation.quantity })) })));
    setSelectedLineIndexes([]); setView("medicine"); setExtraLocationIds([]); setLineOpen({});
    form.setFieldsValue({ receiptDate: dayjs(item.receiptDate), notes: item.notes ?? "", supplierId: item.supplier?.id, defaultLocationId: undefined });
    setOpen(true);
  }

  function updateLine(index: number, changes: Partial<ReceiptLine>) { setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...changes } : line)); }
  /** Đổi ô nhập (số lượng, giá, đơn vị) rồi quy về đơn vị nhỏ nhất; chia lại vị trí theo số lượng mới. */
  function setEntry(index: number, change: (line: ReceiptLine, conversion: number | undefined) => Entry) {
    setLines((current) => current.map((line, lineIndex) => {
      if (lineIndex !== index) return line;
      const conversion = medicines.find((item) => item.id === line.medicineId)?.conversionUnit;
      const entry = change(line, conversion);
      const stored = toStored(entry, conversion);
      return withLineQuantity({ ...line, ...entry, purchasePrice: String(stored.purchasePrice) }, Math.max(1, stored.quantity));
    }));
  }
  function setLineAllocations(index: number, allocations: Allocation[]) { updateLine(index, { allocations }); }
  function openPicker() { setSelectedMedicineIds(lines.map((line) => line.medicineId)); setPickerSearch(""); setPickerOpen(true); }
  async function closeCreate() {
    if ((lines.length > 0 || form.isFieldsTouched()) && !await confirm({ title: "Bỏ thay đổi chưa lưu?", content: "Các dữ liệu đang nhập sẽ bị mất.", okText: "Đóng phiếu", cancelText: "Tiếp tục nhập", danger: true })) return;
    setOpen(false);
  }
  function confirmPicker() { setLines(selectedMedicineIds.map((id) => lines.find((line) => line.medicineId === id) ?? defaultLine(medicines.find((medicine) => medicine.id === id), defaultLocationId || undefined))); setSelectedLineIndexes([]); setPickerOpen(false); }
  function removeSelectedLines() { setLines((current) => current.filter((_, index) => !selectedLineIndexes.includes(index))); setSelectedLineIndexes([]); }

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

  /** Hủy phiếu nhập đã xác nhận (D59): server trừ lại tồn bằng điều chỉnh âm; lý do bắt buộc. */
  async function voidReceipt(reason: string) {
    if (!voidTarget) return;
    const result = await apiFetch(`/api/inventory/receipts/${voidTarget.id}/void`, { body: { reason } });
    if (!result.ok) throw new Error(apiErrorMessage(result, "Không thể hủy phiếu nhập kho."));
    setVoidTarget(null);
    await load(page, submittedSearch);
  }

  /** Tạo nhanh nhà cung cấp rồi chọn luôn cho phiếu; trùng tên thì dùng lại nhà cung cấp đã có. */
  async function saveSupplier() {
    const values = await supplierForm.validateFields();
    setSupplierSaving(true); setSupplierError("");
    const result = await apiFetch<{ item: Supplier; existing: boolean }>("/api/inventory/suppliers", { body: { name: values.name, taxCode: values.taxCode ?? "", phone: values.phone ?? "", address: values.address ?? "" } });
    setSupplierSaving(false);
    if (!result.ok) { setSupplierError(apiErrorMessage(result, "Không thể tạo nhà cung cấp.")); return; }
    const created = result.data.item;
    setSuppliers((current) => current.some((item) => item.id === created.id) ? current : [...current, created].sort((a, b) => a.name.localeCompare(b.name, "vi")));
    form.setFieldsValue({ supplierId: created.id });
    setSupplierOpen(false);
  }

  async function submit() {
    if (submitting) return;
    try {
      const values = await form.validateFields();
      if (lines.length === 0) { setError("Phải chọn ít nhất 1 detail thuốc."); return; }
      setSubmitting(true); setError("");
      const payload = {
        receiptDate: values.receiptDate.format("YYYY-MM-DD"),
        notes: values.notes,
        supplierId: values.supplierId ?? null,
        // Chỉ gửi giá trị theo đơn vị nhỏ nhất; ô nhập theo đơn vị cơ sở (entry*) chỉ dùng trên giao diện.
        lines: lines.map(storedLine).map((line) => ({ ...line, allocations: line.allocations.filter((item) => item.locationId && item.quantity > 0), lotNumber: line.lotNumber || lotNumberForDate(values.receiptDate.format("YYYY-MM-DD")), quantity: Number(line.quantity), purchasePrice: Number(line.purchasePrice) }))
      };
      const result = await apiFetch(editingId ? `/api/inventory/receipts/${editingId}` : "/api/inventory/receipts", { method: editingId ? "PATCH" : "POST", body: payload, idempotencyKey: !editingId ? createKeyRef.current ?? undefined : undefined });
      if (!result.ok) { setError(apiErrorMessage(result, "Không thể lưu phiếu nhập kho.")); return; }
      createKeyRef.current = null; setOpen(false); setEditingId(null); await load(editingId ? page : 1, submittedSearch);
    } catch {
      // validation error
    } finally { setSubmitting(false); }
  }

  const filteredMedicines = medicines.filter((medicine) => (medicine.name ?? "").toLocaleLowerCase().includes(pickerSearch.trim().toLocaleLowerCase()));

  /** Ô của bảng dòng thuốc theo khóa cột; ô nhập dùng kiểu gạch dưới chung của hệ thống. */
  const lineCell = (key: LineColumnKey, r: ReceiptLine, i: number): React.ReactNode => {
    const medicine = medicines.find((item) => item.id === r.medicineId);
    if (key === "medicine") return medicine?.name ?? "—";
    if (key === "quantity") return (
      <span className="cell-stack">
        <InputNumber variant="underlined" min={1} precision={0} value={r.entryQuantity} onChange={(val) => setEntry(i, (line) => ({ ...line, entryQuantity: Number(val) || 1 }))} style={{ width: "100%" }} />
        {r.entryUnit === "base" && <Text type="secondary" style={{ fontSize: 11 }}>= {formatVnd(Number(r.quantity))} {unitOf(medicine)}</Text>}
      </span>);
    if (key === "unit") return hasBaseUnitChoice(medicine) && medicine?.unitBase
      ? <Select variant="underlined" size="small" style={{ width: "100%" }} value={r.entryUnit} aria-label={`Đơn vị nhập ${medicine.name ?? ""}`}
          options={[{ value: "base", label: medicine.unitBase }, { value: "small", label: unitOf(medicine) }]}
          onChange={(to: Entry["entryUnit"]) => setEntry(i, (line, conversion) => switchEntryUnit(line, conversion, to))} />
      : unitOf(medicine);
    if (key === "lot") return <Input variant="underlined" value={r.lotNumber || lotNumberForDate(form.getFieldValue("receiptDate")?.format("YYYY-MM-DD") || clinicToday())} onChange={(e) => updateLine(i, { lotNumber: e.target.value })} />;
    if (key === "expiry") return <DatePicker variant="underlined" value={r.expiredDate ? dayjs(r.expiredDate) : null} format="DD/MM/YYYY" placeholder="Chọn hạn" onChange={(d) => updateLine(i, { expiredDate: d ? d.format("YYYY-MM-DD") : "" })} style={{ width: "100%" }} />;
    if (key === "price") {
      const stored = toStored(r, medicine?.conversionUnit);
      return (
        <span className="cell-stack">
          <InputNumber variant="underlined" min={0} step={1000} value={r.entryPrice} onChange={(val) => setEntry(i, (line) => ({ ...line, entryPrice: Number(val) || 0 }))} style={{ width: "100%" }} />
          {r.entryUnit === "base" && <Text type="secondary" style={{ fontSize: 11 }}>{stored.rounded ? "≈ " : "= "}{formatVnd(stored.purchasePrice)} ₫/{unitOf(medicine)}{stored.rounded ? ` · làm tròn, tổng lưu ${formatVnd(stored.storedTotal)} ₫` : ""}</Text>}
        </span>);
    }
    return `${formatVnd((Number(r.quantity) || 0) * (Number(r.purchasePrice) || 0))} ₫`;
  };
  const statusTag = (status: string) => <Tag color={status === "DRAFT" ? "warning" : status === "CONFIRMED" ? "green" : status === "CANCELLED" ? "error" : "default"} style={{ marginInlineEnd: 0 }}>{status === "DRAFT" ? "Nháp" : status === "CONFIRMED" ? "Đã xác nhận" : status === "CANCELLED" ? "Đã hủy" : "Đã đóng"}</Tag>;
  const listRender: Record<ListColumnKey, (r: ReceiptItem) => React.ReactNode> = {
    receiptCode: (r) => <Text strong>{r.receiptCode}</Text>,
    receiptDate: (r) => formatDateOnlyVi(r.receiptDate),
    supplier: (r) => r.supplier?.name ?? <Text type="secondary">—</Text>,
    location: (r) => locationSummary(r),
    notes: (r) => r.notes ?? "",
    createdBy: (r) => traceText(r.trace.createdBy, r.trace.createdAt),
    updatedBy: (r) => traceText(r.trace.updatedBy, r.trace.updatedAt),
    status: (r) => r.voidedAt && r.voidReason ? <div className="cell-stack">{statusTag(r.status)}<Text type="secondary" style={{ fontSize: 12 }}>Hủy sau xác nhận: {r.voidReason}</Text></div> : statusTag(r.status),
    actions: (r) => r.status === "DRAFT" ? (
      <Space>
        <Button type="text" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); openEdit(r); }} title="Sửa phiếu nháp" aria-label={`Sửa phiếu ${r.receiptCode}`} />
        <Button type="text" icon={<CheckOutlined className="receipt-confirm-icon" />} onClick={(e) => { e.stopPropagation(); void finalizeReceipt(r, "CONFIRM"); }} disabled={closingId === r.id} title="Xác nhận" aria-label={`Xác nhận phiếu ${r.receiptCode}`} />
        <Button type="text" danger icon={<CloseOutlined />} onClick={(e) => { e.stopPropagation(); void finalizeReceipt(r, "CLOSE"); }} disabled={closingId === r.id} title="Đóng phiếu" aria-label={`Đóng phiếu ${r.receiptCode}`} />
      </Space>
    ) : r.status === "CONFIRMED" ? (
      <Button type="text" danger icon={<StopOutlined />} onClick={(e) => { e.stopPropagation(); setVoidTarget(r); }} disabled={!can("stock.receive")} title={can("stock.receive") ? "Hủy phiếu đã xác nhận (trừ lại tồn đã nhập)" : READ_ONLY_HINT} aria-label={`Hủy phiếu đã xác nhận ${r.receiptCode}`} />
    ) : <Text type="secondary" style={{ fontSize: 12 }}>Đã khóa</Text>,
  };
  const toggleableListColumns = listColumnPrefs.columns.filter((key) => key !== "actions");
  const listColumnPicker = (
    <Popover trigger="click" placement="bottomRight" content={(
      <div style={{ display: "grid", gap: 8, minWidth: 170 }}>
        {toggleableListColumns.map((key) => <Checkbox key={key} checked={!listColumnPrefs.hidden.includes(key)} disabled={!listColumnPrefs.hidden.includes(key) && toggleableListColumns.length - listColumnPrefs.hidden.length <= 1} onChange={() => listColumnPrefs.toggleColumn(key)}>{LIST_LABEL[key]}</Checkbox>)}
      </div>
    )}>
      <Tooltip title="Cột hiển thị"><button type="button" className="clinic-table-column-picker" aria-label="Chọn cột hiển thị" onClick={(event) => event.stopPropagation()}><ControlOutlined /></button></Tooltip>
    </Popover>
  );
  const listColumns = listColumnPrefs.columns.filter((key) => key === "actions" || !listColumnPrefs.hidden.includes(key)).map((key) => ({
    key,
    title: <span className="clinic-table-header-label">{LIST_LABEL[key]}{key === "actions" && listColumnPicker}<span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${LIST_LABEL[key]}`} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => listColumnPrefs.startResize(event, key)} onKeyDown={(event) => listColumnPrefs.handleResizeKeyDown(event, key)} /></span>,
    width: listColumnPrefs.widths[key],
    align: key === "actions" ? "center" as const : undefined,
    ellipsis: key === "notes",
    ...(LIST_SORT_FIELD[key] ? { sorter: true, sortOrder: sort?.field === LIST_SORT_FIELD[key] ? (sort.dir === "asc" ? "ascend" as const : "descend" as const) : null } : {}),
    render: (_: unknown, r: ReceiptItem) => listRender[key](r),
  }));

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
          { title: "Vị trí", width: 260, render: (_: unknown, line: ReceiptItem["lines"][number]) => line.allocations.length === 0 ? <Text type="secondary">Chưa chia</Text> : line.allocations.map((allocation) => `${allocation.location.code} × ${allocation.quantity}`).join("; ") },
          { title: "Đơn vị", width: 90, render: (_: unknown, line: ReceiptItem["lines"][number]) => line.medicine.prescribingUnit?.trim() || "Cái" },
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
            <Button icon={<UploadOutlined />} onClick={() => setExcelOpen(true)} disabled={!can("stock.receive")} title={can("stock.receive") ? "Tạo phiếu nhập nháp từ file .xlsx hoặc .csv (dùng được cho tồn đầu kỳ)" : READ_ONLY_HINT}>Tạo từ Excel</Button>
            <DocumentImportDialog kind="receipt" open={excelOpen} onClose={() => setExcelOpen(false)} onCreated={() => void load(1, submittedSearch)} />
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
          onChange={(_pagination, _filters, sorter) => {
            const one = Array.isArray(sorter) ? sorter[0] : sorter;
            const field = one?.order ? Object.entries(LIST_SORT_FIELD).find(([key]) => key === one.columnKey)?.[1] : undefined;
            const next = field && one?.order ? { field, dir: one.order === "ascend" ? "asc" as const : "desc" as const } : null;
            sortRef.current = next; setSort(next); void load(1, submittedSearch, next);
          }}
          expandable={{ expandedRowRender, expandedRowKeys: expandedKeys, onExpand: (expanded, record) => setExpandedKeys(expanded ? [record.id] : []) }}
          scroll={{ x: listColumns.reduce((sum, column) => sum + (column.width ?? 0), 0) }}
          onRow={(record) => ({ onClick: () => setExpandedKeys(expandedKeys.includes(record.id) ? [] : [record.id]), style: { cursor: "pointer" } })}
        />
      </div>

      {hydrated && <Modal open={open} title={<ModalTitle icon={editingId ? <EditOutlined /> : <PlusOutlined />}>{editingId ? "Sửa phiếu nhập kho" : "Thêm phiếu nhập kho"}</ModalTitle>} onCancel={closeCreate} onOk={submit} confirmLoading={submitting} okText="Lưu phiếu" width="min(940px, calc(100vw - 32px))" centered destroyOnHidden forceRender>
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <SectionTabs nav={nav} items={[{ key: "info", label: "Thông tin phiếu" }, { key: "detail", label: "Chi tiết thuốc nhập" }]} />
        <SectionScroll nav={nav}>
        <Form form={form} {...STD_FORM_PROPS}>
          <SectionAnchor nav={nav} id="info" title="Thông tin phiếu" first />
          <div className="std-pair">
            <Form.Item label="Mã phiếu"><Input value={code} disabled placeholder={editingId ? "" : "Hệ thống tự cấp"} /></Form.Item>
            <Form.Item name="receiptDate" label="Ngày nhập kho" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} onChange={(d) => { if (!editingId && d) void loadNextCode(d.format("YYYY-MM-DD")); }} /></Form.Item>
          </div>
          <Form.Item name="supplierId" label="Nhà cung cấp">
            <Select
              allowClear placeholder="Chọn nhà cung cấp" showSearch={{ optionFilterProp: "label" }} open={supplierDropdownOpen} onOpenChange={setSupplierDropdownOpen}
              options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.taxCode ? `${supplier.name} · MST ${supplier.taxCode}` : supplier.name }))}
              popupRender={(menu) => (
                <>
                  {menu}
                  <div style={{ borderTop: "1px solid var(--line)", padding: "6px 12px" }}>
                    <a role="button" onClick={() => { setSupplierDropdownOpen(false); setSupplierError(""); supplierForm.resetFields(); setSupplierOpen(true); }}>+ Thêm mới</a>
                  </div>
                </>
              )}
            />
          </Form.Item>
          <Form.Item name="defaultLocationId" label="Vị trí nhập mặc định">
            <Select allowClear placeholder="Chọn vị trí" showSearch={{ optionFilterProp: "label" }} options={locationSelectOptions(locations)} />
          </Form.Item>
          <Form.Item name="notes" label="Ghi chú nhập"><Input placeholder="Nhập ghi chú nếu có" /></Form.Item>
        </Form>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginTop: 18 }}>
          <SectionAnchor nav={nav} id="detail" title="Chi tiết thuốc nhập" style={{ flex: 1, margin: 0 }} />
          <Space wrap>
            {defaultLocationId && lines.some((line) => remainingQty(line) > 0) && <Button onClick={() => setLines((current) => fillRemaining(current, defaultLocationId))}>Xếp phần chưa chia vào vị trí mặc định</Button>}
            <Segmented value={view} onChange={(value) => setView(value as "medicine" | "location")} options={[{ value: "medicine", icon: <Tooltip title="Xem theo thuốc"><AppstoreOutlined aria-label="Xem theo thuốc" /></Tooltip> }, { value: "location", icon: <Tooltip title="Xem theo vị trí"><EnvironmentOutlined aria-label="Xem theo vị trí" /></Tooltip> }]} />
            {view === "medicine" && selectedLineIndexes.length > 0 && <Button danger onClick={removeSelectedLines} icon={<DeleteOutlined />}>Xóa thuốc</Button>}
            <Button onClick={openPicker} icon={<PlusOutlined />}>Thêm thuốc</Button>
          </Space>
        </div>
        <div className="std-form" style={{ marginTop: 6 }}>
          {view === "medicine" ? (
            <ClinicTable
              dataSource={lines} rowKey="medicineId" size="small" pagination={false} locale={{ emptyText: "Chưa có thuốc trong phiếu nhập" }} scroll={{ x: lineColumns.columns.reduce((sum, key) => sum + lineColumns.widths[key], 0) + 90 }}
              rowSelection={{ selectedRowKeys: selectedLineIndexes.map((index) => lines[index]?.medicineId).filter(Boolean), onChange: (selectedRowKeys) => setSelectedLineIndexes((selectedRowKeys as string[]).map((medicineId) => lines.findIndex((line) => line.medicineId === medicineId)).filter((index) => index >= 0)) }}
              expandable={{
                expandedRowKeys: lines.filter((line) => lineOpen[line.medicineId] ?? !isFullyAllocated(line)).map((line) => line.medicineId),
                onExpand: (expanded, record) => setLineOpen((current) => ({ ...current, [record.medicineId]: expanded })),
                expandedRowRender: (record: ReceiptLine) => <AllocationEditor line={record} locations={locations} onChange={(allocations) => setLineAllocations(lines.indexOf(record), allocations)} />,
              }}
              columns={lineColumns.columns.map((key) => ({
                key,
                title: <span className="clinic-table-header-label">{LINE_LABEL[key]}<span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${LINE_LABEL[key]}`} onPointerDown={(event) => lineColumns.startResize(event, key)} onKeyDown={(event) => lineColumns.handleResizeKeyDown(event, key)} /></span>,
                width: lineColumns.widths[key],
                align: key === "amount" ? "right" as const : undefined,
                onHeaderCell: () => ({ draggable: true, title: "Kéo để đổi vị trí cột", onDragStart: (event: React.DragEvent<HTMLTableCellElement>) => lineColumns.startDrag(event, key), onDragOver: (event: React.DragEvent<HTMLTableCellElement>) => event.preventDefault(), onDrop: () => lineColumns.moveColumn(key), onDragEnd: lineColumns.endDrag }),
                render: (_: unknown, r: ReceiptLine) => lineCell(key, r, lines.indexOf(r)),
              }))}
            />
          ) : (
            <LocationView lines={lines} locations={locations} medicines={medicines} extraLocationIds={extraLocationIds} onExtraChange={setExtraLocationIds} onLineAllocations={setLineAllocations} />
          )}
          <Flex justify="space-between" align="center" style={{ marginTop: 8 }} gap={12} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>{lines.some((line) => !isFullyAllocated(line)) ? `${lines.filter((line) => !isFullyAllocated(line)).length} dòng chưa chia đủ vị trí. Lưu nháp được, nhưng phải chia đủ mới xác nhận nhập kho.` : lines.length > 0 ? "Mọi dòng đã chia đủ vị trí." : ""}</Text>
            <Text>Tổng trị giá: <Text strong>{formatVnd(lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.purchasePrice) || 0), 0))} ₫</Text></Text>
          </Flex>
        </div>
        </SectionScroll>
      </Modal>}

      {hydrated && <Modal open={supplierOpen} title={<ModalTitle icon={<PlusOutlined />}>Thêm nhà cung cấp</ModalTitle>} onCancel={() => setSupplierOpen(false)} onOk={() => void saveSupplier()} confirmLoading={supplierSaving} okText="Lưu" cancelText="Đóng" width={560} centered destroyOnHidden>
        {supplierError && <Alert type="error" title={supplierError} showIcon style={{ marginBottom: 12 }} />}
        <Form form={supplierForm} {...STD_FORM_PROPS}>
          <Form.Item name="name" label="Tên nhà cung cấp" rules={[{ required: true, message: "Nhập tên nhà cung cấp." }]}><Input maxLength={200} autoFocus /></Form.Item>
          <Form.Item name="taxCode" label="Mã số thuế"><Input maxLength={20} /></Form.Item>
          <Form.Item name="phone" label="Điện thoại"><Input maxLength={30} /></Form.Item>
          <Form.Item name="address" label="Địa chỉ"><Input maxLength={500} /></Form.Item>
        </Form>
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
      <VoidReasonModal open={voidTarget !== null} title={voidTarget ? `Hủy phiếu nhập ${voidTarget.receiptCode} đã xác nhận?` : ""} description="Tồn đã nhập theo phiếu sẽ bị trừ lại đúng vị trí và lô. Không hủy được nếu một phần hàng đã bán, chuyển hoặc xuất tiếp." onCancel={() => setVoidTarget(null)} onSubmit={voidReceipt} />
    </div>
  );
}
