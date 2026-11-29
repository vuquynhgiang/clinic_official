"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AutoComplete, Button, Input, InputNumber, Modal, Select, Space, Tooltip, Typography, type TableColumnsType } from "antd";
import { CloudDownloadOutlined, DeleteOutlined, SearchOutlined } from "@ant-design/icons";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { useTableColumns } from "@/app/table-preferences";
import type { NationalDrugView } from "@/server/medicine/application/national-drug-service";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { MEDICINE_BASE_UNIT_LABELS, SINGLE_BASE_UNIT, type MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { PRESCRIBING_UNIT_SUGGESTIONS, PRESCRIPTION_GROUP_LABEL, PRESCRIPTION_GROUPS } from "@/shared/medicine-national";
import { CONDITION_INFO, STORAGE_CONDITIONS } from "@/shared/storage-rules";

const { Text } = Typography;
const MAX_ROWS = 100;
const MEDICINE_TYPES = ["Thuốc uống", "Thuốc tiêm"] as const;

type Row = {
  drug: NationalDrugView;
  name: string;
  medicineType: (typeof MEDICINE_TYPES)[number];
  unitBase: MedicineBaseUnitLabel;
  conversionUnit: number;
  prescribingUnit: string;
  prescriptionGroup: string;
  storageCondition: string;
  reorderThreshold: number;
  barcode: string;
};
type Created = { id: string; code: string; name: string };
type Page = { items: NationalDrugView[]; total: number };

/** Cột hai bảng: thứ tự cố định (Thuốc và Số đăng ký đứng đầu, cố định bên trái khi cuộn ngang), độ rộng kéo được và nhớ theo trình duyệt. */
const PICK_KEYS = ["drug", "registration", "ingredient", "dosageForm", "packaging", "maker"] as const;
type PickKey = (typeof PICK_KEYS)[number];
const PICK_LABEL: Record<PickKey, string> = { drug: "Thuốc", registration: "Số đăng ký", ingredient: "Hoạt chất", dosageForm: "Dạng bào chế", packaging: "Quy cách", maker: "Sản xuất" };
const PICK_WIDTH: Record<PickKey, number> = { drug: 280, registration: 140, ingredient: 240, dosageForm: 140, packaging: 220, maker: 220 };
const PICK_FIXED: readonly PickKey[] = ["drug", "registration"];

/** Không có cột giá: thuốc thêm hàng loạt lưu giá 0, cập nhật sau trong danh mục hoặc khi nhập kho. */
const EDIT_KEYS = ["name", "registration", "barcode", "medicineType", "unitBase", "conversion", "prescribingUnit", "group", "storage", "reorder", "remove"] as const;
type EditKey = (typeof EDIT_KEYS)[number];
const EDIT_LABEL: Record<EditKey, string> = {
  name: "Tên thuốc", registration: "Số đăng ký", medicineType: "Loại", unitBase: "Đơn vị cơ sở *", conversion: "Quy đổi *",
  prescribingUnit: "Đơn vị kê đơn", group: "Nhóm kê đơn", storage: "Bảo quản", reorder: "Ngưỡng tồn", barcode: "Barcode", remove: "",
};
const EDIT_WIDTH: Record<EditKey, number> = {
  name: 240, registration: 170, medicineType: 130, unitBase: 120, conversion: 90, prescribingUnit: 120, group: 170, storage: 150, reorder: 110, barcode: 150, remove: 48,
};
const EDIT_FIXED: readonly EditKey[] = ["name", "registration", "barcode"];
/** Cột có link "Áp dụng dòng 1 cho tất cả". */
const APPLY_ALL: Partial<Record<EditKey, keyof Row>> = { medicineType: "medicineType", group: "prescriptionGroup", storage: "storageCondition", reorder: "reorderThreshold" };

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

function toRow(drug: NationalDrugView): Row {
  const suggestion = drug.suggestion;
  return {
    drug, name: drug.name, medicineType: drug.medicineType, unitBase: suggestion?.unitBase ?? "Hộp", conversionUnit: suggestion?.conversionUnit ?? 1,
    prescribingUnit: suggestion?.prescribingUnit ?? "", prescriptionGroup: "c", storageCondition: "NORMAL",
    reorderThreshold: 0, barcode: "",
  };
}

/** Lỗi của một dòng phía client (server kiểm tra lại toàn bộ). */
function rowError(row: Row): string | null {
  if (!row.name.trim()) return "Nhập tên thuốc.";
  if (!row.unitBase) return "Chọn đơn vị cơ sở.";
  if (!(row.conversionUnit >= 1)) return "Quy đổi tối thiểu là 1.";
  if (row.unitBase === SINGLE_BASE_UNIT && row.conversionUnit !== 1) return "Đơn vị Cái phải quy đổi bằng 1.";
  return null;
}

/** Tiêu đề cột kéo mép được để đổi độ rộng (dùng chung cơ chế của ClinicTable). */
function resizable<K extends string>(prefs: ReturnType<typeof useTableColumns<K>>, key: K, label: ReactNode, text: string) {
  return (
    <span className="clinic-table-header-label">
      {label}
      <span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${text}`} onPointerDown={(event) => prefs.startResize(event, key)} onKeyDown={(event) => prefs.handleResizeKeyDown(event, key)} />
    </span>
  );
}

/**
 * Thêm hàng loạt từ danh mục thuốc quốc gia.
 * Bước 1: danh sách MỌI thuốc chuẩn mà phòng khám chưa có (phân trang ở server, ô tìm để lọc), tích chọn nhiều, giữ lựa chọn qua các trang và lần tìm.
 * Bước 2: ma trận mỗi dòng một thuốc, cột là trường cần có (điền sẵn từ danh mục quốc gia, gợi ý quy đổi, giá bán tự tính) để sửa.
 * Lưu một lần: tất cả hoặc không gì cả, hệ thống tự cấp mã T000xx cho từng thuốc.
 */
export function NationalDrugBulkModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [step, setStep] = useState<"pick" | "edit" | "done">("pick");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [result, setResult] = useState<Page>({ items: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Map<string, NationalDrugView>>(new Map());
  const [rows, setRows] = useState<Row[]>([]);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Created[]>([]);
  const requestRef = useRef(0);
  // Một khóa cho mỗi nội dung: gửi lại đúng nội dung (mạng chập chờn) thì server trả kết quả cũ; sửa dòng thì đổi khóa.
  const keyRef = useRef(newKey());
  const pickPrefs = useTableColumns<PickKey>("thclinic.national-bulk.pick", PICK_KEYS, PICK_WIDTH);
  const editPrefs = useTableColumns<EditKey>("thclinic.national-bulk.edit", EDIT_KEYS, EDIT_WIDTH);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => { setStep("pick"); setSearch(""); setPage(1); setResult({ items: [], total: 0 }); setPicked(new Map()); setRows([]); setServerErrors({}); setError(""); setCreated([]); }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || step !== "pick") return;
    const requestId = ++requestRef.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const query = new URLSearchParams({ available: "1", page: String(page), pageSize: String(pageSize), search: search.trim() });
        const response = await fetch(`/api/catalogs/national-drugs?${query}`);
        const body = await response.json() as Partial<Page>;
        if (requestId === requestRef.current) setResult(response.ok ? { items: body.items ?? [], total: body.total ?? 0 } : { items: [], total: 0 });
      } catch { if (requestId === requestRef.current) setResult({ items: [], total: 0 }); }
      finally { if (requestId === requestRef.current) setLoading(false); }
    }, search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [open, step, search, page, pageSize]);

  const errors = useMemo(() => rows.map((row) => serverErrors[row.drug.id] ?? rowError(row)), [rows, serverErrors]);
  const errorCount = errors.filter(Boolean).length;

  function select(drugs: NationalDrugView[], checked: boolean) {
    setPicked((current) => {
      const next = new Map(current);
      for (const drug of drugs) {
        if (!checked) next.delete(drug.id);
        else if (next.size < MAX_ROWS) next.set(drug.id, drug);
      }
      return next;
    });
  }

  function goEdit() {
    // Giữ phần đã nhập của thuốc đã có trong ma trận; thêm dòng mới cho thuốc vừa chọn.
    setRows((current) => [...picked.values()].map((drug) => current.find((row) => row.drug.id === drug.id) ?? toRow(drug)));
    setServerErrors({}); setError(""); setStep("edit");
  }

  function patch(index: number, change: Partial<Row>) {
    keyRef.current = newKey();
    setServerErrors((current) => { const next = { ...current }; delete next[rows[index].drug.id]; return next; });
    setRows((current) => current.map((row, i) => {
      if (i !== index) return row;
      const next = { ...row, ...change };
      if (next.unitBase === SINGLE_BASE_UNIT) next.conversionUnit = 1;
      return next;
    }));
  }

  function applyAll(field: keyof Row) {
    if (rows.length < 2) return;
    keyRef.current = newKey();
    const value = rows[0][field];
    setRows((current) => current.map((row) => ({ ...row, [field]: value })));
  }

  function remove(index: number) {
    keyRef.current = newKey();
    const id = rows[index].drug.id;
    setRows((current) => current.filter((_, i) => i !== index));
    setPicked((current) => { const next = new Map(current); next.delete(id); return next; });
  }

  async function save() {
    setSaving(true); setError("");
    try {
      const items = rows.map((row) => ({
        nationalDrugId: row.drug.id, name: row.name.trim(), medicineType: row.medicineType, unitBase: row.unitBase, conversionUnit: row.conversionUnit,
        reorderThreshold: row.reorderThreshold, prescriptionGroup: row.prescriptionGroup,
        storageCondition: row.storageCondition, prescribingUnit: row.prescribingUnit || null, barcode: row.barcode.trim() || null,
        registrationNumber: row.drug.registrationNumber, activeIngredient: row.drug.activeIngredient, strength: row.drug.strength, dosageForm: row.drug.dosageForm,
      }));
      const response = await fetch("/api/medicines/bulk", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": keyRef.current }, body: JSON.stringify({ items }) });
      const body = await response.json().catch(() => null) as { items?: Created[]; error?: { message?: string; rows?: Array<{ index: number; message: string }> } } | null;
      if (!response.ok) {
        setServerErrors(Object.fromEntries((body?.error?.rows ?? []).map((item) => [rows[item.index]?.drug.id, item.message])));
        setError(body?.error?.message ?? "Không thể lưu thuốc.");
        return;
      }
      setCreated(body?.items ?? []); setStep("done"); onCreated();
    } catch { setError("Không kết nối được máy chủ. Bấm Lưu lại (không tạo trùng)."); }
    finally { setSaving(false); }
  }

  const pickRender: Record<PickKey, (drug: NationalDrugView) => ReactNode> = {
    drug: (drug) => (
      <span className="cell-stack">
        <span>{drug.name}{drug.strength ? ` · ${drug.strength}` : ""}</span>
        {(drug.withdrawn || drug.expired) && <Text type="secondary" style={{ fontSize: 12 }}>{drug.withdrawn ? "Số đăng ký đã bị rút" : `Số đăng ký hết hạn ${formatDateOnlyVi(drug.expiresOn)}`}</Text>}
      </span>),
    registration: (drug) => drug.registrationNumber ?? "—",
    ingredient: (drug) => drug.activeIngredient ?? "—",
    dosageForm: (drug) => drug.dosageForm ?? "—",
    packaging: (drug) => drug.packaging ?? "—",
    maker: (drug) => [drug.manufacturerCompany, drug.manufacturerCountry].filter(Boolean).join(" · ") || "—",
  };
  const pickColumns: TableColumnsType<NationalDrugView> = PICK_KEYS.map((key) => ({
    key, width: pickPrefs.widths[key], fixed: PICK_FIXED.includes(key) ? "left" : undefined,
    title: resizable(pickPrefs, key, PICK_LABEL[key], PICK_LABEL[key]), render: (_: unknown, drug: NationalDrugView) => pickRender[key](drug),
  }));

  const editRender: Record<EditKey, (row: Row, index: number) => ReactNode> = {
    name: (row, index) => (
      <span className="cell-stack">
        <Input variant="underlined" value={row.name} maxLength={200} onChange={(event) => patch(index, { name: event.target.value })} aria-label={`Tên thuốc dòng ${index + 1}`} />
        {errors[index] && <Text style={{ fontSize: 12, color: "var(--danger)" }}>{errors[index]}</Text>}
      </span>),
    registration: (row) => (
      <span className="cell-stack">
        <span>{row.drug.registrationNumber ?? "—"}</span>
        {row.drug.packaging && <Text type="secondary" style={{ fontSize: 11 }}>{row.drug.packaging}</Text>}
      </span>),
    medicineType: (row, index) => <Select variant="underlined" size="small" style={{ width: "100%" }} value={row.medicineType} options={MEDICINE_TYPES.map((type) => ({ value: type }))} onChange={(value) => patch(index, { medicineType: value })} />,
    unitBase: (row, index) => <Select variant="underlined" size="small" style={{ width: "100%" }} value={row.unitBase} options={MEDICINE_BASE_UNIT_LABELS.map((unit) => ({ value: unit }))} onChange={(value) => patch(index, { unitBase: value })} />,
    conversion: (row, index) => <InputNumber variant="underlined" size="small" min={1} precision={0} style={{ width: "100%" }} disabled={row.unitBase === SINGLE_BASE_UNIT} value={row.conversionUnit} onChange={(value) => patch(index, { conversionUnit: Number(value) || 1 })} />,
    prescribingUnit: (row, index) => <AutoComplete variant="underlined" size="small" style={{ width: "100%" }} value={row.prescribingUnit} options={PRESCRIBING_UNIT_SUGGESTIONS.map((unit) => ({ value: unit }))} onChange={(value) => patch(index, { prescribingUnit: value })} />,
    group: (row, index) => <Select variant="underlined" size="small" style={{ width: "100%" }} value={row.prescriptionGroup} options={PRESCRIPTION_GROUPS.map((group) => ({ value: group, label: `${group} - ${PRESCRIPTION_GROUP_LABEL[group]}` }))} onChange={(value) => patch(index, { prescriptionGroup: value })} />,
    storage: (row, index) => <Select variant="underlined" size="small" style={{ width: "100%" }} value={row.storageCondition} options={STORAGE_CONDITIONS.map((condition) => ({ value: condition, label: CONDITION_INFO[condition].label }))} onChange={(value) => patch(index, { storageCondition: value })} />,
    reorder: (row, index) => <InputNumber variant="underlined" size="small" min={0} precision={0} style={{ width: "100%" }} value={row.reorderThreshold} onChange={(value) => patch(index, { reorderThreshold: Number(value) || 0 })} />,
    barcode: (row, index) => <Input variant="underlined" size="small" maxLength={100} value={row.barcode} placeholder="Không bắt buộc" onChange={(event) => patch(index, { barcode: event.target.value })} />,
    remove: (row, index) => <Tooltip title="Bỏ khỏi danh sách"><Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`Bỏ ${row.name} khỏi danh sách`} onClick={() => remove(index)} /></Tooltip>,
  };
  const editColumns: TableColumnsType<Row> = EDIT_KEYS.map((key) => {
    const field = APPLY_ALL[key];
    const label = field && rows.length > 1
      ? <span className="cell-stack">{EDIT_LABEL[key]}<a style={{ fontSize: 11, fontWeight: 400 }} onClick={() => applyAll(field)}>Áp dụng dòng 1 cho tất cả</a></span>
      : EDIT_LABEL[key];
    return {
      key, width: editPrefs.widths[key], fixed: EDIT_FIXED.includes(key) ? "left" : key === "remove" ? "right" : undefined,
      title: key === "remove" ? "" : resizable(editPrefs, key, label, EDIT_LABEL[key].replace(" *", "")),
      render: (_: unknown, row: Row, index: number) => editRender[key](row, index),
    };
  });

  const pageIds = result.items.map((drug) => drug.id);
  const footer = step === "pick"
    ? [<Button key="close" onClick={onClose}>Đóng</Button>, <Button key="next" type="primary" disabled={picked.size === 0} onClick={goEdit}>Tiếp tục ({picked.size})</Button>]
    : step === "edit"
      ? [<Button key="back" onClick={() => setStep("pick")}>Chọn thêm thuốc</Button>, <Button key="save" type="primary" loading={saving} disabled={rows.length === 0 || errorCount > 0} onClick={() => void save()}>Lưu {rows.length} thuốc</Button>]
      : [<Button key="done" type="primary" onClick={onClose}>Xong</Button>];

  return (
    <Modal open={open} onCancel={onClose} centered destroyOnHidden width="min(1240px, calc(100vw - 32px))" footer={footer}
      title={<ModalTitle icon={<CloudDownloadOutlined />}>{step === "pick" ? "Thêm từ danh mục quốc gia" : step === "edit" ? `Hoàn thiện thông tin (${rows.length} thuốc)` : "Đã thêm vào danh mục"}</ModalTitle>}>
      {step === "pick" && (
        <Space orientation="vertical" size={8} style={{ width: "100%" }}>
          <Input allowClear autoFocus prefix={<SearchOutlined />} placeholder="Lọc theo tên thuốc, hoạt chất hoặc số đăng ký" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          <ClinicTable<NationalDrugView>
            rowKey="id" loading={loading} dataSource={result.items} columns={pickColumns}
            scroll={{ x: PICK_KEYS.reduce((sum, key) => sum + pickPrefs.widths[key], 48), y: 360 }}
            locale={{ emptyText: search.trim() ? "Không có thuốc phù hợp (hoặc phòng khám đã có)." : "Phòng khám đã có mọi thuốc trong danh mục quốc gia." }}
            rowSelection={{
              selectedRowKeys: pageIds.filter((id) => picked.has(id)), columnWidth: 48, fixed: "left",
              getCheckboxProps: (drug) => ({ disabled: !picked.has(drug.id) && picked.size >= MAX_ROWS }),
              onSelect: (drug, checked) => select([drug], checked),
              onSelectAll: (checked) => select(result.items, checked),
            }}
            pagination={{ current: page, pageSize, total: result.total, showSizeChanger: true, pageSizeOptions: [20, 50, 100], onChange: (next, size) => { setPage(size !== pageSize ? 1 : next); setPageSize(size); } }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>Chỉ hiện thuốc phòng khám chưa có (chưa liên kết, không trùng số đăng ký). Lựa chọn được giữ khi đổi trang hoặc lọc, tối đa {MAX_ROWS} thuốc mỗi lần; đã chọn {picked.size}.</Text>
        </Space>
      )}
      {step === "edit" && (
        <Space orientation="vertical" size={8} style={{ width: "100%" }}>
          <Text type="secondary" style={{ fontSize: 12 }}>Đơn vị, quy đổi và đơn vị kê đơn được gợi ý từ quy cách đóng gói; giá mua, giá bán lưu bằng 0, cập nhật sau trong danh mục hoặc khi nhập kho. Mã thuốc T000xx do hệ thống cấp khi lưu. Lưu một lần cho tất cả: có dòng lỗi thì chưa lưu thuốc nào.</Text>
          <ClinicTable<Row>
            rowKey={(row) => row.drug.id} dataSource={rows} columns={editColumns} pagination={false}
            scroll={{ x: EDIT_KEYS.reduce((sum, key) => sum + editPrefs.widths[key], 0), y: 420 }}
          />
          {(error || errorCount > 0) && <Text style={{ fontSize: 13, color: "var(--danger)" }}>{error || `${errorCount} dòng chưa hợp lệ.`}</Text>}
        </Space>
      )}
      {step === "done" && (
        <ClinicTable<Created> rowKey="id" dataSource={created} pagination={false} scroll={{ y: 420 }}
          columns={[{ title: "Mã thuốc", dataIndex: "code", width: 120, render: (value: string) => <Text strong>{value}</Text> }, { title: "Tên thuốc", dataIndex: "name" }]} />
      )}
    </Modal>
  );
}
