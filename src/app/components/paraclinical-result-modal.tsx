"use client";

import { STD_FORM_PROPS } from "@/app/components/std-form";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Checkbox, Form, Input, Modal, Space } from "antd";
import { CameraOutlined, DeleteOutlined, EditOutlined, UploadOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";
import { ScreenCaptureModal } from "@/app/components/screen-capture-modal";

/** `initialDescription`: mô tả sẵn có (mặc định lấy từ mô tả mẫu của dịch vụ, kỹ thuật viên chỉnh lại được); `initialText`: kết luận. */
export type ResultTarget = { visitId: string; orderId: string; title: string; initialDescription: string; initialText: string };
type OrderFile = { id: string; orderId: string | null; fileName: string; contentType: string; url: string; thumbnailUrl: string; printSelected: boolean };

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
  const [captureOpen, setCaptureOpen] = useState(false);
  const [capturedCount, setCapturedCount] = useState(0);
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

  async function capture(file: File) {
    if (!target) return;
    const form = new FormData();
    form.append("file", file); form.append("orderId", target.orderId);
    const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/attachments`, { method: "POST", body: form });
    if (!response.ok) throw new Error(await readError(response, "Không thể lưu ảnh."));
    setCapturedCount((count) => count + 1);
    await loadFiles(target.visitId, target.orderId);
  }

  async function togglePrint(file: OrderFile, printSelected: boolean) {
    if (!target) return;
    setFiles((current) => current.map((item) => item.id === file.id ? { ...item, printSelected } : item));
    const response = await fetchWithRefresh(`/api/clinical/visits/${target.visitId}/attachments/${file.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ printSelected }) });
    if (!response.ok) { setError(await readError(response, "Không thể đổi lựa chọn ảnh in.")); await loadFiles(target.visitId, target.orderId); }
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
      centered open onCancel={onClose} destroyOnHidden width={720}
      title={<ModalTitle icon={<EditOutlined />}>Kết quả {target.title}</ModalTitle>}
      okText="Lưu kết quả" cancelText="Đóng" okButtonProps={{ loading: busy, disabled: !text.trim() }} onOk={() => void save()}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Form {...STD_FORM_PROPS}>
        <Form.Item label="Mô tả tổn thương">
          <Input.TextArea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={10000} autoSize={{ minRows: 6, maxRows: 16 }} placeholder="Mô tả từng cơ quan, vị trí, kích thước..." />
        </Form.Item>
        <Form.Item label="Kết luận" required>
          <Input.TextArea value={text} onChange={(event) => setText(event.target.value)} maxLength={5000} autoSize={{ minRows: 2, maxRows: 6 }} showCount />
        </Form.Item>
        <Form.Item label="Tệp đính kèm (ảnh hoặc PDF)" style={{ marginBottom: 0 }}>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
          <Space wrap>
            <Button type="primary" icon={<CameraOutlined />} onClick={() => { setCapturedCount(0); setCaptureOpen(true); }}>Chụp từ máy siêu âm</Button>
            <Button icon={<UploadOutlined />} loading={busy} onClick={() => input.current?.click()}>Tải tệp lên</Button>
          </Space>
          {files.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10, marginTop: 10, maxHeight: 320, overflowY: "auto" }}>
              {files.map((file) => {
                const image = file.contentType.startsWith("image/");
                return (
                  <div key={file.id} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 6, display: "grid", gap: 4, opacity: image && !file.printSelected ? 0.55 : 1 }}>
                    <a href={file.url} target="_blank" rel="noopener noreferrer" title={file.fileName} style={{ display: "block" }}>
                      {image
                        // eslint-disable-next-line @next/next/no-img-element -- ảnh kết quả từ API riêng, không qua trình tối ưu ảnh của Next
                        ? <img src={file.thumbnailUrl} alt={file.fileName} style={{ width: "100%", height: 96, objectFit: "cover", borderRadius: 6 }} />
                        : <span style={{ display: "block", height: 96, lineHeight: "96px", textAlign: "center" }}>PDF</span>}
                    </a>
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                      {image ? <Checkbox checked={file.printSelected} onChange={(event) => void togglePrint(file, event.target.checked)}>In</Checkbox> : <span style={{ color: "var(--muted)", fontSize: 12 }}>Không in</span>}
                      <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label={`Xóa ${file.fileName}`} onClick={() => void remove(file)} />
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {files.some((file) => file.contentType.startsWith("image/")) && <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 6 }}>Tích “In” ở ảnh nào thì ảnh đó mới lên phiếu in kết quả.</div>}
        </Form.Item>
      </Form>
      <ScreenCaptureModal open={captureOpen} onClose={() => setCaptureOpen(false)} onCapture={capture} captured={capturedCount} />
    </Modal>
  );
}
