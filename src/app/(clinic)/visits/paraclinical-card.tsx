"use client";

import { DEFAULT_PARACLINICAL_CONCLUSION } from "@/shared/paraclinical";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Tag, Tooltip, type TableColumnsType } from "antd";
import { CloseCircleOutlined, DollarOutlined, EditOutlined, ExperimentOutlined, FilePdfOutlined, PlayCircleOutlined, PlusOutlined, PrinterOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { ParaclinicalResultModal, type ResultTarget } from "@/app/components/paraclinical-result-modal";
import { CollectPaymentModal, type PayTarget } from "@/app/components/payment-dialogs";
import { useCan } from "@/app/components/permissions";
import { useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatClinicDateTime } from "@/shared/queue-timing";

type OrderStatus = "ORDERED" | "IN_PROGRESS" | "RESULTED" | "CANCELLED";
type Order = { id: string; prepayRequired: boolean; serviceName: string; serviceDescription: string | null; resultDescription: string | null; price: number | null; status: OrderStatus; orderedByName: string | null; resultText: string | null; clinicalNote: string | null; resultedAt: string | null; resultedByName: string | null; cancelReason: string | null };
type Service = { id: string; code: string; name: string; price: number };
type OrderFile = { id: string; orderId: string | null; fileName: string; contentType: string; url: string; thumbnailUrl: string };

const STATUS_LABEL: Record<OrderStatus, string> = { ORDERED: "Chờ thực hiện", IN_PROGRESS: "Đang thực hiện", RESULTED: "Có kết quả", CANCELLED: "Đã hủy" };
const STATUS_COLOR: Record<OrderStatus, string> = { ORDERED: "default", IN_PROGRESS: "processing", RESULTED: "green", CANCELLED: "default" };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}
const label = <T extends string>(text: T) => <span>{text} <span style={{ color: "var(--danger)" }}>*</span></span>;

/**
 * Chỉ định và kết quả cận lâm sàng của một lượt khám. Tự ẩn khi chặng chưa chạy. Chỉ lượt khám nháp mới thêm, sửa, hủy; còn chỉ định chưa có kết quả
 * thì không hoàn thành được phiếu (backend chặn, thẻ này cảnh báo trước).
 */
