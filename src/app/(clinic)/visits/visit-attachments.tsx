"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Flex, Popconfirm, Typography } from "antd";
import { DeleteOutlined, FileTextOutlined, UploadOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";

const { Text } = Typography;
const MAX_FILES = 10;
type VisitFile = { id: string; orderId: string | null; fileName: string; contentType: string; url: string; thumbnailUrl: string };

/** Ảnh và tệp đính kèm chung của phiếu (tệp kết quả cận lâm sàng hiện ở nhóm Cận lâm sàng). Chế độ sửa cho tải lên và xóa. */
export function VisitAttachments({ visitId, editing }: { visitId: string; editing: boolean }) {
  const [files, setFiles] = useState<VisitFile[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/attachments`);
    if (response.ok) setFiles(((await response.json()).items as VisitFile[]).filter((file) => !file.orderId));
  }, [visitId]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  async function upload(file: File) {
    setBusy(true); setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/attachments`, { method: "POST", body: form });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? "Không thể tải tệp lên.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải tệp lên."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  async function remove(file: VisitFile) {
    const response = await fetchWithRefresh(`/api/clinical/visits/${visitId}/attachments/${file.id}`, { method: "DELETE" });
    if (!response.ok) { setError((await response.json().catch(() => null))?.error?.message ?? "Không thể xóa tệp."); return; }
    await load();
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      {files.length === 0 ? <Text type="secondary">Chưa có tệp đính kèm.</Text> : (
        <Flex gap={12} wrap>
          {files.map((file) => (
            <div key={file.id} style={{ display: "grid", gap: 4, width: 96, textAlign: "center", position: "relative" }}>
              <a href={file.url} target="_blank" rel="noopener noreferrer" title={file.fileName} style={{ display: "grid", gap: 4 }}>
                {file.contentType === "application/pdf" ? <span style={{ display: "grid", placeItems: "center", height: 72, border: "1px solid var(--line)", borderRadius: 8, fontSize: 28 }}><FileTextOutlined /></span>
                  // eslint-disable-next-line @next/next/no-img-element -- ảnh đính kèm từ API riêng, không qua trình tối ưu ảnh của Next
                  : <img src={file.thumbnailUrl} alt={file.fileName} style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 8, border: "1px solid var(--line)" }} />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12 }}>{file.fileName}</span>
              </a>
              {editing && (
                <Popconfirm title="Xóa tệp này?" okText="Xóa" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => void remove(file)}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Xóa ${file.fileName}`} style={{ position: "absolute", top: 2, right: 2, background: "var(--surface)" }} />
                </Popconfirm>
              )}
            </div>
          ))}
        </Flex>
      )}
      {editing && (
        <div>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); }} />
          <Button icon={<UploadOutlined />} loading={busy} disabled={files.length >= MAX_FILES} onClick={() => input.current?.click()}>Tải tệp lên</Button>
          <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>Ảnh JPG, PNG, WebP hoặc PDF, tối đa 10 MB, tối đa {MAX_FILES} tệp.</Text>
        </div>
      )}
    </div>
  );
}
