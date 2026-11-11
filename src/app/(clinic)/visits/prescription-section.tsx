"use client";

import { useState } from "react";
import { Alert, App, Button, Checkbox, Input, InputNumber, Popconfirm, Space, Tag, Typography } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import type { VisitPageData } from "@/server/clinical/application/visit-page";
import { MedicinePickerModal, type MedicineOption } from "./medicine-picker-modal";

const { Text } = Typography;
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

export type PageLine = NonNullable<VisitPageData["prescriptionLines"]>[number];
type ApiLine = { id: string; medicineId: string; medicine: { name: string }; quantityBase: number; unitBaseSnapshot: string; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; notes: string };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

/**
 * Toa thuốc trong trang phiếu khám. Chế độ xem chỉ hiển thị; chế độ sửa thì mỗi thao tác (thêm thuốc, đổi số lượng, ghi chú, mua ngoài, xóa) lưu ngay
 * lên server qua API dòng toa, nên không cần bước "đồng bộ" khi lưu phiếu. Giá và thành tiền chỉ hiện khi người dùng được xem nhóm Chi phí.
 */
export function PrescriptionSection({ visitId, lines, onLinesChange, editing, showPrice, blockers = [], patientId }: { patientId?: string; visitId: string; lines: PageLine[]; onLinesChange: (lines: PageLine[]) => void; editing: boolean; showPrice: boolean; blockers?: string[] }) {
  const { message } = App.useApp();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const fromApi = (items: ApiLine[]): PageLine[] => items.map((line) => ({
    id: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, quantityBase: line.quantityBase, unit: line.unitBaseSnapshot, conversion: line.conversionUnitSnapshot,
    unitPrice: showPrice ? line.unitPriceSnapshot : null, amount: showPrice ? line.lineAmount : null, externalPurchase: line.externalPurchase, notes: line.notes,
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

  const update = (line: PageLine, patch: Partial<Pick<PageLine, "quantityBase" | "notes" | "externalPurchase" | "unitPrice">>) => {
    const next = { ...line, ...patch };
    return call(`/lines/${line.id}`, "PUT", { medicineId: line.medicineId, quantityBase: next.quantityBase, notes: next.notes, externalPurchase: next.externalPurchase, ...(next.unitPrice !== null ? { unitPrice: next.unitPrice } : {}) }, "Không thể sửa dòng toa.", line.id);
  };

  async function addMedicines(medicines: MedicineOption[]) {
    for (const medicine of medicines) {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/prescription`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId: medicine.id, quantityBase: 1, notes: "", unitPrice: medicine.price, externalPurchase: false }) });
      if (!response.ok) throw new Error(`${medicine.name}: ${await readError(response, "không thể thêm vào toa.")}`);
      onLinesChange(fromApi(((await response.json()).item.lines ?? []) as ApiLine[]));
    }
    setPickerOpen(false);
    message.success("Đã thêm thuốc vào toa.");
  }

  const total = lines.filter((line) => !line.externalPurchase).reduce((sum, line) => sum + (line.amount ?? 0), 0);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {blockers.length > 0 && <Alert type="warning" showIcon title="Chưa kê được đơn thuốc quốc gia" description={<div>{blockers.map((text) => <div key={text}>{text}</div>)}<a href={patientId ? `/patients?patientId=${patientId}` : "/patients"}>Mở hồ sơ bệnh nhân để cập nhật</a></div>} />}
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <ClinicTable<PageLine>
        dataSource={lines} rowKey="id" pagination={false} size="small" scroll={{ x: 640 }} locale={{ emptyText: "Chưa kê thuốc." }}
        columns={[
          { title: "Thuốc", render: (_value, line) => <Space size={6} wrap>{line.medicineName}{line.externalPurchase && <Tag style={{ marginInlineEnd: 0 }}>Mua ngoài</Tag>}</Space> },
          { title: "Số lượng", width: 150, render: (_value, line) => editing
            ? <Space size={4}><InputNumber variant="underlined" min={1} precision={0} defaultValue={line.quantityBase} disabled={busyId === line.id} style={{ width: 64 }} onBlur={(event) => { const value = Number(event.target.value.replace(/\D/g, "")); if (value >= 1 && value !== line.quantityBase) void update(line, { quantityBase: value }); }} /><Text type="secondary">{line.unit}</Text></Space>
            : `${line.quantityBase} ${line.unit}` },
          ...(showPrice ? [
            { title: "Đơn giá", width: 120, align: "right" as const, render: (_value: unknown, line: PageLine) => line.unitPrice === null ? "—" : money(line.unitPrice) },
            { title: "Thành tiền", width: 130, align: "right" as const, render: (_value: unknown, line: PageLine) => line.externalPurchase ? <Text type="secondary">—</Text> : line.amount === null ? "—" : money(line.amount) },
          ] : []),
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        {editing ? <Button icon={<PlusOutlined />} disabled={blockers.length > 0} onClick={() => setPickerOpen(true)}>Thêm thuốc</Button> : <span />}
        {showPrice && <span><Text type="secondary">Tổng toa (không tính mua ngoài): </Text><strong>{money(total)}</strong></span>}
      </div>
      <MedicinePickerModal open={pickerOpen} existingIds={lines.map((line) => line.medicineId)} onClose={() => setPickerOpen(false)} onConfirm={addMedicines} />
    </div>
  );
}
