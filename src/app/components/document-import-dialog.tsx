"use client";

import { DownloadOutlined, UploadOutlined } from "@ant-design/icons";
import { Button, Form, Input, Modal, Select, Space, Table, Typography } from "antd";
import { useMemo, useRef, useState } from "react";
import { useToast } from "@/app/toast";
import { ModalTitle } from "./modal-title";
import { STD_FORM_PROPS } from "./std-form";
import { downloadErrorRows, PreviewSummary, StatusTag, UploadStep, uploadForPreview, type ImportPreview, type PreviewRow } from "./import-dialog";

/**
 * Tạo phiếu kho NHÁP từ file Excel/CSV: tải lên -> xem trước từng dòng -> điền đầu phiếu -> tạo nháp qua đúng API tạo phiếu
 * hiện có. Phiếu chưa ghi kho: người dùng mở phiếu nháp, kiểm tra rồi bấm Xác nhận như phiếu tạo tay.
 */
export type DocumentImportKind = "receipt" | "count" | "transfer" | "dispatch";

const SPEC: Record<DocumentImportKind, { title: string; endpoint: string; needsReason: boolean }> = {
  receipt: { title: "phiếu nhập kho", endpoint: "/api/inventory/receipts", needsReason: false },
  count: { title: "phiếu kiểm kê", endpoint: "/api/inventory/count", needsReason: true },
  transfer: { title: "phiếu chuyển kho", endpoint: "/api/inventory/transfers", needsReason: true },
  dispatch: { title: "phiếu xuất kho", endpoint: "/api/inventory/dispatch", needsReason: true },
};

type Header = { reason?: string; notes?: string; dispatchType?: "HUY" | "TRA_NHA_CUNG_CAP"; supplierName?: string };

export function DocumentImportDialog({ kind, open, onClose, onCreated }: { kind: DocumentImportKind; open: boolean; onClose: () => void; onCreated: (item: { id: string; code?: string }) => void }) {
  const message = useToast();
  const spec = SPEC[kind];
  const [form] = Form.useForm<Header>();
  const dispatchType = Form.useWatch("dispatchType", form);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  // Khóa idempotency của lần tạo phiếu này: bấm Tạo lại (mạng chập chờn) không sinh hai phiếu.
  const idempotencyKey = useRef("");

  function reset() { setBusy(false); setError(""); setPreview(null); form.resetFields(); }
  function close() { reset(); onClose(); }

  async function read(file: File) {
    setBusy(true); setError("");
    const { preview: next, error: failure } = await uploadForPreview(kind, file);
    setBusy(false);
    if (!next) { setError(failure ?? "Không đọc được file."); return; }
    idempotencyKey.current = crypto.randomUUID();
    setPreview(next);
  }

  const lines = useMemo(() => (preview ? preview.rows.filter((row) => row.status === "ok").map((row) => row.values.line) : []), [preview]);

  async function create() {
    const header = await form.validateFields().catch(() => null);
    if (!header || !preview) return;
    setBusy(true);
    const body = kind === "receipt"
      ? { notes: header.notes || undefined, lines }
      : { reason: header.reason, ...(kind === "dispatch" ? { dispatchType: header.dispatchType, supplierName: header.supplierName || undefined } : {}), lines };
    try {
      const response = await fetch(spec.endpoint, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": idempotencyKey.current }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => null);
      if (!response.ok) { message.error(result?.error?.message ?? "Không tạo được phiếu nháp."); return; }
      const item = result?.item as { id: string; code?: string; receiptCode?: string; countCode?: string; transferCode?: string; dispatchCode?: string } | undefined;
      const code = item?.code ?? item?.receiptCode ?? item?.countCode ?? item?.transferCode ?? item?.dispatchCode;
      message.success(`Đã tạo ${spec.title} nháp${code ? ` ${code}` : ""} với ${lines.length} dòng. Kiểm tra rồi bấm Xác nhận để ghi kho.`);
      if (item) onCreated({ id: item.id, code });
      close();
    } catch {
      message.error("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open} onCancel={close} centered destroyOnHidden width="min(940px, calc(100vw - 32px))"
      title={<ModalTitle icon={<UploadOutlined />}>{`Tạo ${spec.title} từ Excel`}</ModalTitle>}
      footer={preview ? (
        <Space wrap>
          {preview.counts.error > 0 && <Button icon={<DownloadOutlined />} onClick={() => downloadErrorRows(preview.rows, `dong-loi-${kind}.csv`)}>Tải danh sách dòng lỗi</Button>}
          <Button onClick={reset} disabled={busy}>Chọn file khác</Button>
          <Button type="primary" loading={busy} disabled={lines.length === 0} onClick={() => void create()}>Tạo phiếu nháp ({lines.length} dòng)</Button>
        </Space>
      ) : null}
    >
      <div className="std-form-scroll" style={{ display: "grid", gap: 12 }}>
        {!preview && <UploadStep kind={kind} busy={busy} error={error} onFile={(file) => void read(file)} />}
        {preview && (
          <>
            <PreviewSummary preview={preview} />
            <Table<PreviewRow>
              size="small" rowKey="rowNumber" dataSource={preview.rows} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 700 }}
              columns={[
                { title: "Dòng", dataIndex: "rowNumber", width: 64 },
                { title: "Trạng thái", dataIndex: "status", width: 96, render: (status: PreviewRow["status"]) => <StatusTag status={status} /> },
                { title: "Nội dung", dataIndex: "summary", ellipsis: true },
                { title: "Lỗi", key: "errors", width: 340, render: (_: unknown, row: PreviewRow) => <Typography.Text type="danger" style={{ fontSize: 13 }}>{row.errors.join(" ")}</Typography.Text> },
              ]}
            />
            {lines.length > 0 && (
              <Form {...STD_FORM_PROPS} form={form} initialValues={{ dispatchType: "HUY" }}>
                <h3 className="std-section">Thông tin phiếu</h3>
                {kind === "dispatch" && (
                  <Form.Item name="dispatchType" label="Loại xuất" rules={[{ required: true }]}>
                    <Select options={[{ value: "HUY", label: "Xuất hủy" }, { value: "TRA_NHA_CUNG_CAP", label: "Trả nhà cung cấp" }]} />
                  </Form.Item>
                )}
                {kind === "dispatch" && dispatchType === "TRA_NHA_CUNG_CAP" && (
                  <Form.Item name="supplierName" label="Nhà cung cấp" rules={[{ required: true, whitespace: true, message: "Trả nhà cung cấp cần tên nhà cung cấp." }]}>
                    <Input maxLength={200} />
                  </Form.Item>
                )}
                {spec.needsReason
                  ? <Form.Item name="reason" label="Lý do" rules={[{ required: true, whitespace: true, message: "Nhập lý do." }]}><Input maxLength={2000} placeholder="Ví dụ: kiểm kê cuối tháng" /></Form.Item>
                  : <Form.Item name="notes" label="Ghi chú"><Input maxLength={2000} placeholder="Ví dụ: tồn đầu kỳ khi chuyển sang hệ thống" /></Form.Item>}
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  Chỉ {lines.length} dòng hợp lệ được đưa vào phiếu. Ngày phiếu là hôm nay, sửa được trên phiếu nháp. Phiếu chưa ghi kho cho tới khi bạn bấm Xác nhận.
                </Typography.Text>
              </Form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
