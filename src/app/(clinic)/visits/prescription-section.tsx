"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, App, Button, Checkbox, Input, InputNumber, Modal, Popconfirm, Select, Space, Typography, type TableColumnsType } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import type { VisitPageData } from "@/server/clinical/application/visit-page";
import { useTableColumns } from "@/app/table-preferences";
import { DOSE_SLOTS, MEAL_RELATIONS, describeDose, suggestQuantityForLine, type DoseSlot, type DoseSlotKey } from "@/shared/national-prescription";
import { MedicinePickerModal, type MedicineOption } from "./medicine-picker-modal";
import { EXPIRY_STATUS_LABEL, type MedicineExpiryStatus } from "@/shared/prescription-expiry";

const { Text } = Typography;
type ReadinessOrder = { group: string; code: string | null; ready: boolean; issues: Array<{ scope: string; message: string; short: string }>; warnings: Array<{ scope: string; message: string; short: string }>; payload: Record<string, unknown> };
/** Gộp nhãn ngắn dạng "thuốc: mục" theo mục để dòng ghi chú gọn: ["A: cách dùng", "B: cách dùng", "chẩn đoán ICD-10"] → "chẩn đoán ICD-10, cách dùng (A, B)". */
function summarizeMissing(shorts: string[]): string {
  const plain: string[] = [];
  const grouped = new Map<string, string[]>();
  for (const short of new Set(shorts)) {
    const at = short.indexOf(": ");
    if (at < 0) { plain.push(short); continue; }
    const field = short.slice(at + 2);
    grouped.set(field, [...(grouped.get(field) ?? []), short.slice(0, at)]);
  }
  return [...plain, ...[...grouped.entries()].map(([field, names]) => `${field} (${names.join(", ")})`)].join(", ");
}
const GROUP_NAME: Record<string, string> = { c: "thường", h: "hướng thần/tiền chất", n: "gây nghiện", y: "y học cổ truyền" };

/** Cột bảng toa: khi sửa, liều tách theo buổi (nhân số ngày ra số lượng); sau khi lưu thì gộp thành một cột "Cách dùng" dạng câu. Độ rộng cột kéo chỉnh được và nhớ theo trình duyệt. */
const COLUMN_KEYS = ["medicine", "usage", "morning", "noon", "afternoon", "evening", "days", "meal", "quantity", "notes", "external", "actions"] as const;
type ColumnKey = (typeof COLUMN_KEYS)[number];
const COLUMN_LABEL: Record<ColumnKey, string> = { medicine: "Thuốc", usage: "Cách dùng", morning: "Sáng", noon: "Trưa", afternoon: "Chiều", evening: "Tối", days: "Số ngày", meal: "Thời điểm", quantity: "Số lượng", notes: "Ghi chú", external: "Mua ngoài", actions: "" };
const COLUMN_WIDTH: Record<ColumnKey, number> = { medicine: 190, usage: 380, morning: 70, noon: 70, afternoon: 70, evening: 70, days: 86, meal: 135, quantity: 130, notes: 170, external: 110, actions: 56 };
/** Toa cũ kê "liều × số lần/ngày" thì hiển thị tạm vào các buổi: 1 lần = sáng; 2 = sáng, chiều; 3 = sáng, trưa, chiều; 4 = cả bốn buổi. */
const LEGACY_SLOTS: Record<number, DoseSlotKey[]> = { 1: ["morning"], 2: ["morning", "afternoon"], 3: ["morning", "noon", "afternoon"], 4: ["morning", "noon", "afternoon", "evening"] };
function scheduleOf(line: { doseSchedule: DoseSlot[] | null; dosePerTime: number | null; timesPerDay: number | null }): DoseSlot[] {
  if (line.doseSchedule && line.doseSchedule.length > 0) return line.doseSchedule;
  const slots = line.dosePerTime && line.timesPerDay ? LEGACY_SLOTS[line.timesPerDay] : undefined;
  return slots && line.dosePerTime ? slots.map((slot) => ({ slot, dose: line.dosePerTime as number })) : [];
}
const fmtDose = (value: number) => String(value).replace(".", ",");

