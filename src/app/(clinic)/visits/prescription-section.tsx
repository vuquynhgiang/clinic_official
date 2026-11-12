"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Checkbox, Input, InputNumber, Modal, Popconfirm, Space, Tag, Typography } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import type { VisitPageData } from "@/server/clinical/application/visit-page";
import { suggestQuantityBase } from "@/shared/national-prescription";
import { MedicinePickerModal, type MedicineOption } from "./medicine-picker-modal";

const { Text } = Typography;
type ReadinessOrder = { group: string; code: string | null; ready: boolean; issues: Array<{ scope: string; message: string }>; warnings: Array<{ scope: string; message: string }>; payload: Record<string, unknown> };
const GROUP_NAME: Record<string, string> = { c: "thường", h: "hướng thần/tiền chất", n: "gây nghiện", y: "y học cổ truyền" };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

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
export function PrescriptionSection({ visitId, lines, onLinesChange, editing, showPrice, blockers = [], patientId, nationalRxEnabled = false, nationalCodes = [] }: { nationalRxEnabled?: boolean; nationalCodes?: Array<{ code: string; group: string }>; patientId?: string; visitId: string; lines: PageLine[]; onLinesChange: (lines: PageLine[]) => void; editing: boolean; showPrice: boolean; blockers?: string[] }) {
  const { message } = App.useApp();
  const [pickerOpen, setPickerOpen] = useState(false);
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
    setPickerOpen(false);
    message.success("Đã thêm thuốc vào toa.");
  }

  const total = lines.filter((line) => !line.externalPurchase).reduce((sum, line) => sum + (line.amount ?? 0), 0);

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {blockers.length > 0 && <Alert type="warning" showIcon title="Chưa kê được đơn thuốc quốc gia" description={<div>{blockers.map((text) => <div key={text}>{text}</div>)}<a href={patientId ? `/patients?patientId=${patientId}` : "/patients"}>Mở hồ sơ bệnh nhân để cập nhật</a></div>} />}
      {nationalCodes.length > 0 && <Alert type="info" showIcon title="Mã đơn thuốc quốc gia" description={<Space size={[16, 4]} wrap>{nationalCodes.map((item) => <span key={item.code}>Đơn loại {item.group}: <Text copyable strong>{item.code}</Text></span>)}</Space>} />}
      {shownOrders.length > 0 && (
        <Alert type={shownOrders.every((order) => order.ready) ? "success" : "warning"} showIcon title="Sẵn sàng gửi đơn thuốc quốc gia"
          description={<div style={{ display: "grid", gap: 6 }}>
            {shownOrders.map((order) => {
              const messages = [...new Set(order.issues.map((issue) => issue.message))];
              return (
                <div key={order.group}>
                  <Space size={8} wrap>
                    <strong>Đơn loại {order.group} ({GROUP_NAME[order.group] ?? order.group})</strong>
                    {order.ready ? <Tag color="success" style={{ marginInlineEnd: 0 }}>Đủ dữ liệu</Tag> : <Tag color="warning" style={{ marginInlineEnd: 0 }}>Thiếu {messages.length} mục</Tag>}
                    <Tag style={{ marginInlineEnd: 0 }}>Chờ chữ ký số</Tag>
                    <Button type="link" size="small" style={{ padding: 0, height: "auto" }} onClick={() => setJsonOrder(order)}>Xem nội dung gửi</Button>
                  </Space>
                  {messages.map((message) => <div key={message}><Text type="secondary">• {message}</Text></div>)}
                  {[...new Set(order.warnings.map((warning) => warning.message))].map((message) => <div key={message}><Text type="warning">• {message}</Text></div>)}
                </div>);
            })}
          </div>} />
      )}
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
