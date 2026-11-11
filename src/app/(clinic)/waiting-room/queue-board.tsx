"use client";

import Link from "next/link";
import { visitLinkFrom } from "@/shared/visit-back";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { App, Button, Dropdown, type MenuProps } from "antd";
import {
  ArrowsAltOutlined, CheckCircleFilled, CloseCircleOutlined, DollarOutlined, ExperimentOutlined, FileTextOutlined,
  MoreOutlined, PrinterOutlined, RollbackOutlined, ShrinkOutlined, SoundOutlined, UndoOutlined,
} from "@ant-design/icons";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, pointerWithin, rectIntersection, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { money } from "@/app/components/payment-dialogs";
import { sortColumn } from "@/shared/queue-order";
import type { WaitTone } from "@/shared/queue-timing";
import { dropDecision, REORDERABLE, type DropDecision } from "./queue-board-rules";
import { STATUS_COLOR, type DisplayStatus, type Ticket } from "./queue-types";

const DONE_LIMIT = 10;
const COLLAPSED_KEY = "thclinic.queue-board.collapsed";
const TONE_COLOR: Record<WaitTone, string> = { normal: "var(--muted)", warn: "var(--warning)", danger: "var(--danger)" };
const COLUMNS: Array<{ status: DisplayStatus; title: string; needs?: "cashier" | "paraclinical" }> = [
  { status: "WAITING", title: "Chờ khám" }, { status: "IN_PROGRESS", title: "Đang khám" }, { status: "IN_PARACLINICAL", title: "Đang cận lâm sàng", needs: "paraclinical" },
  { status: "AWAITING_PAYMENT", title: "Chờ thu ngân", needs: "cashier" }, { status: "DONE", title: "Xong hôm nay" },
  { status: "CANCELLED", title: "Hủy khám" },
];
const COLUMN_PREFIX = "col:";

export type BoardCallbacks = {
  call: (ticket: Ticket) => void; uncall: (ticket: Ticket) => void; cancel: (ticket: Ticket) => void;
  pay: (ticket: Ticket) => void; prepay: (ticket: Ticket) => void; voidPayment: (ticket: Ticket) => void;
  reorder: (status: DisplayStatus, ids: string[]) => void;
};
export type BoardPermissions = { manage: boolean; collect: boolean; void: boolean; openVisit: boolean };
type Timing = { text: string; tone: WaitTone; note?: string };

/** Cột nào đang thu gọn (nhớ trên máy này). Đọc sau khi mount, không đọc trong render, để HTML server và client không lệch nhau. */
function useCollapsedColumns() {
  const [collapsed, setCollapsed] = useState<DisplayStatus[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { const parsed = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? "[]") as unknown; if (Array.isArray(parsed)) setCollapsed(parsed.filter((value): value is DisplayStatus => COLUMNS.some((column) => column.status === value))); } catch { /* Preference hỏng hoặc bị chặn: mở hết các cột. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const toggle = (status: DisplayStatus) => setCollapsed((previous) => {
    const next = previous.includes(status) ? previous.filter((value) => value !== status) : [...previous, status];
    try { window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* Không làm hỏng thao tác khi storage bị chặn. */ }
    return next;
  });
  return { collapsed, toggle };
}

function StatusIcon({ status }: { status: DisplayStatus }) {
  return status === "DONE" ? <CheckCircleFilled style={{ color: STATUS_COLOR[status] }} /> : <span aria-hidden className="queue-status-ring" style={{ borderColor: STATUS_COLOR[status] }} />;
}

