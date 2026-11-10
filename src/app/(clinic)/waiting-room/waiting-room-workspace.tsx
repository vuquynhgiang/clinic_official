"use client";

import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Segmented, Select, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { AppstoreOutlined, PrinterOutlined, CalendarOutlined, CheckCircleFilled, ClockCircleOutlined, CloseCircleOutlined, DollarOutlined, FileTextOutlined, RollbackOutlined, PlusOutlined, SearchOutlined, SoundOutlined, UnorderedListOutlined, UserOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";
import { useCan, useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { applyOrder, sortColumn } from "@/shared/queue-order";
import { SortableCard } from "./sortable-card";
import { formatClinicTime, formatDuration, minutesBetween, waitTone, type WaitTone } from "@/shared/queue-timing";

type DisplayStatus = "WAITING" | "IN_PROGRESS" | "AWAITING_PAYMENT" | "DONE" | "CANCELLED";
type PaymentMethod = "CASH" | "TRANSFER" | "CARD";
type PatientOption = { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
type Ticket = { id: string; number: number; patient: PatientOption; appointmentCode: string | null; visitId: string; visitCode: string | null; status: DisplayStatus; calledAt: string | null; createdAt: string; completedAt: string | null; position: number | null; amountDue: number; payment: { amount: number; method: PaymentMethod; paidAt: string } | null };

const STATUS_LABEL: Record<DisplayStatus, string> = { WAITING: "Đang chờ", IN_PROGRESS: "Đang khám", AWAITING_PAYMENT: "Chờ thu ngân", DONE: "Xong", CANCELLED: "Đã hủy" };
const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
// Màu qua token CSS, không hardcode mã màu.
const STATUS_COLOR: Record<DisplayStatus, string> = { WAITING: "var(--warning)", IN_PROGRESS: "var(--primary)", AWAITING_PAYMENT: "var(--secondary)", DONE: "var(--accent)", CANCELLED: "var(--muted)" };
const POLL_MS = 15_000;
const CLOCK_MS = 30_000;
const DONE_LIMIT = 10;
const REORDERABLE = ["WAITING", "IN_PROGRESS", "AWAITING_PAYMENT"] as const;
const TONE_COLOR: Record<WaitTone, string> = { normal: "var(--muted)", warn: "var(--warning)", danger: "var(--danger)" };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

export function WaitingRoomWorkspace() {
  const { message } = App.useApp();
  const subscriptionReadOnly = useWriteLocked("queue.manage", useSubscriptionReadOnly());
  const can = useCan();
  const canOpenVisit = can("visit.view");
  const canCollect = can("payment.collect");
  const canVoid = can("payment.void");
  const [cashierEnabled, setCashierEnabled] = useState(false);
  const [payTarget, setPayTarget] = useState<Ticket | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [voidTarget, setVoidTarget] = useState<Ticket | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  // Một khóa idempotency cho mỗi lần mở hộp thoại: bấm lại hoặc mạng chập chờn không thu hai lần.
  const payKey = useRef("");
  const [items, setItems] = useState<Ticket[]>([]);
  const [view, setView] = useState<"board" | "list">("board");
  const [showAllDone, setShowAllDone] = useState(false);
  // Đồng hồ cập nhật phía trình duyệt; khởi tạo bằng 0 rồi gán trong effect để HTML server/client không lệch nhau.
  const [now, setNow] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [patientId, setPatientId] = useState<string | undefined>();
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  // Đang kéo thẻ thì tạm dừng tự làm mới để danh sách không bị thay giữa chừng.
  const dragging = useRef(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchRequest = useRef(0);

  const load = useCallback(async () => {
    try {
      const response = await fetchWithRefresh("/api/clinical/queue", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response, "Không thể tải phòng chờ."));
      const body = await response.json();
      setItems(body.items as Ticket[]);
      setCashierEnabled(body.cashierEnabled === true);
      setLoadError("");
    } catch (error) { setLoadError(error instanceof Error ? error.message : "Không thể tải phòng chờ."); }
    finally { setLoading(false); }
  }, []);

  // Phòng chờ đổi liên tục (nhiều người thao tác): tự làm mới định kỳ thay vì bắt người dùng bấm tải lại.
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => { if (!dragging.current) void load(); }, POLL_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  useEffect(() => {
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);

  function searchPatients(value: string) {
    clearTimeout(searchTimer.current);
    searchRequest.current += 1;
    const requestId = searchRequest.current;
    if (!value.trim()) { setPatientOptions([]); return; }
    searchTimer.current = setTimeout(() => {
      void fetchWithRefresh(`/api/clinical/patients?search=${encodeURIComponent(value)}&page=1&pageSize=10`).then((r) => r.json()).then((body) => { if (requestId === searchRequest.current) setPatientOptions(body.items ?? []); }).catch(() => { if (requestId === searchRequest.current) setPatientOptions([]); });
    }, 250);
  }

  async function act(ticket: Ticket, action: "call" | "cancel") {
    try {
      const response = await fetchWithRefresh(`/api/clinical/queue/${ticket.id}/${action}`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể thực hiện thao tác."));
      message.success(action === "call" ? `Đã gọi số ${ticket.number}.` : `Đã hủy số ${ticket.number}.`);
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể thực hiện thao tác."); }
    void load();
  }

  function openPay(ticket: Ticket) { payKey.current = crypto.randomUUID(); setPayMethod("CASH"); setPayError(""); setPayTarget(ticket); }
  async function submitPay() {
    if (!payTarget) return;
    setPayBusy(true); setPayError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${payTarget.visitId}/payment`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": payKey.current }, body: JSON.stringify({ method: payMethod }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể thu tiền."));
      message.success(`Đã thu tiền số ${payTarget.number}.`);
      setPayTarget(null);
      void load();
    } catch (error) { setPayError(error instanceof Error ? error.message : "Không thể thu tiền."); }
    finally { setPayBusy(false); }
  }
  function openVoid(ticket: Ticket) { payKey.current = crypto.randomUUID(); setVoidReason(""); setPayError(""); setVoidTarget(ticket); }
  async function submitVoid() {
    if (!voidTarget) return;
    setPayBusy(true); setPayError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${voidTarget.visitId}/payment/void`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": payKey.current }, body: JSON.stringify({ reason: voidReason }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể hủy khoản thu."));
      message.success(`Đã hủy khoản thu số ${voidTarget.number}.`);
      setVoidTarget(null);
      void load();
    } catch (error) { setPayError(error instanceof Error ? error.message : "Không thể hủy khoản thu."); }
    finally { setPayBusy(false); }
  }

  async function takeNumber() {
    if (!patientId) { setFormError("Chọn bệnh nhân."); return; }
    setSaving(true);
    setFormError("");
    try {
      const response = await fetchWithRefresh("/api/clinical/queue", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ patientId }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lấy số."));
      const body = await response.json();
      message.success(`Đã cấp số ${body.item.number}.`);
      setModalOpen(false);
      void load();
    } catch (error) { setFormError(error instanceof Error ? error.message : "Không thể lấy số."); }
    finally { setSaving(false); }
  }

  const count = (status: DisplayStatus) => items.filter((item) => item.status === status).length;
  const timingOf = (ticket: Ticket): { text: string; tone: WaitTone } => {
    if (ticket.status === "DONE" && ticket.completedAt) {
      const examined = ticket.calledAt ? ` · khám ${formatDuration(minutesBetween(ticket.calledAt, ticket.completedAt))}` : "";
      const paid = ticket.payment ? ` · Đã thu ${money(ticket.payment.amount)} (${METHOD_LABEL[ticket.payment.method]})` : "";
      return { text: `Xong ${formatClinicTime(ticket.completedAt)}${examined}${paid}`, tone: "normal" };
    }
    if (!now) return { text: "", tone: "normal" };
    if (ticket.status === "AWAITING_PAYMENT" && ticket.completedAt) { const minutes = minutesBetween(ticket.completedAt, now); return { text: `Chờ thu ${formatDuration(minutes)} · ${money(ticket.amountDue)}`, tone: waitTone(minutes) }; }
    if (ticket.status === "WAITING") { const minutes = minutesBetween(ticket.createdAt, now); return { text: `Chờ ${formatDuration(minutes)}`, tone: waitTone(minutes) }; }
    if (ticket.status === "IN_PROGRESS" && ticket.calledAt) return { text: `Khám ${formatDuration(minutesBetween(ticket.calledAt, now))}`, tone: "normal" };
    return { text: "", tone: "normal" };
  };
  const columns: ColumnsType<Ticket> = [
    { title: "Số", dataIndex: "number", width: 80, render: (value: number) => <strong style={{ fontSize: 20, color: "var(--primary-dark)" }}>{value}</strong> },
    { title: "Bệnh nhân", dataIndex: "patient", render: (patient: PatientOption) => <span><strong>{patient.fullName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{patient.patientCode}{patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}</span></span> },
    { title: "Nguồn", dataIndex: "appointmentCode", width: 160, render: (code: string | null) => code ?? <span style={{ color: "var(--muted)" }}>Vãng lai</span> },
    { title: "Trạng thái", dataIndex: "status", width: 130, render: (status: DisplayStatus) => <Tag style={{ color: STATUS_COLOR[status], borderColor: STATUS_COLOR[status], background: "transparent" }}>{STATUS_LABEL[status]}</Tag> },
    { title: "Thời gian", key: "timing", width: 210, render: (_value: unknown, ticket: Ticket) => { const timing = timingOf(ticket); return <span style={{ color: TONE_COLOR[timing.tone] }}>{timing.text}</span>; } },
    {
      title: "", key: "actions", width: 140, align: "right",
      render: (_value, ticket) => {
        const open = ticket.status === "WAITING" || ticket.status === "IN_PROGRESS";
        return (
          <span className="row-actions">
            {ticket.status === "WAITING" && <Tooltip title="Gọi số"><Button type="text" icon={<SoundOutlined />} disabled={subscriptionReadOnly} aria-label={`Gọi số ${ticket.number}`} onClick={() => void act(ticket, "call")} /></Tooltip>}
            <Tooltip title="Mở phiếu khám"><Link href={`/visits?visitId=${ticket.visitId}`} aria-label={`Mở phiếu khám của số ${ticket.number}`}><Button type="text" icon={<FileTextOutlined />} /></Link></Tooltip>
            {ticket.status === "AWAITING_PAYMENT" && canCollect && <Tooltip title="Thu tiền"><Button type="text" icon={<DollarOutlined />} disabled={subscriptionReadOnly} aria-label={`Thu tiền số ${ticket.number}`} onClick={() => openPay(ticket)} /></Tooltip>}
            {ticket.status === "DONE" && ticket.payment && <Tooltip title="In phiếu thu"><a href={`/visits/${ticket.visitId}/receipt`} target="_blank" rel="noopener noreferrer" aria-label={`In phiếu thu của số ${ticket.number}`}><Button type="text" icon={<PrinterOutlined />} /></a></Tooltip>}
            {ticket.status === "DONE" && ticket.payment && canVoid && <Tooltip title="Hủy khoản thu"><Button type="text" danger icon={<RollbackOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy khoản thu số ${ticket.number}`} onClick={() => openVoid(ticket)} /></Tooltip>}
            {open && (
              <Popconfirm title={`Hủy số ${ticket.number}?`} okText="Hủy số" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => act(ticket, "cancel")}>
                <Tooltip title="Hủy số"><Button type="text" danger icon={<CloseCircleOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy số ${ticket.number}`} /></Tooltip>
              </Popconfirm>
            )}
          </span>
        );
      },
    },
  ];

  const waiting = sortColumn(items.filter((item) => item.status === "WAITING"));
  const inProgress = sortColumn(items.filter((item) => item.status === "IN_PROGRESS"));
  const awaiting = sortColumn(items.filter((item) => item.status === "AWAITING_PAYMENT"));
  const done = items.filter((item) => item.status === "DONE").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.number - a.number);
  const doneShown = showAllDone ? done : done.slice(0, DONE_LIMIT);

  const cancelButton = (ticket: Ticket) => (
    <Popconfirm title={`Hủy số ${ticket.number}?`} okText="Hủy số" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => act(ticket, "cancel")}>
      <Tooltip title="Hủy số"><Button type="text" danger icon={<CloseCircleOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy số ${ticket.number}`} /></Tooltip>
    </Popconfirm>
  );
  const visitButton = (ticket: Ticket, label: string, primary = false) => (
    <Link href={`/visits?visitId=${ticket.visitId}`} aria-disabled={!canOpenVisit} tabIndex={canOpenVisit ? undefined : -1} style={canOpenVisit ? undefined : { pointerEvents: "none" }}>
      <Button type={primary ? "primary" : "default"} icon={<FileTextOutlined />} disabled={!canOpenVisit} aria-label={`${label} của số ${ticket.number}`}>{label}</Button>
    </Link>
  );

  const canReorder = can("queue.manage") && !subscriptionReadOnly;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  /** Kéo thả trong cùng một cột: cập nhật ngay trên màn hình rồi lưu; lỗi thì tải lại để khớp với server. */
  async function onDragEnd(event: DragEndEvent) {
    dragging.current = false;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.find((item) => item.id === active.id);
    const to = items.find((item) => item.id === over.id);
    if (!from || !to || from.status !== to.status || !(REORDERABLE as readonly DisplayStatus[]).includes(from.status)) return;
    const column = sortColumn(items.filter((item) => item.status === from.status));
    const ids = arrayMove(column.map((item) => item.id), column.findIndex((item) => item.id === from.id), column.findIndex((item) => item.id === to.id));
    setItems((previous) => applyOrder(previous, ids));
    try {
      const response = await fetchWithRefresh("/api/clinical/queue/reorder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: from.status, ids }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lưu thứ tự."));
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể lưu thứ tự."); }
    void load();
  }

  function chip(icon: ReactNode, text: string, color?: string) {
    return <span className="queue-chip" style={color ? { color, borderColor: color } : undefined}>{icon}{text}</span>;
  }

  function cardBody(ticket: Ticket) {
    const timing = timingOf(ticket);
    return (
      <>
        <div style={{ paddingRight: 24, minWidth: 0 }}>
          <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><span style={{ color: "var(--primary-dark)" }}>#{ticket.number}</span> {ticket.patient.fullName}</strong>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {chip(<UserOutlined />, ticket.patient.patientCode)}
          {chip(<CalendarOutlined />, ticket.appointmentCode ? `Lịch hẹn ${ticket.appointmentCode}` : "Vãng lai")}
          {timing.text && chip(<ClockCircleOutlined />, timing.text, timing.tone === "normal" ? undefined : TONE_COLOR[timing.tone])}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          {ticket.status === "WAITING" && <Button size="small" type="primary" icon={<SoundOutlined />} disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => void act(ticket, "call")}>Gọi vào khám</Button>}
          {ticket.status === "IN_PROGRESS" && visitButton(ticket, "Mở phiếu khám", true)}
          {ticket.status === "AWAITING_PAYMENT" && (
            <span style={{ display: "flex", gap: 8 }}>
              {canCollect && <Button size="small" type="primary" icon={<DollarOutlined />} disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => openPay(ticket)}>Thu tiền</Button>}
              {visitButton(ticket, "Xem phiếu")}
            </span>
          )}
          {ticket.status === "DONE" && visitButton(ticket, "Xem phiếu")}
          {ticket.status === "DONE" && ticket.payment && <Tooltip title="In phiếu thu"><a href={`/visits/${ticket.visitId}/receipt`} target="_blank" rel="noopener noreferrer" aria-label={`In phiếu thu của số ${ticket.number}`}><Button size="small" type="text" icon={<PrinterOutlined />} /></a></Tooltip>}
          {ticket.status === "DONE" && ticket.payment && canVoid && <Tooltip title="Hủy khoản thu"><Button size="small" type="text" danger icon={<RollbackOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy khoản thu số ${ticket.number}`} onClick={() => openVoid(ticket)} /></Tooltip>}
          {(ticket.status === "WAITING" || ticket.status === "IN_PROGRESS") && cancelButton(ticket)}
        </div>
      </>
    );
  }

  function column(status: DisplayStatus, title: string, list: Ticket[], shown: Ticket[], footer?: ReactNode) {
    const reorderable = (REORDERABLE as readonly DisplayStatus[]).includes(status);
    return (
      <section style={{ display: "grid", gap: 8, alignContent: "start", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 4px" }}>
          {status === "DONE" ? <CheckCircleFilled style={{ color: STATUS_COLOR[status] }} /> : <span aria-hidden style={{ width: 12, height: 12, borderRadius: "50%", border: `2px solid ${STATUS_COLOR[status]}` }} />}
          <strong>{title}</strong>
          <span style={{ color: "var(--muted)" }}>{list.length}</span>
        </div>
        <SortableContext items={shown.map((item) => item.id)} strategy={verticalListSortingStrategy} disabled={!reorderable || !canReorder}>
          <div className="queue-column-list">
            {shown.length === 0 ? <span style={{ color: "var(--muted)", padding: 4, fontSize: 13 }}>Không có ai.</span> : shown.map((ticket) => (
              <SortableCard key={ticket.id} id={ticket.id} label={`số ${ticket.number}`} disabled={!reorderable || !canReorder}>{cardBody(ticket)}</SortableCard>
            ))}
            {footer}
          </div>
        </SortableContext>
      </section>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>Đang chờ <strong style={{ color: "var(--ink)" }}>{count("WAITING")}</strong> · Đang khám <strong style={{ color: "var(--ink)" }}>{count("IN_PROGRESS")}</strong> · {cashierEnabled && <>Chờ thu ngân <strong style={{ color: "var(--ink)" }}>{count("AWAITING_PAYMENT")}</strong> · </>}Xong <strong style={{ color: "var(--ink)" }}>{count("DONE")}</strong></span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Segmented<"board" | "list"> value={view} onChange={setView} options={[{ value: "board", icon: <AppstoreOutlined />, label: "Bảng" }, { value: "list", icon: <UnorderedListOutlined />, label: "Danh sách" }]} />
          <Button type="primary" icon={<PlusOutlined />} disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => { setPatientId(undefined); setPatientOptions([]); setFormError(""); setModalOpen(true); }}>Lấy số</Button>
        </span>
      </div>
      {loadError && <Alert type="error" showIcon title={loadError} style={{ marginBottom: 12 }} />}
      {view === "board" ? (
        <DndContext id="queue-board" sensors={sensors} collisionDetection={closestCenter} onDragStart={() => { dragging.current = true; }} onDragCancel={() => { dragging.current = false; }} onDragEnd={(event) => void onDragEnd(event)} accessibility={{ screenReaderInstructions: { draggable: "Nhấn phím cách để nhấc thẻ, dùng phím mũi tên để di chuyển trong cột, nhấn phím cách lần nữa để thả hoặc Esc để hủy." } }}>
        <div className={cashierEnabled ? "queue-board queue-board-cashier" : "queue-board"}>
          {column("WAITING", "Chờ khám", waiting, waiting)}
          {column("IN_PROGRESS", "Đang khám", inProgress, inProgress)}
          {cashierEnabled && column("AWAITING_PAYMENT", "Chờ thu ngân", awaiting, awaiting)}
          {column("DONE", "Xong hôm nay", done, doneShown, done.length > DONE_LIMIT ? <Button type="link" onClick={() => setShowAllDone((value) => !value)}>{showAllDone ? "Thu gọn" : `Xem tất cả (${done.length})`}</Button> : undefined)}
        </div>
        </DndContext>
      ) : (
        <ClinicTable<Ticket> className="list-table" rowKey="id" loading={loading} columns={columns} dataSource={items} pagination={false} locale={{ emptyText: "Chưa có ai trong phòng chờ hôm nay." }} />
      )}

      <Modal
        open={payTarget !== null} onCancel={() => setPayTarget(null)} destroyOnHidden width={440}
        title={<ModalTitle icon={<DollarOutlined />}>Thu tiền số {payTarget?.number}</ModalTitle>}
        okText="Xác nhận đã thu" cancelText="Đóng" okButtonProps={{ loading: payBusy }} onOk={() => void submitPay()}
      >
        {payError && <Alert type="error" showIcon title={payError} style={{ marginBottom: 12 }} />}
        {payTarget && (
          <div style={{ display: "grid", gap: 12 }}>
            <div><strong>{payTarget.patient.fullName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{payTarget.patient.patientCode}</span></div>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}><span>Số tiền phải thu</span><strong style={{ fontSize: 22, color: "var(--primary-dark)" }}>{money(payTarget.amountDue)}</strong></div>
            <Form layout="vertical" requiredMark={false}>
              <Form.Item label={<span>Hình thức <span style={{ color: "var(--danger)" }}>*</span></span>} style={{ marginBottom: 0 }}>
                <Select value={payMethod} onChange={setPayMethod} options={(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((value) => ({ value, label: METHOD_LABEL[value] }))} />
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      <Modal
        open={voidTarget !== null} onCancel={() => setVoidTarget(null)} destroyOnHidden width={440}
        title={<ModalTitle icon={<RollbackOutlined />}>Hủy khoản thu số {voidTarget?.number}</ModalTitle>}
        okText="Hủy khoản thu" cancelText="Đóng" okButtonProps={{ danger: true, loading: payBusy, disabled: !voidReason.trim() }} onOk={() => void submitVoid()}
      >
        {payError && <Alert type="error" showIcon title={payError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={<span>Lý do <span style={{ color: "var(--danger)" }}>*</span></span>} extra="Hủy khoản thu xong mới mở lại hoặc hủy phiếu khám được. Tiền đã nhận cần hoàn lại cho bệnh nhân ngoài hệ thống." style={{ marginBottom: 0 }}>
            <Input.TextArea value={voidReason} onChange={(event) => setVoidReason(event.target.value)} maxLength={500} rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={modalOpen} onCancel={() => setModalOpen(false)} destroyOnHidden width={480}
        title={<ModalTitle icon={<PlusOutlined />}>Lấy số thứ tự</ModalTitle>}
        okText="Cấp số" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void takeNumber()}
      >
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={<span>Bệnh nhân <span style={{ color: "var(--danger)" }}>*</span></span>}>
            <Select
              showSearch filterOption={false} value={patientId} onChange={setPatientId} onSearch={searchPatients} suffixIcon={<SearchOutlined />}
              placeholder="Gõ tên, mã hồ sơ hoặc SĐT" notFoundContent={null}
              options={patientOptions.map((patient) => ({ value: patient.id, label: `${patient.fullName} · ${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
