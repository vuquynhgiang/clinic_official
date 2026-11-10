"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, App, Checkbox, Form, Input, InputNumber, Modal, Radio, Select } from "antd";
import { DollarOutlined, RollbackOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";

export type PaymentMethod = "CASH" | "TRANSFER" | "CARD";
export const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" };
export const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

/** `prepay`: thu trước tiền cận lâm sàng khi phiếu còn nháp: luôn thu đủ phần còn thiếu, không thu một phần hay ghi nợ. */
export type PayTarget = { visitId: string; label: string; patientCode?: string; due: number; paid: number; paymentCount: number; prepay?: boolean };

/**
 * Thu tiền một lượt khám: mặc định thu đủ phần còn phải thu. Nhập thấp hơn ở lần thu đầu thì phải tick xác nhận ghi nợ phần còn lại; 0 đồng là
 * ghi nợ toàn bộ và bắt buộc có lý do. Các lần thu nợ sau chỉ cần số tiền không vượt phần còn nợ.
 */
export function CollectPaymentModal({ target, onClose, onDone }: { target: PayTarget | null; onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [leaveDebt, setLeaveDebt] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Một khóa idempotency cho mỗi lần mở: bấm lại hoặc mạng chập chờn không thu hai lần.
  const key = useRef("");

  useEffect(() => {
    if (!target) return;
    key.current = crypto.randomUUID();
    const timer = window.setTimeout(() => { setAmount(target.due - target.paid); setMethod("CASH"); setLeaveDebt(false); setNote(""); setError(""); }, 0);
    return () => window.clearTimeout(timer);
  }, [target]);

  if (!target) return <Modal open={false} />;
  const outstanding = target.due - target.paid;
  const first = target.paymentCount === 0;
  const remaining = outstanding - amount;
  const partial = remaining > 0;
  const prepay = target.prepay === true;
  const free = target.due === 0 && !prepay;
  const zero = amount === 0;
  const blocked = !free && ((partial && first && !leaveDebt) || (zero && !note.trim()) || (zero && !first));

  async function submit() {
    if (!target) return;
    setBusy(true); setError("");
    try {
      const body = prepay ? { method, amount: outstanding } : free ? { amount: 0 } : { ...(zero ? {} : { method }), amount, ...(partial && first ? { leaveDebt: true } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
      const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/payment`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key.current }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response, "Không thể thu tiền."));
      message.success(prepay ? "Đã thu tiền cận lâm sàng." : free ? "Đã xác nhận không thu." : zero ? "Đã ghi nợ toàn bộ." : "Đã thu tiền.");
      onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể thu tiền."); }
    finally { setBusy(false); }
  }

  return (
    <Modal
      open onCancel={onClose} destroyOnHidden width={460}
      title={<ModalTitle icon={<DollarOutlined />}>{prepay ? "Thu trước cận lâm sàng" : first ? "Thu tiền" : "Thu nợ"} {target.label}</ModalTitle>}
      okText={free ? "Xác nhận không thu" : zero ? "Ghi nợ toàn bộ" : "Xác nhận đã thu"} cancelText="Đóng" okButtonProps={{ loading: busy, disabled: blocked }} onOk={() => void submit()}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <div style={{ display: "grid", gap: 12 }}>
        {target.patientCode && <span style={{ color: "var(--muted)", fontSize: 12 }}>{target.patientCode}</span>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 4 }}>
          <span>{prepay ? "Tiền cận lâm sàng" : "Tổng phải thu"}</span><strong style={{ textAlign: "right" }}>{money(target.due)}</strong>
          {target.paid > 0 && <><span>Đã thu</span><strong style={{ textAlign: "right" }}>{money(target.paid)}</strong></>}
          <span>{target.paid > 0 ? "Còn phải thu" : "Số tiền phải thu"}</span><strong style={{ textAlign: "right", fontSize: 20, color: "var(--primary-dark)" }}>{money(outstanding)}</strong>
        </div>
        {free ? <Alert type="info" showIcon title="Phiếu này không có khoản phải thu (0 đồng)." /> : <Form layout="vertical" requiredMark={false}>
          <Form.Item label={<span>Số tiền thu lần này <span style={{ color: "var(--danger)" }}>*</span></span>}>
            <InputNumber
              disabled={prepay} style={{ width: "100%" }} min={first ? 0 : 1} max={outstanding} step={1000} precision={0} value={amount} suffix="đ"
              formatter={(value) => `${value ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, ".")} parser={(value) => Number((value ?? "").replace(/\./g, ""))}
              onChange={(value) => setAmount(Math.min(Math.max(Number(value ?? 0), first ? 0 : 1), outstanding))}
            />
          </Form.Item>
          {!zero && (
            <Form.Item label={<span>Hình thức <span style={{ color: "var(--danger)" }}>*</span></span>}>
              <Select value={method} onChange={setMethod} options={(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((value) => ({ value, label: METHOD_LABEL[value] }))} />
            </Form.Item>
          )}
          {partial && first && !prepay && (
            <Form.Item>
              <Checkbox checked={leaveDebt} onChange={(event) => setLeaveDebt(event.target.checked)}>Xác nhận ghi nợ phần còn lại <strong>{money(remaining)}</strong></Checkbox>
            </Form.Item>
          )}
          {(zero || partial) && !prepay && (
            <Form.Item label={zero ? <span>Lý do ghi nợ <span style={{ color: "var(--danger)" }}>*</span></span> : "Ghi chú"} style={{ marginBottom: 0 }}>
              <Input.TextArea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={2} />
            </Form.Item>
          )}
        </Form>}
      </div>
    </Modal>
  );
}

type PaymentInfo = { payments: Array<{ id: string; receiptCode: string | null; amount: number; method: PaymentMethod | null; note: string | null; paidAt: string }> };

/** Hủy một khoản thu: lượt khám có nhiều khoản thì chọn khoản cần hủy; bắt buộc lý do. */
export function VoidPaymentModal({ target, onClose, onDone }: { target: { visitId: string; label: string } | null; onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [payments, setPayments] = useState<PaymentInfo["payments"]>([]);
  const [paymentId, setPaymentId] = useState<string | undefined>();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");

  useEffect(() => {
    if (!target) return;
    key.current = crypto.randomUUID();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setReason(""); setError(""); setPayments([]); setPaymentId(undefined);
      void fetchWithRefresh(`/api/clinical/visits/${target.visitId}/payment`).then(async (response) => {
        if (!response.ok) throw new Error(await readError(response, "Không thể tải các khoản thu."));
        const info = await response.json() as PaymentInfo;
        if (cancelled) return;
        setPayments(info.payments);
        setPaymentId(info.payments.length === 1 ? info.payments[0].id : undefined);
      }).catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Không thể tải các khoản thu."); });
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [target]);

  if (!target) return <Modal open={false} />;

  async function submit() {
    if (!target) return;
    setBusy(true); setError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/payment/void`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key.current }, body: JSON.stringify({ reason, ...(paymentId ? { paymentId } : {}) }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể hủy khoản thu."));
      message.success("Đã hủy khoản thu.");
      onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể hủy khoản thu."); }
    finally { setBusy(false); }
  }

  return (
    <Modal
      open onCancel={onClose} destroyOnHidden width={460}
      title={<ModalTitle icon={<RollbackOutlined />}>Hủy khoản thu {target.label}</ModalTitle>}
      okText="Hủy khoản thu" cancelText="Đóng" okButtonProps={{ danger: true, loading: busy, disabled: !reason.trim() || !paymentId }} onOk={() => void submit()}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Form layout="vertical" requiredMark={false}>
        {payments.length > 1 && (
          <Form.Item label={<span>Khoản thu cần hủy <span style={{ color: "var(--danger)" }}>*</span></span>}>
            <Radio.Group value={paymentId} onChange={(event) => setPaymentId(event.target.value)} style={{ display: "grid", gap: 4 }}>
              {payments.map((payment) => <Radio key={payment.id} value={payment.id}>{money(payment.amount)} · {payment.method ? METHOD_LABEL[payment.method] : "Ghi nợ"} · {payment.receiptCode ?? "không có phiếu"}</Radio>)}
            </Radio.Group>
          </Form.Item>
        )}
        <Form.Item label={<span>Lý do <span style={{ color: "var(--danger)" }}>*</span></span>} extra="Hủy hết khoản thu mới mở lại hoặc hủy được phiếu khám. Tiền đã nhận cần hoàn lại cho bệnh nhân ngoài hệ thống." style={{ marginBottom: 0 }}>
          <Input.TextArea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
