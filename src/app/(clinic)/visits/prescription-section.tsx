"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Checkbox, Input, InputNumber, Modal, Popconfirm, Space, Tag, Typography } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import type { VisitPageData } from "@/server/clinical/application/visit-page";
import { suggestQuantityBase } from "@/shared/national-prescription";
import { MedicinePickerModal, type MedicineOption } from "./medicine-picker-modal";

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

export type PageLine = NonNullable<VisitPageData["prescriptionLines"]>[number];
type ApiLine = { id: string; medicineId: string; medicine: { name: string }; quantityBase: number; unitBaseSnapshot: string; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; dosePerTime: number | null; timesPerDay: number | null; days: number | null; notes: string };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

/**
 * Toa thuốc trong trang phiếu khám. Chế độ xem chỉ hiển thị; chế độ sửa thì mỗi thao tác (thêm thuốc, đổi số lượng, ghi chú, mua ngoài, xóa) lưu ngay
 * lên server qua API dòng toa, nên không cần bước "đồng bộ" khi lưu phiếu. Giá và thành tiền chỉ hiện khi người dùng được xem nhóm Chi phí.
 */
export function PrescriptionSection({ visitId, lines, onLinesChange, editing, showPrice, blockers = [], patientId, nationalRxEnabled = false, nationalCodes = [], pickerOpen, onPickerOpenChange }: { pickerOpen: boolean; onPickerOpenChange: (open: boolean) => void; nationalRxEnabled?: boolean; nationalCodes?: Array<{ code: string; group: string }>; patientId?: string; visitId: string; lines: PageLine[]; onLinesChange: (lines: PageLine[]) => void; editing: boolean; showPrice: boolean; blockers?: string[] }) {
  const { message } = App.useApp();
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [orders, setOrders] = useState<ReadinessOrder[]>([]);
  const [jsonOrder, setJsonOrder] = useState<ReadinessOrder | null>(null);

  // Sẵn sàng gửi: dựng lại từ server mỗi khi toa hoặc mã đơn đổi. Server là nguồn sự thật nên client không tự kiểm tra lại.
  const shownOrders = nationalRxEnabled && lines.length > 0 ? orders : [];
  const readinessKey = useMemo(() => JSON.stringify([lines.map((line) => [line.id, line.quantityBase, line.notes, line.dosePerTime, line.timesPerDay, line.days]), nationalCodes.map((item) => item.code), editing]), [lines, nationalCodes, editing]);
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
    id: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, quantityBase: line.quantityBase, unit: line.unitBaseSnapshot, conversion: line.conversionUnitSnapshot,
    unitPrice: showPrice ? line.unitPriceSnapshot : null, amount: showPrice ? line.lineAmount : null, externalPurchase: line.externalPurchase, dosePerTime: line.dosePerTime, timesPerDay: line.timesPerDay, days: line.days, notes: line.notes,
  }));

  async function call(path: string, method: "POST" | "PUT" | "DELETE", body: unknown, fallback: string, id: string | null): Promise<boolean> {
    setBusyId(id); setError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/prescription${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response, fallback));
      onLinesChange(fromApi(((await response.json()).item.lines ?? []) as ApiLine[]));
      return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : fallback); return false; }
    finally { setBusyId(null); }
  }

  const update = (line: PageLine, patch: Partial<Pick<PageLine, "quantityBase" | "notes" | "externalPurchase" | "unitPrice" | "dosePerTime" | "timesPerDay" | "days">>) => {
    const next = { ...line, ...patch };
    return call(`/lines/${line.id}`, "PUT", { medicineId: line.medicineId, quantityBase: next.quantityBase, notes: next.notes, externalPurchase: next.externalPurchase, dosePerTime: next.dosePerTime, timesPerDay: next.timesPerDay, days: next.days, ...(next.unitPrice !== null ? { unitPrice: next.unitPrice } : {}) }, "Không thể sửa dòng toa.", line.id);
  };

  async function addMedicines(medicines: MedicineOption[]) {
    for (const medicine of medicines) {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1, notes: "", unitPrice: medicine.price, externalPurchase: false }) });
      if (!response.ok) throw new Error(`${medicine.name}: ${await readError(response, "không thể thêm vào toa.")}`);
      onLinesChange(fromApi(((await response.json()).item.lines ?? []) as ApiLine[]));
    }
    onPickerOpenChange(false);
    message.success("Đã thêm thuốc vào toa.");
  }


  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Modal open={jsonOrder !== null} onCancel={() => setJsonOrder(null)} footer={null} width={720} title={jsonOrder ? `Nội dung gửi, đơn loại ${jsonOrder.group}` : ""}>
        <Text type="secondary">Chỉ xem trước, chưa gửi lên hệ thống quốc gia. Chữ ký số (signature) sẽ được thêm khi gửi.</Text>
        <pre style={{ maxHeight: 460, overflow: "auto", marginTop: 8, fontSize: 12 }}>{jsonOrder ? JSON.stringify(jsonOrder.payload, null, 2) : ""}</pre>
      </Modal>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <ClinicTable<PageLine>
        dataSource={lines} rowKey="id" pagination={false} size="small" scroll={{ x: nationalRxEnabled ? 900 : 640 }} locale={{ emptyText: "Chưa kê thuốc." }}
        columns={[
          { title: "Thuốc", render: (_value, line) => <Space size={6} wrap>{line.medicineName}{line.externalPurchase && <Tag style={{ marginInlineEnd: 0 }}>Mua ngoài</Tag>}</Space> },
          { title: "Số lượng", width: 150, render: (_value, line) => editing
            ? <Space size={4}><InputNumber variant="underlined" min={1} precision={0} defaultValue={line.quantityBase} disabled={busyId === line.id} style={{ width: 64 }} onBlur={(event) => { const value = Number(event.target.value.replace(/\D/g, "")); if (value >= 1 && value !== line.quantityBase) void update(line, { quantityBase: value }); }} /><Text type="secondary">{line.unit}</Text></Space>
            : `${line.quantityBase} ${line.unit}` },
          ...(nationalRxEnabled ? [{ title: "Liều dùng", width: 250, render: (_value: unknown, line: PageLine) => {
            const suggestion = suggestQuantityBase(line.dosePerTime, line.timesPerDay, line.days);
            if (!editing) return line.dosePerTime && line.timesPerDay && line.days ? `${line.dosePerTime} × ${line.timesPerDay} lần/ngày × ${line.days} ngày` : "—";
            const field = (key: "dosePerTime" | "timesPerDay" | "days", placeholder: string, precision: number) => (
              <InputNumber key={`${line.id}-${key}-${line[key] ?? ""}`} variant="underlined" min={precision ? 0.01 : 1} precision={precision} placeholder={placeholder} defaultValue={line[key] ?? undefined} disabled={busyId === line.id} style={{ width: 62 }} aria-label={`${placeholder} ${line.medicineName}`}
                onBlur={(event) => { const raw = event.target.value.trim().replace(",", "."); const value = raw === "" ? null : Number(raw); if (value !== line[key] && (value === null || value > 0)) void update(line, { [key]: value }); }} />);
            return (
              <div style={{ display: "grid", gap: 2 }}>
                <Space size={4}>{field("dosePerTime", "Liều", 2)}<Text type="secondary">×</Text>{field("timesPerDay", "Lần", 0)}<Text type="secondary">×</Text>{field("days", "Ngày", 0)}</Space>
                {suggestion !== null && suggestion !== line.quantityBase && <Button type="link" size="small" style={{ padding: 0, height: "auto", justifyContent: "flex-start" }} onClick={() => void update(line, { quantityBase: suggestion })}>Gợi ý số lượng {suggestion}: áp dụng</Button>}
              </div>);
          } }] : []),
          ...(editing ? [{ title: "Mua ngoài", width: 90, align: "center" as const, render: (_value: unknown, line: PageLine) => <Checkbox checked={line.externalPurchase} disabled={busyId === line.id} aria-label={`Mua ngoài ${line.medicineName}`} onChange={(event) => void update(line, { externalPurchase: event.target.checked })} /> }] : []),
          { title: "Ghi chú", render: (_value, line) => editing
            ? <Input variant="underlined" maxLength={500} defaultValue={line.notes} placeholder="Cách dùng, liều dùng" disabled={busyId === line.id} onBlur={(event) => { if (event.target.value.trim() !== line.notes) void update(line, { notes: event.target.value.trim() }); }} />
            : line.notes || "—" },
          ...(editing ? [{ title: "", width: 56, align: "right" as const, render: (_value: unknown, line: PageLine) => (
            <Popconfirm title="Xóa thuốc khỏi toa?" okText="Xóa" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => void call(`/lines/${line.id}`, "DELETE", undefined, "Không thể xóa dòng toa.", line.id)}>
              <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Xóa ${line.medicineName}`} disabled={busyId === line.id} />
            </Popconfirm>) }] : []),
        ]}
      />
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
