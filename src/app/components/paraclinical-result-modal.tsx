"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Form, Input, Modal } from "antd";
import { DeleteOutlined, EditOutlined, UploadOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";

/** `initialDescription`: mô tả sẵn có (mặc định lấy từ mô tả mẫu của dịch vụ, kỹ thuật viên chỉnh lại được); `initialText`: kết luận. */
export type ResultTarget = { visitId: string; orderId: string; title: string; initialDescription: string; initialText: string };
type OrderFile = { id: string; orderId: string | null; fileName: string; url: string };

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

/** Ghi hoặc sửa kết quả cận lâm sàng (văn bản + tệp ảnh/PDF gắn vào chỉ định). Dùng ở thẻ trên phiếu khám và ở màn làm việc của kỹ thuật viên. */
export function ParaclinicalResultModal({ target, onClose, onSaved }: { target: ResultTarget | null; onClose: () => void; onSaved: () => void }) {
  const [description, setDescription] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<OrderFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  async function loadFiles(visitId: string, orderId: string) {
    const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/attachments`);
    if (response.ok) setFiles(((await response.json()).items as OrderFile[]).filter((file) => file.orderId === orderId));
  }

  useEffect(() => {
    if (!target) return;
    const timer = window.setTimeout(() => { setDescription(target.initialDescription); setText(target.initialText); setError(""); setFiles([]); void loadFiles(target.visitId, target.orderId); }, 0);
    return () => window.clearTimeout(timer);
  }, [target]);

  if (!target) return <Modal open={false} />;

  async function upload(file: File) {
    if (!target) return;
    setBusy(true); setError("");
    try {
      const form = new FormData();
      form.append("file", file); form.append("orderId", target.orderId);
      const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/attachments`, { method: "POST", body: form });
      if (!response.ok) throw new Error(await readError(response, "Không thể tải tệp lên."));
      await loadFiles(target.visitId, target.orderId);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải tệp lên."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  async function remove(file: OrderFile) {
    if (!target) return;
    const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/attachments/${file.id}`, { method: "DELETE" });
    if (!response.ok) { setError(await readError(response, "Không thể xóa tệp.")); return; }
    await loadFiles(target.visitId, target.orderId);
  }

  async function save() {
    if (!target) return;
    setBusy(true); setError("");
    try {
      const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/paraclinical-orders/${target.orderId}/result`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ resultText: text, resultDescription: description }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lưu kết quả."));
      onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể lưu kết quả."); }
    finally { setBusy(false); }
  }

  return (
    <Modal
      open onCancel={onClose} destroyOnHidden width={720}
      title={<ModalTitle icon={<EditOutlined />}>Kết quả {target.title}</ModalTitle>}
      okText="Lưu kết quả" cancelText="Đóng" okButtonProps={{ loading: busy, disabled: !text.trim() }} onOk={() => void save()}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Form layout="vertical" requiredMark={false}>
        <Form.Item label="Mô tả tổn thương">
          <Input.TextArea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={10000} autoSize={{ minRows: 6, maxRows: 16 }} placeholder="Mô tả từng cơ quan, vị trí, kích thước..." />
        </Form.Item>
        <Form.Item label={<span>Kết luận <span style={{ color: "var(--danger)" }}>*</span></span>}>
          <Input.TextArea value={text} onChange={(event) => setText(event.target.value)} maxLength={5000} autoSize={{ minRows: 2, maxRows: 6 }} showCount />
        </Form.Item>
        <Form.Item label="Tệp đính kèm (ảnh hoặc PDF)" style={{ marginBottom: 0 }}>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
          <Button icon={<UploadOutlined />} loading={busy} onClick={() => input.current?.click()}>Tải tệp lên</Button>
          <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
            {files.map((file) => (
              <span key={file.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <a href={file.url} target="_blank" rel="noopener noreferrer">{file.fileName}</a>
                <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label={`Xóa ${file.fileName}`} onClick={() => void remove(file)} />
              </span>
            ))}
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}