/** Nội dung thẻ: tên bệnh nhân (kèm số thứ tự), nguồn, thời gian chờ; chỉ thêm nhãn nhỏ khi có việc cần chú ý (chưa thu trước, kết quả cận lâm sàng). */
function CardContent({ ticket, timing, paraclinicalEnabled, menu }: { ticket: Ticket; timing: Timing; paraclinicalEnabled: boolean; menu: ReactNode }) {
  const flags: Array<{ key: string; icon: ReactNode; text: string; color: string }> = [];
  if (ticket.status === "IN_PARACLINICAL") flags.push({ key: "open", icon: <ExperimentOutlined />, text: `${ticket.openOrders} chỉ định`, color: "var(--primary-dark)" });
  if (paraclinicalEnabled && ticket.prepayOutstanding > 0) flags.push({ key: "prepay", icon: <DollarOutlined />, text: `Chưa thu trước ${money(ticket.prepayOutstanding)}`, color: "var(--warning)" });
  if (paraclinicalEnabled && ticket.status === "IN_PROGRESS" && ticket.resultedOrders > 0) flags.push({ key: "result", icon: <ExperimentOutlined />, text: "Có kết quả", color: "var(--accent)" });
  // Đã xong thì nguồn (lịch hẹn hay vãng lai) không còn quan trọng bằng thời gian và tiền thu.
  const subline = [ticket.status === "DONE" ? "" : ticket.appointmentCode ? "Lịch hẹn" : "Vãng lai", timing.text].filter(Boolean).join(" · ");
  return (
    <>
      <div className="queue-card-top">
        <span className="queue-avatar" aria-hidden>{ticket.patient.fullName.slice(0, 1).toUpperCase()}</span>
        <strong className="queue-card-name" title={`${ticket.patient.fullName} · ${ticket.patient.patientCode}`}><span className="queue-card-number">#{ticket.number}</span> {ticket.patient.fullName}</strong>
        {menu}
      </div>
      <div className="queue-card-sub" title={subline} style={timing.tone === "normal" ? undefined : { color: TONE_COLOR[timing.tone], fontWeight: 600 }}>{subline}</div>
      {(timing.note || flags.length > 0) && (
        <div className="queue-card-meta">
          {timing.note && <span className="queue-card-note">{timing.note}</span>}
          {flags.map((flag) => <span key={flag.key} className="queue-chip" style={{ color: flag.color, borderColor: flag.color }}>{flag.icon}{flag.text}</span>)}
        </div>
      )}
    </>
  );
}

function SortableTicket({ ticket, draggable, children }: { ticket: Ticket; draggable: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: ticket.id, disabled: !draggable, data: { status: ticket.status } });
  return (
    <div
      ref={setNodeRef} {...attributes} {...listeners} role="group" aria-label={`Số ${ticket.number} ${ticket.patient.fullName}`}
      className={`queue-card${draggable ? " queue-card-draggable" : ""}${isDragging ? " queue-card-dragging" : ""}`}
      style={{ transform: CSS.Transform.toString(transform), transition, "--card-accent": STATUS_COLOR[ticket.status] } as CSSProperties}
    >
      {children}
    </div>
  );
}

function Column({ status, title, count, collapsed, onToggle, dropState, dropLabel, children }: {
  status: DisplayStatus; title: string; count: number; collapsed: boolean; onToggle: () => void; dropState: string | undefined; dropLabel: string | null; children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `${COLUMN_PREFIX}${status}` });
  if (collapsed) {
    return (
      <section className="queue-col queue-col-collapsed" data-status={status} data-drop={dropState}>
        <div ref={setNodeRef} className="queue-col-strip" role="button" tabIndex={0} aria-label={`Mở rộng cột ${title}`} onClick={onToggle} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onToggle(); } }}>
          <StatusIcon status={status} />
          <span className="queue-col-strip-title">{title}</span>
          <span className="queue-col-count">{count}</span>
          <ArrowsAltOutlined style={{ color: "var(--muted)" }} />
        </div>
      </section>
    );
  }
  return (
    <section className="queue-col" data-status={status} data-drop={dropState}>
      <div className="queue-col-head">
        <StatusIcon status={status} />
        <strong>{title}</strong>
        <span className="queue-col-count">{count}</span>
        <Button type="text" size="small" className="queue-col-toggle" icon={<ShrinkOutlined />} aria-label={`Thu gọn cột ${title}`} onClick={onToggle} />
      </div>
      <div ref={setNodeRef} className="queue-col-body">
        {dropLabel && <div className="queue-drop-hint">{dropLabel}</div>}
        {children}
      </div>
    </section>
  );
}

/**
 * Bảng phòng chờ kiểu kanban. Bấm giữ và kéo cả thẻ (không cần tay nắm): kéo lên xuống trong cột để đổi thứ tự, kéo sang cột kề bên khi chuyển chặng đó
 * là một thao tác thật (gọi số, hoàn gọi số, thu tiền: xem `dropDecision`); chuyển khác thì báo lý do. Các thao tác còn lại nằm trong menu ⋯ của thẻ.
 */
