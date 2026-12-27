"use client";

import { Alert, Form, Input, Modal, Typography } from "antd";
import { useState } from "react";
import { StopOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";

/**
 * Hộp thoại hủy phiếu kho đã xác nhận (D59): bắt buộc lý do ≥ 3 ký tự.
 * `onSubmit` ném lỗi thì giữ hộp thoại mở và hiện thông báo của server.
 */
export function VoidReasonModal({ open, title, description, onCancel, onSubmit }: { open: boolean; title: string; description: string; onCancel: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = reason.trim().length >= 3;

  async function submit() {
    if (!valid) { setError("Nhập lý do hủy (tối thiểu 3 ký tự)."); return; }
    setBusy(true); setError("");
    try { await onSubmit(reason.trim()); setReason(""); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể hủy phiếu."); }
    finally { setBusy(false); }
  }

  return (
    <Modal open={open} title={<ModalTitle icon={<StopOutlined />}>{title}</ModalTitle>} onCancel={() => { setReason(""); setError(""); onCancel(); }} onOk={() => void submit()} okText="Hủy phiếu" okButtonProps={{ danger: true, loading: busy, disabled: !valid }} cancelText="Giữ lại" destroyOnHidden centered>
      <Typography.Paragraph type="secondary">{description} Phiếu chuyển sang “Đã hủy”, bút toán gốc vẫn giữ trong thẻ kho kèm bút toán đảo.</Typography.Paragraph>
      {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 12 }} />}
      <Form layout="vertical"><Form.Item label="Lý do hủy" required><Input.TextArea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} autoFocus /></Form.Item></Form>
    </Modal>
  );
}