export type PageLine = NonNullable<VisitPageData["prescriptionLines"]>[number];
type ApiLine = { id: string; medicineId: string; medicine: { name: string; administrationRoute?: string | null }; quantityBase: number; unitBaseSnapshot: string; quantityUnit: string; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; dosePerTime: number | null; timesPerDay: number | null; days: number | null; doseSchedule: PageLine["doseSchedule"]; mealRelation: string | null; asNeeded: boolean; notes: string };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

/**
 * Toa thuốc trong trang phiếu khám. Chế độ xem chỉ hiển thị; chế độ sửa thì mỗi thao tác (thêm thuốc, đổi số lượng, ghi chú, xóa) lưu ngay
 * lên server qua API dòng toa, nên không cần bước "đồng bộ" khi lưu phiếu. Toa không hiện giá: tiền thuốc tính ở quầy dược khi bệnh nhân mua.
 */
export function PrescriptionSection({ visitId, lines, onLinesChange, editing, showPrice, blockers = [], patientId, nationalRxEnabled = false, nationalCodes = [], pickerOpen, onPickerOpenChange }: { pickerOpen: boolean; onPickerOpenChange: (open: boolean) => void; nationalRxEnabled?: boolean; nationalCodes?: Array<{ code: string; group: string }>; patientId?: string; visitId: string; lines: PageLine[]; onLinesChange: (lines: PageLine[]) => void; editing: boolean; showPrice: boolean; blockers?: string[] }) {
  const { message } = App.useApp();
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  // Lưu tự động khi rời ô: các lần lưu xếp hàng và luôn tính trên toa mới nhất, nên bấm Tab sang ô kế tiếp rồi nhập tiếp không làm mất hay ghi đè giá trị ô trước.
  const latestLines = useRef(lines);
  useEffect(() => { latestLines.current = lines; }, [lines]);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [orders, setOrders] = useState<ReadinessOrder[]>([]);
  const [jsonOrder, setJsonOrder] = useState<ReadinessOrder | null>(null);
  // Thuốc trong toa có lô còn tồn quá hạn/sắp hết hạn: phải tích "Mua ngoài" (server chặn lưu/hoàn thành phiếu nếu chưa tích).
  const [expiry, setExpiry] = useState<Record<string, MedicineExpiryStatus>>({});
  const medicineKey = [...new Set(lines.map((line) => line.medicineId))].sort().join(",");
  useEffect(() => {
    if (!editing || !medicineKey) return;
    let cancelled = false;
    void fetchWithRefresh(`/api/clinical/prescription-expiry?medicineIds=${medicineKey}`).then(async (response) => {
      if (!response.ok || cancelled) return;
      const items = ((await response.json()).items ?? []) as Array<{ medicineId: string; status: MedicineExpiryStatus }>;
      setExpiry(Object.fromEntries(items.map((item) => [item.medicineId, item.status])));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [editing, medicineKey]);

  // Sẵn sàng gửi: dựng lại từ server mỗi khi toa hoặc mã đơn đổi. Server là nguồn sự thật nên client không tự kiểm tra lại.
  const shownOrders = nationalRxEnabled && lines.length > 0 ? orders : [];
  const readinessKey = useMemo(() => JSON.stringify([lines.map((line) => [line.id, line.quantityBase, line.notes, line.dosePerTime, line.timesPerDay, line.days, line.doseSchedule, line.mealRelation]), nationalCodes.map((item) => item.code), editing]), [lines, nationalCodes, editing]);
  useEffect(() => {
    if (!nationalRxEnabled || !visitId || lines.length === 0) return;
    let cancelled = false;
    void fetchWithRefresh(`/api/clinical/visits/${visitId}/national-prescription`).then(async (response) => {
      if (!response.ok || cancelled) return;
      setOrders(((await response.json()).item?.orders ?? []) as ReadinessOrder[]);
    }).catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readinessKey, nationalRxEnabled, visitId]);

  const fromApi = (items: ApiLine[]): PageLine[] => items.map((line) => ({
    id: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, quantityBase: line.quantityBase, unit: line.quantityUnit, conversion: line.conversionUnitSnapshot,
    unitPrice: showPrice ? line.unitPriceSnapshot : null, amount: showPrice ? line.lineAmount : null, externalPurchase: line.externalPurchase, dosePerTime: line.dosePerTime, timesPerDay: line.timesPerDay, days: line.days, doseSchedule: line.doseSchedule, mealRelation: line.mealRelation, asNeeded: line.asNeeded, notes: line.notes, administrationRoute: line.medicine.administrationRoute ?? null,
  }));

  async function call(path: string, method: "POST" | "PUT" | "DELETE", body: unknown, fallback: string, id: string | null): Promise<boolean> {
    setBusyId(id); setError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/prescription${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response, fallback));
      const saved = fromApi(((await response.json()).item.lines ?? []) as ApiLine[]);
      latestLines.current = saved;
      onLinesChange(saved);
      return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : fallback); return false; }
    finally { setBusyId(null); }
  }

  type LinePatch = Partial<Pick<PageLine, "quantityBase" | "notes" | "externalPurchase" | "unitPrice" | "dosePerTime" | "timesPerDay" | "days" | "doseSchedule" | "mealRelation" | "asNeeded">>;
  const update = (line: PageLine, patch: LinePatch | ((fresh: PageLine) => LinePatch | null)): Promise<boolean> => {
    const run = async () => {
      const fresh = latestLines.current.find((item) => item.id === line.id) ?? line;
      const resolved = typeof patch === "function" ? patch(fresh) : patch;
      return resolved ? save(fresh, resolved) : true;
    };
    const result = saveQueue.current.then(run, run);
    saveQueue.current = result.catch(() => undefined);
    return result;
  };
  const save = (line: PageLine, patch: LinePatch) => {
    const next = { ...line, ...patch };
    // Một nguồn liều: lịch theo buổi; đặt lịch thì bỏ liều đều cũ.
    if ("doseSchedule" in patch) { next.dosePerTime = null; next.timesPerDay = null; }
    // Sửa lịch hoặc số ngày mà đủ thông tin thì số lượng tự bằng tổng liều các buổi × ngày (làm tròn lên); sau đó vẫn sửa tay số lượng được.
    const touchedDose = ["days", "doseSchedule"].some((key) => key in patch);
    if (touchedDose) next.asNeeded = false;
    if (touchedDose && !("quantityBase" in patch)) {
      const computed = suggestQuantityForLine(next);
      if (computed !== null) next.quantityBase = computed;
    }
    return call(`/lines/${line.id}`, "PUT", { medicineId: line.medicineId, quantityBase: next.quantityBase, notes: next.notes, externalPurchase: next.externalPurchase, dosePerTime: next.dosePerTime, timesPerDay: next.timesPerDay, days: next.days, doseSchedule: next.doseSchedule && next.doseSchedule.length > 0 ? next.doseSchedule : null, mealRelation: next.mealRelation, asNeeded: next.asNeeded, ...(next.unitPrice !== null ? { unitPrice: next.unitPrice } : {}) }, "Không thể sửa dòng toa.", line.id);
  };

  const prefs = useTableColumns<ColumnKey>("thclinic.prescription", COLUMN_KEYS, COLUMN_WIDTH);
  const EDIT_ONLY: readonly ColumnKey[] = ["morning", "noon", "afternoon", "evening", "days", "meal", "actions"];
  const shownKeys = COLUMN_KEYS.filter((key) => (key === "usage" ? !editing : editing || !EDIT_ONLY.includes(key)));
  const tableWidth = shownKeys.reduce((sum, key) => sum + prefs.widths[key], 0);
  const header = (key: ColumnKey) => (
    <span className="clinic-table-header-label">{COLUMN_LABEL[key]}<span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${COLUMN_LABEL[key]}`} onPointerDown={(event) => prefs.startResize(event, key)} onKeyDown={(event) => prefs.handleResizeKeyDown(event, key)} /></span>
  );
  const wholeNumber = (line: PageLine, key: "days", label: string) => editing
    ? <InputNumber key={`${line.id}-${key}-${line[key] ?? ""}`} variant="underlined" min={1} precision={0} defaultValue={line[key] ?? undefined} style={{ width: "100%" }} aria-label={`${label} ${line.medicineName}`}
        onBlur={(event) => { const raw = event.target.value.replace(/\D/g, ""); const value = raw === "" ? null : Number(raw); if (value !== line[key] && (value === null || value > 0)) void update(line, { [key]: value }); }} />
    : line[key] ?? "—";
  const slotCell = (line: PageLine, slot: DoseSlotKey, label: string) => {
    const dose = scheduleOf(line).find((item) => item.slot === slot)?.dose;
    if (!editing) return dose !== undefined ? fmtDose(dose) : "—";
    return (
      <InputNumber key={`${line.id}-${slot}-${dose ?? ""}`} variant="underlined" min={0} defaultValue={dose} formatter={(value) => String(value ?? "").replace(".", ",")} parser={(value) => (value ?? "").replace(",", ".").replace(/[^\d.]/g, "") as unknown as number} style={{ width: "100%" }} aria-label={`Liều buổi ${label.toLowerCase()} ${line.medicineName}`}
        onBlur={(event) => {
          const raw = event.target.value.trim().replace(",", ".");
          const value = raw === "" ? 0 : Math.round(Number(raw) * 100) / 100;
          if (Number.isNaN(value) || value < 0) return;
          void update(line, (fresh) => {
            const current = scheduleOf(fresh);
            if (value === (current.find((item) => item.slot === slot)?.dose ?? 0)) return null;
            const next = DOSE_SLOTS.flatMap((item) => { const d = item.key === slot ? value : current.find((entry) => entry.slot === item.key)?.dose ?? 0; return d > 0 ? [{ slot: item.key, dose: d }] : []; });
            return next.length > 0 ? { doseSchedule: next } : { doseSchedule: null, dosePerTime: null, timesPerDay: null };
          });
        }} />
    );
  };
  const render: Record<ColumnKey, (line: PageLine) => React.ReactNode> = {
    medicine: (line) => line.medicineName,
    usage: (line) => describeDose(line, line.unit, line.administrationRoute) || "—",
    morning: (line) => slotCell(line, "morning", "Sáng"), noon: (line) => slotCell(line, "noon", "Trưa"), afternoon: (line) => slotCell(line, "afternoon", "Chiều"), evening: (line) => slotCell(line, "evening", "Tối"),
    days: (line) => wholeNumber(line, "days", "Số ngày"),
    meal: (line) => editing
      ? <Select size="small" variant="underlined" allowClear placeholder="Trước/sau ăn" style={{ width: "100%" }} disabled={busyId === line.id} value={line.mealRelation ?? undefined} aria-label={`Thời điểm dùng ${line.medicineName}`} options={MEAL_RELATIONS.map((item) => ({ value: item.key, label: item.label }))} onChange={(value) => void update(line, { mealRelation: value ?? null })} />
      : MEAL_RELATIONS.find((item) => item.key === line.mealRelation)?.label ?? "—",
    quantity: (line) => editing
      ? <Space size={4}><InputNumber key={`${line.id}-qty-${line.quantityBase}`} variant="underlined" min={1} precision={0} defaultValue={line.quantityBase} style={{ width: 64 }} aria-label={`Số lượng ${line.medicineName}`} onBlur={(event) => { const value = Number(event.target.value.replace(/\D/g, "")); if (value >= 1 && value !== line.quantityBase) void update(line, { quantityBase: value }); }} /><Text type="secondary">{line.unit}</Text></Space>
      : `${line.quantityBase} ${line.unit}`,
    external: (line) => {
      const flag = editing ? expiry[line.medicineId] : undefined;
      if (!editing) return line.externalPurchase ? "Mua ngoài" : "—";
      return (
        <span className="cell-stack">
          <Checkbox checked={line.externalPurchase} disabled={busyId === line.id} aria-label={`Mua ngoài ${line.medicineName}`} onChange={(event) => void update(line, { externalPurchase: event.target.checked })}>Mua ngoài</Checkbox>
          {flag && !line.externalPurchase && <span style={{ color: "var(--danger)", fontSize: 12 }}>{EXPIRY_STATUS_LABEL[flag]}: phải mua ngoài</span>}
        </span>);
    },
    notes: (line) => editing
      ? <Input variant="underlined" maxLength={500} defaultValue={line.notes} placeholder="Ghi chú" onBlur={(event) => { if (event.target.value.trim() !== line.notes) void update(line, { notes: event.target.value.trim() }); }} />
      : line.notes || "—",
    actions: (line) => (
      <Popconfirm title="Xóa thuốc khỏi toa?" okText="Xóa" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => void call(`/lines/${line.id}`, "DELETE", undefined, "Không thể xóa dòng toa.", line.id)}>
        <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Xóa ${line.medicineName}`} disabled={busyId === line.id} />
      </Popconfirm>),
  };
  const columns: TableColumnsType<PageLine> = shownKeys.map((key) => ({ key, title: key === "actions" ? "" : header(key), width: prefs.widths[key], align: key === "actions" ? "right" : undefined, render: (_value: unknown, line: PageLine) => render[key](line) }));

  async function addMedicines(medicines: MedicineOption[]) {
    for (const medicine of medicines) {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1, notes: "", unitPrice: medicine.price, externalPurchase: Boolean(medicine.expiry) }) });
      if (!response.ok) throw new Error(`${medicine.name}: ${await readError(response, "không thể thêm vào toa.")}`);
      onLinesChange(fromApi(((await response.json()).item.lines ?? []) as ApiLine[]));
    }
    onPickerOpenChange(false);
    message.success("Đã thêm thuốc vào toa.");
  }


  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
      <Modal open={jsonOrder !== null} onCancel={() => setJsonOrder(null)} footer={null} width={720} title={jsonOrder ? `Nội dung gửi, đơn loại ${jsonOrder.group}` : ""}>
        <Text type="secondary">Chỉ xem trước, chưa gửi lên hệ thống quốc gia. Chữ ký số (signature) sẽ được thêm khi gửi.</Text>
        <pre style={{ maxHeight: 460, overflow: "auto", marginTop: 8, fontSize: 12 }}>{jsonOrder ? JSON.stringify(jsonOrder.payload, null, 2) : ""}</pre>
      </Modal>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <ClinicTable<PageLine> dataSource={lines} rowKey="id" pagination={false} size="small" scroll={{ x: tableWidth }} rowClassName={(line) => (!editing ? "" : expiry[line.medicineId] === "EXPIRED" ? "rx-expiry-expired" : expiry[line.medicineId] ? "rx-expiry-expiring" : "")} locale={{ emptyText: "Chưa kê thuốc." }} columns={columns} />
      <div style={{ display: "grid", gap: 2, fontSize: 13 }}>
        {blockers.length > 0 && <Text type="secondary">Chưa kê được đơn thuốc quốc gia: {blockers.join(" ")} <a href={patientId ? `/patients?patientId=${patientId}` : "/patients"}>Mở hồ sơ bệnh nhân</a></Text>}
        {nationalCodes.length > 0 && <Text type="secondary">Mã đơn thuốc quốc gia: {nationalCodes.map((item, index) => <span key={item.code}>{index > 0 ? "; " : ""}đơn loại {item.group} <Text copyable strong>{item.code}</Text></span>)}</Text>}
        {shownOrders.map((order) => {
          const missing = summarizeMissing(order.issues.map((issue) => issue.short));
          const warnings = summarizeMissing(order.warnings.map((warning) => warning.short));
          return (
            <Text key={order.group} type="secondary">
              Đơn quốc gia loại {order.group} ({GROUP_NAME[order.group] ?? order.group}): {order.ready ? "đủ dữ liệu" : `còn thiếu ${missing}`}{warnings ? `; cần thay: ${warnings}` : ""} · chờ chữ ký số · <a role="button" onClick={() => setJsonOrder(order)}>Xem nội dung gửi</a>
            </Text>);
        })}
      </div>
      <MedicinePickerModal open={pickerOpen} existingIds={lines.map((line) => line.medicineId)} onClose={() => onPickerOpenChange(false)} onConfirm={addMedicines} />
    </div>
  );
}
