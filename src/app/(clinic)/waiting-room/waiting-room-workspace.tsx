"use client";

import { fetchWithRefresh } from "@/app/api-client";
import { visitLinkFrom } from "@/shared/visit-back";
import { CellStack } from "@/app/components/cell-stack";
import { ClinicTable } from "@/app/components/clinic-table";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Form, Modal, Popconfirm, Select, Tabs, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { DollarOutlined, FileTextOutlined, PlusOutlined, PrinterOutlined, RollbackOutlined, SearchOutlined, SoundOutlined, CloseCircleOutlined } from "@ant-design/icons";
import { QuickPatientModal } from "@/app/components/quick-patient-modal";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { CollectPaymentModal, VoidPaymentModal, money, type PayTarget } from "@/app/components/payment-dialogs";
import { useCan, useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { applyOrder } from "@/shared/queue-order";
import { formatClinicTime, formatDuration, minutesBetween, waitTone, type WaitTone } from "@/shared/queue-timing";
import { QueueBoard } from "./queue-board";
import { STATUS_COLOR, STATUS_LABEL, type DisplayStatus, type PatientOption, type Ticket } from "./queue-types";

const POLL_MS = 15_000;
const CLOCK_MS = 30_000;
const TONE_COLOR: Record<WaitTone, string> = { normal: "var(--muted)", warn: "var(--warning)", danger: "var(--danger)" };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

export function WaitingRoomWorkspace() {
  const { message, modal } = App.useApp();
  const subscriptionReadOnly = useWriteLocked("queue.manage", useSubscriptionReadOnly());
  const can = useCan();
  const canOpenVisit = can("visit.view");
  const canCollect = can("payment.collect");
  const canVoid = can("payment.void");
  const [cashierEnabled, setCashierEnabled] = useState(false);
  const [paraclinicalEnabled, setParaclinicalEnabled] = useState(false);
  // Nhóm dữ liệu bị che theo quyền (server trả về): thiếu Chi phí thì không hiện số tiền.
  const [moneyHidden, setMoneyHidden] = useState(false);
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [voidTarget, setVoidTarget] = useState<{ visitId: string; label: string } | null>(null);
  const [items, setItems] = useState<Ticket[]>([]);
  const [view, setView] = useState<"board" | "list">("board");
  // Đồng hồ cập nhật phía trình duyệt; khởi tạo bằng 0 rồi gán trong effect để HTML server/client không lệch nhau.
  const [now, setNow] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [patientId, setPatientId] = useState<string | undefined>();
  const [searchText, setSearchText] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  // Đóng danh sách thả xuống của ô chọn bệnh nhân trước khi mở form tạo nhanh để nó không nằm đè lên popup.
  const [selectOpen, setSelectOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const openQuick = () => { setQuickName(searchText); setSelectOpen(false); setQuickOpen(true); };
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
      setParaclinicalEnabled(body.paraclinicalEnabled === true);
      setMoneyHidden(Array.isArray(body.hiddenGroups) && body.hiddenGroups.includes("billing"));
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

  async function act(ticket: Ticket, action: "call" | "uncall" | "cancel") {
    try {
      const response = await fetchWithRefresh(`/api/clinical/queue/${ticket.id}/${action}`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể thực hiện thao tác."));
      message.success(action === "call" ? `Đã gọi số ${ticket.number}.` : action === "uncall" ? `Đã hoàn gọi số ${ticket.number}, về chờ khám.` : `Đã hủy số ${ticket.number}.`);
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể thực hiện thao tác."); }
    void load();
  }

  const openPay = (ticket: Ticket) => setPayTarget({ visitId: ticket.visitId, label: `số ${ticket.number}`, patientCode: ticket.patient.patientCode, due: ticket.amountDue, paid: ticket.paid, paymentCount: ticket.regularPaymentCount });
  // Thu trước tiền cận lâm sàng: phần phải thu là số còn thiếu của các chỉ định thu trước (phiếu còn nháp nên chưa có phí khám và toa).
  const openPrepay = (ticket: Ticket) => setPayTarget({ visitId: ticket.visitId, label: `số ${ticket.number}`, patientCode: ticket.patient.patientCode, due: ticket.prepayOutstanding, paid: 0, paymentCount: 0, prepay: true });
  const openVoid = (ticket: Ticket) => setVoidTarget({ visitId: ticket.visitId, label: `số ${ticket.number}` });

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
  const timingOf = (ticket: Ticket): { text: string; tone: WaitTone; note?: string } => {
    if (ticket.status === "DONE" && ticket.completedAt) {
      const examined = ticket.calledAt ? ` · khám ${formatDuration(minutesBetween(ticket.calledAt, ticket.completedAt))}` : "";
      const paid = moneyHidden ? "" : ticket.paid > 0 ? `Đã thu ${money(ticket.paid)}` : ticket.paymentCount > 0 ? "Ghi nợ toàn bộ" : "";
      return { text: `Xong ${formatClinicTime(ticket.completedAt)}${examined}`, tone: "normal", note: paid || undefined };
    }
    if (!now) return { text: "", tone: "normal" };
    if (ticket.status === "AWAITING_PAYMENT" && ticket.completedAt) { const minutes = minutesBetween(ticket.completedAt, now); return { text: `Chờ thu ${formatDuration(minutes)}`, tone: waitTone(minutes), note: moneyHidden ? undefined : money(ticket.amountDue) }; }
    if (ticket.status === "WAITING") { const minutes = minutesBetween(ticket.createdAt, now); return { text: `Chờ ${formatDuration(minutes)}`, tone: waitTone(minutes) }; }
    if (ticket.status === "IN_PARACLINICAL" && ticket.paraclinicalSince) { const minutes = minutesBetween(ticket.paraclinicalSince, now); return { text: `Cận lâm sàng ${formatDuration(minutes)}`, tone: waitTone(minutes) }; }
    if (ticket.status === "IN_PROGRESS" && ticket.calledAt) return { text: `Khám ${formatDuration(minutesBetween(ticket.calledAt, now))}`, tone: "normal" };
    return { text: "", tone: "normal" };
  };
  const columns: ColumnsType<Ticket> = [
    { title: "Số", dataIndex: "number", width: 80, render: (value: number) => <strong style={{ fontSize: 20, color: "var(--primary-dark)" }}>{value}</strong> },
    { title: "Bệnh nhân", dataIndex: "patient", render: (patient: PatientOption) => <CellStack primary={patient.fullName} secondary={`${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}`} /> },
    { title: "Nguồn", dataIndex: "appointmentCode", width: 160, render: (code: string | null) => code ?? <span style={{ color: "var(--muted)" }}>Vãng lai</span> },
    { title: "Trạng thái", dataIndex: "status", width: 130, render: (status: DisplayStatus) => <Tag style={{ color: STATUS_COLOR[status], borderColor: STATUS_COLOR[status], background: "transparent" }}>{STATUS_LABEL[status]}</Tag> },
    { title: "Thời gian", key: "timing", width: 210, render: (_value: unknown, ticket: Ticket) => { const timing = timingOf(ticket); return <span style={{ color: TONE_COLOR[timing.tone] }}>{[timing.text, timing.note].filter(Boolean).join(" · ")}</span>; } },
    {
      title: "", key: "actions", width: 140, align: "right",
      render: (_value, ticket) => {
        const open = ticket.status === "WAITING" || ticket.status === "IN_PROGRESS";
        return (
          <span className="row-actions">
            {ticket.status === "WAITING" && <Tooltip title="Gọi số"><Button type="text" icon={<SoundOutlined />} disabled={subscriptionReadOnly} aria-label={`Gọi số ${ticket.number}`} onClick={() => void act(ticket, "call")} /></Tooltip>}
            <Tooltip title="Mở phiếu khám"><Link href={visitLinkFrom(ticket.visitId, "/waiting-room")} aria-label={`Mở phiếu khám của số ${ticket.number}`}><Button type="text" icon={<FileTextOutlined />} /></Link></Tooltip>
            {ticket.status === "AWAITING_PAYMENT" && canCollect && <Tooltip title="Thu tiền"><Button type="text" icon={<DollarOutlined />} disabled={subscriptionReadOnly} aria-label={`Thu tiền số ${ticket.number}`} onClick={() => openPay(ticket)} /></Tooltip>}
            {ticket.status === "DONE" && ticket.outstanding > 0 && canCollect && <Tooltip title="Thu nợ"><Button type="text" icon={<DollarOutlined />} disabled={subscriptionReadOnly} aria-label={`Thu nợ số ${ticket.number}`} onClick={() => openPay(ticket)} /></Tooltip>}
            {ticket.status === "DONE" && ticket.outstanding > 0 && canCollect && <Button size="small" icon={<DollarOutlined />} disabled={subscriptionReadOnly} onClick={() => openPay(ticket)}>Thu nợ</Button>}
          {ticket.status === "DONE" && ticket.paid > 0 && <Tooltip title="In phiếu thu"><a href={`/visits/${ticket.visitId}/receipt`} target="_blank" rel="noopener noreferrer" aria-label={`In phiếu thu của số ${ticket.number}`}><Button type="text" icon={<PrinterOutlined />} /></a></Tooltip>}
            {ticket.status === "DONE" && ticket.paymentCount > 0 && canVoid && <Tooltip title="Hủy khoản thu"><Button type="text" danger icon={<RollbackOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy khoản thu số ${ticket.number}`} onClick={() => openVoid(ticket)} /></Tooltip>}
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

  /** Kéo thả đổi thứ tự trong một cột: cập nhật ngay trên màn hình rồi lưu; lỗi thì tải lại để khớp với server. */
  async function reorder(status: DisplayStatus, ids: string[]) {
    setItems((previous) => applyOrder(previous, ids));
    try {
      const response = await fetchWithRefresh("/api/clinical/queue/reorder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, ids }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lưu thứ tự."));
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể lưu thứ tự."); }
    void load();
  }

  const confirmCancel = (ticket: Ticket) => modal.confirm({ title: `Hủy số ${ticket.number}?`, content: ticket.patient.fullName, okText: "Hủy số", cancelText: "Đóng", okButtonProps: { danger: true }, onOk: () => act(ticket, "cancel") });
  const boardCan = { manage: !subscriptionReadOnly, collect: canCollect && !subscriptionReadOnly, void: canVoid && !subscriptionReadOnly, openVisit: canOpenVisit };

  return (
    <div>
      <Tabs
        activeKey={view} onChange={(key) => setView(key as "board" | "list")}
        items={[{ key: "board", label: "Bảng" }, { key: "list", label: "Danh sách" }]}
        tabBarExtraContent={<button type="button" className="gcal-pill gcal-pill-primary gcal-create" disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => { setPatientId(undefined); setPatientOptions([]); setFormError(""); setModalOpen(true); }}><PlusOutlined /> Lấy số</button>}
      />
      <div style={{ marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>Đang chờ <strong style={{ color: "var(--ink)" }}>{count("WAITING")}</strong> · Đang khám <strong style={{ color: "var(--ink)" }}>{count("IN_PROGRESS")}</strong> · {paraclinicalEnabled && <>Cận lâm sàng <strong style={{ color: "var(--ink)" }}>{count("IN_PARACLINICAL")}</strong> · </>}{cashierEnabled && <>Chờ thu ngân <strong style={{ color: "var(--ink)" }}>{count("AWAITING_PAYMENT")}</strong> · </>}Xong <strong style={{ color: "var(--ink)" }}>{count("DONE")}</strong></span>
      </div>
      {loadError && <Alert type="error" showIcon title={loadError} style={{ marginBottom: 12 }} />}
      {view === "board" ? (
        <QueueBoard
          items={items} cashierEnabled={cashierEnabled} paraclinicalEnabled={paraclinicalEnabled} can={boardCan} timingOf={timingOf}
          callbacks={{ call: (ticket) => void act(ticket, "call"), uncall: (ticket) => void act(ticket, "uncall"), cancel: confirmCancel, pay: openPay, prepay: openPrepay, voidPayment: openVoid, reorder: (status, ids) => void reorder(status, ids) }}
          onDraggingChange={(value) => { dragging.current = value; }}
        />
      ) : (
        <ClinicTable<Ticket> className="list-table" rowKey="id" loading={loading} columns={columns} dataSource={items} pagination={false} locale={{ emptyText: "Chưa có ai trong phòng chờ hôm nay." }} />
      )}

      <CollectPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onDone={() => { setPayTarget(null); void load(); }} />
      <VoidPaymentModal target={voidTarget} onClose={() => setVoidTarget(null)} onDone={() => { setVoidTarget(null); void load(); }} />

      <Modal
        open={modalOpen} onCancel={() => setModalOpen(false)} destroyOnHidden centered width={560}
        title={<ModalTitle icon={<PlusOutlined />}>Lấy số thứ tự</ModalTitle>}
        okText="Cấp số" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void takeNumber()}
      >
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 12 }} />}
        <Form {...STD_FORM_PROPS}>
          <Form.Item label="Bệnh nhân" required>
            <Select
              showSearch filterOption={false} value={patientId} open={selectOpen} onOpenChange={setSelectOpen} onChange={setPatientId} onSearch={(value) => { setSearchText(value); searchPatients(value); }} suffixIcon={<SearchOutlined />}
              placeholder="Gõ tên, mã hồ sơ hoặc SĐT"
              notFoundContent={searchText.trim() && can("patient.manage") ? <div style={{ padding: "6px 12px" }}><span style={{ color: "var(--muted)" }}>Không thấy hồ sơ. </span><a role="button" onClick={openQuick}>+ Thêm mới</a></div> : null}
              popupRender={(menu) => (<>{menu}{patientOptions.length > 0 && can("patient.manage") && <div style={{ borderTop: "1px solid var(--line)", padding: "6px 12px" }}><a role="button" onClick={openQuick}>+ Thêm mới</a></div>}</>)}
              options={patientOptions.map((patient) => ({ value: patient.id, label: `${patient.fullName} · ${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` }))}
            />
          </Form.Item>
        </Form>
      </Modal>
      <QuickPatientModal
        open={quickOpen} initialName={quickName} onClose={() => setQuickOpen(false)}
        onDone={(patient) => { setPatientOptions([{ id: patient.id, patientCode: patient.patientCode, fullName: patient.fullName, phoneRaw: patient.phoneRaw }]); setPatientId(patient.id); setQuickOpen(false); message.success(`Đã chọn hồ sơ ${patient.fullName} (${patient.patientCode}).`); }}
      />
    </div>
  );
}