export function ParaclinicalCard({ visitId, visitStatus, onAmountChange }: { visitId: string; visitStatus: "DRAFT" | "CONFIRMED" | "CANCELLED"; onAmountChange?: (amount: number) => void }) {
  const { message } = App.useApp();
  const can = useCan();
  const readOnly = useSubscriptionReadOnly();
  const draft = visitStatus === "DRAFT";
  const canOrder = can("paraclinical.order") && draft && !readOnly;
  const canPerform = can("paraclinical.perform") && draft && !readOnly;
  const canCollect = can("payment.collect") && draft && !readOnly;

  const [active, setActive] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [prepay, setPrepay] = useState({ required: 0, paid: 0, outstanding: 0 });
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [files, setFiles] = useState<OrderFile[]>([]);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState<string | undefined>();
  const [clinicalNote, setClinicalNote] = useState("");
  const [resultTarget, setResultTarget] = useState<ResultTarget | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState("");
  const orderKey = useRef("");

  const load = useCallback(async () => {
    const [ordersResponse, filesResponse] = await Promise.all([
      fetchWithRefresh(`/api/clinical/visits/${visitId}/paraclinical-orders`),
      fetchWithRefresh(`/api/clinical/visits/${visitId}/attachments`),
    ]);
    if (!ordersResponse.ok) { setError(await readError(ordersResponse, "Không thể tải chỉ định cận lâm sàng.")); return; }
    const body = await ordersResponse.json() as { active: boolean; orders: Order[]; prepay: { required: number; paid: number; outstanding: number } };
    setActive(body.active); setOrders(body.orders); setPrepay(body.prepay); setError("");
    onAmountChange?.(body.orders.filter((order) => order.status !== "CANCELLED").reduce((sum, order) => sum + (order.price ?? 0), 0));
    if (filesResponse.ok) setFiles(((await filesResponse.json()).items as OrderFile[]).filter((item) => item.orderId));
  }, [visitId, onAmountChange]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load, visitStatus]);
  // Rời khỏi phiếu thì báo về 0 để tổng tiền của phiếu khác không dính số cũ.
  useEffect(() => () => onAmountChange?.(0), [onAmountChange]);

  async function call(path: string, body: unknown, fallback: string, headers: Record<string, string> = {}): Promise<boolean> {
    setBusy(true); setModalError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/paraclinical-orders${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response, fallback));
      await load();
      return true;
    } catch (caught) { const text = caught instanceof Error ? caught.message : fallback; setModalError(text); setError(text); return false; }
    finally { setBusy(false); }
  }

  async function openPicker() {
    orderKey.current = crypto.randomUUID(); setServiceId(undefined); setClinicalNote(""); setModalError(""); setPickerOpen(true);
    const response = await fetchWithRefresh("/api/clinical/paraclinical/services");
    if (response.ok) setServices((await response.json()).items as Service[]);
  }

  if (!active && !error) return null;
  const open = orders.filter((order) => order.status === "ORDERED" || order.status === "IN_PROGRESS").length;
  // Giá thuộc nhóm Chi phí: người không có quyền xem chi phí nhận giá rỗng thì ẩn cột Giá và tổng tiền.
  const showPrices = orders.every((order) => order.price !== null);
  const total = orders.filter((order) => order.status !== "CANCELLED").reduce((sum, order) => sum + (order.price ?? 0), 0);
  // Chỉ định thu trước mà chưa thu đủ thì chưa thực hiện hay ghi kết quả được (backend cũng chặn).
  const unpaid = (order: Order) => order.prepayRequired && prepay.outstanding > 0 && (order.status === "ORDERED" || order.status === "IN_PROGRESS");
  const filesOf = (order: Order) => files.filter((file) => file.orderId === order.id);

  const columns: TableColumnsType<Order> = [
    { title: "Dịch vụ", key: "service", render: (_value, order) => <span><strong>{order.serviceName}</strong>{order.clinicalNote && <><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>Ghi chú: {order.clinicalNote}</span></>}</span> },
    { title: "Trạng thái", key: "status", width: 150, render: (_value, order) => <Space size={4} wrap><Tag color={STATUS_COLOR[order.status]} style={{ marginInlineEnd: 0 }}>{STATUS_LABEL[order.status]}</Tag>{unpaid(order) && <Tag color="warning" style={{ marginInlineEnd: 0 }}>Chưa thu tiền</Tag>}</Space> },
    {
      title: "Kết quả", key: "result", render: (_value, order) => order.status === "CANCELLED"
        ? <span style={{ color: "var(--muted)" }}>Hủy: {order.cancelReason}</span>
        : order.resultText
          ? <div>{order.resultDescription && <div style={{ whiteSpace: "pre-wrap", marginBottom: 6 }}><span style={{ color: "var(--muted)", fontSize: 12 }}>Mô tả tổn thương</span><br />{order.resultDescription}</div>}<div style={{ whiteSpace: "pre-wrap" }}><span style={{ color: "var(--muted)", fontSize: 12 }}>Kết luận</span><br />{order.resultText}</div>
            {filesOf(order).map((file) => <div key={file.id}><a href={file.url} target="_blank" rel="noopener noreferrer">{file.contentType === "application/pdf" ? <FilePdfOutlined /> : null} {file.fileName}</a></div>)}</div>
          : <span style={{ color: "var(--muted)" }}>—</span>,
    },
    { title: "Bác sĩ chuyên khoa", key: "specialist", width: 150, render: (_value, order) => order.status === "RESULTED" && order.resultedByName ? order.resultedByName : <span style={{ color: "var(--muted)" }}>—</span> },
    // Người và thời điểm của lần ghi hoặc sửa kết quả gần nhất (mỗi lần lưu ghi đè hai trường này).
    { title: "Cập nhật gần nhất", key: "updated", width: 150, render: (_value, order) => order.status === "RESULTED" && order.resultedAt ? formatClinicDateTime(order.resultedAt) : <span style={{ color: "var(--muted)" }}>—</span> },
    ...(showPrices ? [{ title: "Giá", dataIndex: "price", width: 110, align: "right" as const, render: (value: number | null, order: Order) => <span style={order.status === "CANCELLED" ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{money(value ?? 0)}</span> }] : []),
    {
      title: "", key: "actions", width: 120, align: "right",
      render: (_value, order) => (
        <span className="row-actions">
          {canPerform && order.status === "ORDERED" && <Tooltip title={unpaid(order) ? "Chưa thu tiền cận lâm sàng" : "Bắt đầu thực hiện"}><Button type="text" disabled={unpaid(order)} icon={<PlayCircleOutlined />} aria-label={`Bắt đầu ${order.serviceName}`} onClick={() => void call(`/${order.id}/start`, {}, "Không thể bắt đầu.")} /></Tooltip>}
          {order.status === "RESULTED" && <Tooltip title="In kết quả"><a href={`/visits/${visitId}/print-result/${order.id}`} target="_blank" rel="noopener noreferrer" aria-label={`In kết quả ${order.serviceName}`}><Button type="text" icon={<PrinterOutlined />} /></a></Tooltip>}
          {canPerform && order.status !== "CANCELLED" && <Tooltip title={unpaid(order) ? "Chưa thu tiền cận lâm sàng" : order.status === "RESULTED" ? "Sửa kết quả" : "Ghi kết quả"}><Button type="text" disabled={unpaid(order)} icon={<EditOutlined />} aria-label={`Ghi kết quả ${order.serviceName}`} onClick={() => setResultTarget({ visitId, orderId: order.id, title: order.serviceName, initialDescription: order.status === "RESULTED" ? order.resultDescription ?? "" : order.serviceDescription ?? "", initialText: order.status === "RESULTED" ? order.resultText ?? "" : DEFAULT_PARACLINICAL_CONCLUSION })} /></Tooltip>}
          {canOrder && (order.status === "ORDERED" || order.status === "IN_PROGRESS") && <Tooltip title="Hủy chỉ định"><Button type="text" danger icon={<CloseCircleOutlined />} aria-label={`Hủy ${order.serviceName}`} onClick={() => { setCancelReason(""); setModalError(""); setCancelTarget(order); }} /></Tooltip>}
        </span>
      ),
    },
  ];

  return (
    <Card
      size="small"
      title={<Space><ExperimentOutlined />Cận lâm sàng{orders.length > 0 && <Tag style={{ marginInlineEnd: 0 }}>{orders.length}</Tag>}</Space>}
      extra={<Space>
        {orders.length > 0 && <Tooltip title="In phiếu chỉ định"><a href={`/visits/${visitId}/print-orders`} target="_blank" rel="noopener noreferrer" aria-label="In phiếu chỉ định"><Button icon={<PrinterOutlined />} /></a></Tooltip>}
        {canCollect && prepay.outstanding > 0 && <Button icon={<DollarOutlined />} onClick={() => setPayTarget({ visitId, label: "cận lâm sàng", due: prepay.outstanding, paid: 0, paymentCount: 0, prepay: true })}>Thu trước {money(prepay.outstanding)}</Button>}
        {canOrder && <Button type="primary" icon={<PlusOutlined />} onClick={() => void openPicker()}>Chỉ định</Button>}
      </Space>}
    >
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} style={{ marginBottom: 12 }} />}
      {draft && open > 0 && <Alert type="warning" showIcon title={`Còn ${open} chỉ định chưa có kết quả: chưa hoàn thành được phiếu khám cho tới khi ghi kết quả hoặc hủy chỉ định.`} style={{ marginBottom: 12 }} />}
      <ClinicTable<Order> dataSource={orders} rowKey="id" pagination={false} size="small" scroll={{ x: 560 }} columns={columns} locale={{ emptyText: "Chưa có chỉ định." }} />
      {orders.length > 0 && showPrices && <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}><span style={{ color: "var(--muted)" }}>Tiền cận lâm sàng (không tính chỉ định đã hủy)</span><strong>{money(total)}</strong></div>}

      <Modal
        open={pickerOpen} onCancel={() => setPickerOpen(false)} destroyOnHidden width={460}
        title={<ModalTitle icon={<PlusOutlined />}>Chỉ định cận lâm sàng</ModalTitle>}
        okText="Chỉ định" cancelText="Đóng" okButtonProps={{ loading: busy, disabled: !serviceId }}
        onOk={async () => { if (serviceId && await call("", { serviceId, clinicalNote }, "Không thể chỉ định.", { "idempotency-key": orderKey.current })) setPickerOpen(false); }}
      >
        {modalError && <Alert type="error" showIcon title={modalError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={label("Dịch vụ")} style={{ marginBottom: 0 }}>
            <Select
              showSearch value={serviceId} onChange={setServiceId} placeholder="Gõ tên hoặc mã dịch vụ" notFoundContent="Chưa có dịch vụ nào trong danh mục."
              optionFilterProp="label" options={services.map((service) => ({ value: service.id, label: `${service.name} · ${money(service.price)}` }))}
            />
          </Form.Item>
          <Form.Item label="Ghi chú (kỹ thuật viên sẽ thấy)" style={{ margin: "12px 0 0" }}>
            <Input.TextArea value={clinicalNote} onChange={(event) => setClinicalNote(event.target.value)} maxLength={500} showCount autoSize={{ minRows: 2, maxRows: 5 }} placeholder="Ví dụ: đau gối phải 2 tuần, nghi tổn thương sụn chêm" />
          </Form.Item>
        </Form>
      </Modal>

      <CollectPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onDone={() => { setPayTarget(null); void load(); }} />
      <ParaclinicalResultModal target={resultTarget} onClose={() => setResultTarget(null)} onSaved={() => { setResultTarget(null); void load(); }} />

      <Modal
        open={cancelTarget !== null} onCancel={() => setCancelTarget(null)} destroyOnHidden width={440}
        title={<ModalTitle icon={<CloseCircleOutlined />}>Hủy chỉ định {cancelTarget?.serviceName}</ModalTitle>}
        okText="Hủy chỉ định" cancelText="Đóng" okButtonProps={{ danger: true, loading: busy, disabled: !cancelReason.trim() }}
        onOk={async () => { if (cancelTarget && await call(`/${cancelTarget.id}/cancel`, { reason: cancelReason }, "Không thể hủy chỉ định.")) { setCancelTarget(null); message.success("Đã hủy chỉ định."); } }}
      >
        {modalError && <Alert type="error" showIcon title={modalError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={label("Lý do")} style={{ marginBottom: 0 }}>
            <Input.TextArea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} maxLength={500} rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