export function QueueBoard({ items, cashierEnabled, paraclinicalEnabled, can, timingOf, callbacks, onDraggingChange }: {
  items: Ticket[]; cashierEnabled: boolean; paraclinicalEnabled: boolean; can: BoardPermissions;
  timingOf: (ticket: Ticket) => Timing; callbacks: BoardCallbacks; onDraggingChange: (dragging: boolean) => void;
}) {
  const { message } = App.useApp();
  const { collapsed, toggle } = useCollapsedColumns();
  const [showAllDone, setShowAllDone] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<DisplayStatus | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columns = COLUMNS.filter((column) => !column.needs || (column.needs === "cashier" ? cashierEnabled : paraclinicalEnabled));
  const byStatus = useMemo(() => {
    const map = new Map<DisplayStatus, Ticket[]>();
    for (const column of COLUMNS) {
      const list = items.filter((item) => item.status === column.status);
      map.set(column.status, column.status === "DONE" || column.status === "CANCELLED" ? list.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.number - a.number) : sortColumn(list));
    }
    return map;
  }, [items]);
  const active = activeId ? items.find((item) => item.id === activeId) ?? null : null;
  const draggable = (ticket: Ticket) => ticket.status === "AWAITING_PAYMENT" ? can.manage || can.collect : can.manage && REORDERABLE.includes(ticket.status);
  const statusOf = (id: string | number): DisplayStatus | null => {
    const text = String(id);
    return text.startsWith(COLUMN_PREFIX) ? text.slice(COLUMN_PREFIX.length) as DisplayStatus : items.find((item) => item.id === text)?.status ?? null;
  };
  const decisionFor = (target: DisplayStatus): DropDecision | null => (active ? dropDecision(active, target, { manage: can.manage, collect: can.collect }) : null);

  // Thả lên thẻ thì tính theo thẻ đó, thả vào vùng trống của cột thì tính theo cột.
  const collision: CollisionDetection = (args) => {
    const within = pointerWithin(args);
    const hits = within.length > 0 ? within : rectIntersection(args);
    const card = hits.find((hit) => !String(hit.id).startsWith(COLUMN_PREFIX));
    return card ? [card] : hits;
  };

  function onDragStart(event: DragStartEvent) { setActiveId(String(event.active.id)); onDraggingChange(true); }
  function onDragOver(event: DragOverEvent) { setOverStatus(event.over ? statusOf(event.over.id) : null); }
  function finish() { setActiveId(null); setOverStatus(null); onDraggingChange(false); }
  function onDragEnd(event: DragEndEvent) {
    const ticket = items.find((item) => item.id === String(event.active.id));
    const target = event.over ? statusOf(event.over.id) : null;
    finish();
    if (!ticket || !target) return;
    const decision = dropDecision(ticket, target, { manage: can.manage, collect: can.collect });
    if (decision.kind === "blocked") { if (decision.reason) message.info(decision.reason); return; }
    if (decision.kind === "call") callbacks.call(ticket);
    else if (decision.kind === "uncall") callbacks.uncall(ticket);
    else if (decision.kind === "pay") callbacks.pay(ticket);
    else if (decision.kind === "cancel") callbacks.cancel(ticket); // callback tự hỏi xác nhận trước khi hủy
    else if (decision.kind === "reorder" && event.over && event.over.id !== event.active.id && !String(event.over.id).startsWith(COLUMN_PREFIX)) {
      const column = byStatus.get(ticket.status) ?? [];
      const ids = arrayMove(column.map((item) => item.id), column.findIndex((item) => item.id === ticket.id), column.findIndex((item) => item.id === String(event.over!.id)));
      callbacks.reorder(ticket.status, ids);
    }
  }

  function menuFor(ticket: Ticket): MenuProps {
    const entries: NonNullable<MenuProps["items"]> = [];
    const visit = { key: "visit", icon: <FileTextOutlined />, label: <Link href={visitLinkFrom(ticket.visitId, "/waiting-room")}>Mở phiếu khám</Link>, disabled: !can.openVisit };
    if (ticket.status === "WAITING") entries.push({ key: "call", icon: <SoundOutlined />, label: "Gọi vào khám", disabled: !can.manage }, visit);
    if (ticket.status === "IN_PROGRESS") entries.push(visit, { key: "uncall", icon: <UndoOutlined />, label: "Hoàn gọi số (về chờ khám)", disabled: !can.manage || ticket.openOrders > 0 || ticket.resultedOrders > 0 });
    if (ticket.status === "IN_PARACLINICAL") entries.push(visit);
    if (ticket.status === "AWAITING_PAYMENT") entries.push({ key: "pay", icon: <DollarOutlined />, label: "Thu tiền", disabled: !can.collect }, visit);
    if (ticket.status === "CANCELLED") entries.push(visit);
    if (ticket.status === "DONE") {
      entries.push(visit);
      if (ticket.outstanding > 0) entries.push({ key: "pay", icon: <DollarOutlined />, label: "Thu nợ", disabled: !can.collect });
      if (ticket.paid > 0) entries.push({ key: "print", icon: <PrinterOutlined />, label: <a href={`/visits/${ticket.visitId}/receipt`} target="_blank" rel="noopener noreferrer">In phiếu thu</a> });
      if (ticket.paymentCount > 0 && can.void) entries.push({ key: "void", icon: <RollbackOutlined />, label: "Hủy khoản thu", danger: true });
    }
    if (paraclinicalEnabled && ticket.prepayOutstanding > 0 && (ticket.status === "IN_PROGRESS" || ticket.status === "IN_PARACLINICAL")) entries.push({ key: "prepay", icon: <DollarOutlined />, label: "Thu trước cận lâm sàng", disabled: !can.collect });
    if ((ticket.status === "WAITING" || ticket.status === "IN_PROGRESS") && can.manage) entries.push({ type: "divider" }, { key: "cancel", icon: <CloseCircleOutlined />, label: "Hủy số", danger: true });
    return {
      items: entries,
      onClick: ({ key }) => {
        if (key === "call") callbacks.call(ticket); else if (key === "uncall") callbacks.uncall(ticket); else if (key === "pay") callbacks.pay(ticket);
        else if (key === "prepay") callbacks.prepay(ticket); else if (key === "void") callbacks.voidPayment(ticket); else if (key === "cancel") callbacks.cancel(ticket);
      },
    };
  }

  const menuButton = (ticket: Ticket) => (
    // Chặn sự kiện nhấn để mở menu không bị tính là bắt đầu kéo thẻ.
    <span onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Dropdown menu={menuFor(ticket)} trigger={["click"]} placement="bottomRight">
        <Button type="text" size="small" className="queue-card-menu" icon={<MoreOutlined />} aria-label={`Thao tác của số ${ticket.number}`} />
      </Dropdown>
    </span>
  );

  return (
    <DndContext id="queue-board" sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={finish}
      accessibility={{ screenReaderInstructions: { draggable: "Nhấn phím cách để nhấc thẻ, dùng phím mũi tên để di chuyển trong cột, nhấn phím cách lần nữa để thả hoặc Esc để hủy. Chuyển chặng dùng menu thao tác của thẻ." } }}>
      <div className="queue-board">
        {columns.map((column) => {
          const list = byStatus.get(column.status) ?? [];
          const shown = column.status === "DONE" && !showAllDone ? list.slice(0, DONE_LIMIT) : list;
          const decision = active ? decisionFor(column.status) : null;
          const dropState = !active ? undefined : active.status === column.status ? "origin" : decision?.kind === "blocked" ? "blocked" : overStatus === column.status ? "over" : "valid";
          const dropLabel = active && active.status !== column.status && decision && decision.kind !== "blocked" ? decision.label : null;
          return (
            <Column key={column.status} status={column.status} title={column.title} count={list.length} collapsed={collapsed.includes(column.status)} onToggle={() => toggle(column.status)} dropState={dropState} dropLabel={dropLabel}>
              <SortableContext items={shown.map((item) => item.id)} strategy={verticalListSortingStrategy}>
                {shown.length === 0 ? <span className="queue-col-empty">Không có ai.</span> : shown.map((ticket) => (
                  <SortableTicket key={ticket.id} ticket={ticket} draggable={draggable(ticket)}>
                    <CardContent ticket={ticket} timing={timingOf(ticket)} paraclinicalEnabled={paraclinicalEnabled} menu={menuButton(ticket)} />
                  </SortableTicket>
                ))}
              </SortableContext>
              {column.status === "DONE" && list.length > DONE_LIMIT && <Button type="link" onClick={() => setShowAllDone((value) => !value)}>{showAllDone ? "Thu gọn" : `Xem tất cả (${list.length})`}</Button>}
            </Column>
          );
        })}
      </div>
      <DragOverlay>
        {active && <div className="queue-card queue-card-overlay" style={{ "--card-accent": STATUS_COLOR[active.status] } as CSSProperties}><CardContent ticket={active} timing={timingOf(active)} paraclinicalEnabled={paraclinicalEnabled} menu={null} /></div>}
      </DragOverlay>
    </DndContext>
  );
}
