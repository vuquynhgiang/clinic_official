"use client";

import { DownloadOutlined, InboxOutlined, UploadOutlined } from "@ant-design/icons";
import { Button, Modal, Segmented, Select, Space, Table, Tag, Typography, Upload } from "antd";
import { useMemo, useState, type ReactNode } from "react";
import { useToast } from "@/app/toast";
import { ModalTitle } from "./modal-title";

/**
 * Nhập file (.xlsx/.csv) dùng chung: tải lên -> xem trước từng dòng (hợp lệ / trùng / lỗi) -> xác nhận -> kết quả.
 * Hộp thoại chỉ hiển thị và gom lựa chọn; mọi kiểm tra đều do server làm lại khi xác nhận.
 */

export type PreviewRow = {
  rowNumber: number;
  status: "ok" | "duplicate" | "error";
  errors: string[];
  values: Record<string, unknown>;
  summary: string;
  duplicates?: Array<{ id: string; label: string; detail: string }>;
};
export type ImportPreview = { kind: string; batchId: string; rows: PreviewRow[]; counts: { total: number; ok: number; duplicate: number; error: number }; ignoredColumns: string[] };

const STATUS: Record<PreviewRow["status"], { label: string; color: string }> = {
  ok: { label: "Hợp lệ", color: "green" },
  duplicate: { label: "Trùng", color: "gold" },
  error: { label: "Lỗi", color: "red" },
};

/** Gửi file lên để xem trước. Trả lỗi dạng chuỗi để hộp thoại hiện ngay dưới ô tải lên. */
export async function uploadForPreview(kind: string, file: File): Promise<{ preview?: ImportPreview; error?: string }> {
  const form = new FormData();
  form.append("file", file);
  try {
    const response = await fetch(`/api/imports/${kind}/preview`, { method: "POST", body: form });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { error: body?.error?.message ?? "Không đọc được file." };
    return { preview: body as ImportPreview };
  } catch {
    return { error: "Không kết nối được máy chủ." };
  }
}

/** Danh sách dòng lỗi dạng CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt), để người dùng sửa file. */
export function downloadErrorRows(rows: PreviewRow[], name: string) {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = ["Dòng,Nội dung,Lỗi", ...rows.filter((row) => row.status === "error").map((row) => [String(row.rowNumber), escape(row.summary), escape(row.errors.join("; "))].join(","))];
  const url = URL.createObjectURL(new Blob([`﻿${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Bước tải file lên (dùng chung cho mọi loại nhập). */
export function UploadStep({ kind, busy, error, onFile, hint }: { kind: string; busy: boolean; error: string; onFile: (file: File) => void; hint?: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Upload.Dragger accept=".xlsx,.csv" showUploadList={false} disabled={busy} beforeUpload={(file) => { onFile(file); return false; }}>
        <p className="ant-upload-drag-icon"><InboxOutlined /></p>
        <p className="ant-upload-text">{busy ? "Đang đọc file…" : "Kéo thả hoặc bấm để chọn file .xlsx hoặc .csv"}</p>
        <p className="ant-upload-hint">Tối đa 2.000 dòng, 5 MB. Dòng đầu là tiêu đề cột.</p>
      </Upload.Dragger>
      <Space wrap>
        <Button icon={<DownloadOutlined />} href={`/api/imports/${kind}/template`}>Tải file mẫu</Button>
        {hint}
      </Space>
      {error && <Typography.Text type="danger">{error}</Typography.Text>}
    </div>
  );
}

export function StatusTag({ status }: { status: PreviewRow["status"] }) {
  return <Tag color={STATUS[status].color}>{STATUS[status].label}</Tag>;
}

export function PreviewSummary({ preview }: { preview: ImportPreview }) {
  const { counts } = preview;
  return (
    <Typography.Text type="secondary" style={{ display: "block" }}>
      {counts.total} dòng: {counts.ok} hợp lệ{counts.duplicate ? `, ${counts.duplicate} trùng` : ""}{counts.error ? `, ${counts.error} lỗi (không nhập)` : ""}.
      {preview.ignoredColumns.length > 0 && ` Bỏ qua cột không dùng: ${preview.ignoredColumns.join(", ")}.`}
    </Typography.Text>
  );
}

type Decision = { action: "create" | "overwrite" | "skip"; targetId?: string };
type CommitResult = { rowNumber: number; outcome: "created" | "updated" | "skipped" | "failed"; message?: string };

/** Nhập bản ghi (bệnh nhân, danh mục thuốc): dòng trùng chọn ghi đè vào bản ghi nào hoặc bỏ qua. */
export function RecordImportDialog({ kind, title, open, onClose, onImported }: { kind: "patients" | "medicines"; title: string; open: boolean; onClose: () => void; onImported: () => void }) {
  const message = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [filter, setFilter] = useState<"all" | PreviewRow["status"]>("all");
  const [results, setResults] = useState<CommitResult[] | null>(null);

  function reset() { setBusy(false); setError(""); setPreview(null); setDecisions({}); setFilter("all"); setResults(null); }
  function close() { if (results?.some((result) => result.outcome === "created" || result.outcome === "updated")) onImported(); reset(); onClose(); }

  async function read(file: File) {
    setBusy(true); setError("");
    const { preview: next, error: failure } = await uploadForPreview(kind, file);
    setBusy(false);
    if (!next) { setError(failure ?? "Không đọc được file."); return; }
    setPreview(next);
    // Mặc định: dòng hợp lệ thì tạo mới, dòng trùng thì BỎ QUA (an toàn; người dùng chủ động chọn ghi đè).
    setDecisions(Object.fromEntries(next.rows.filter((row) => row.status !== "error").map((row) => [row.rowNumber, { action: row.status === "ok" ? "create" : "skip" }])));
  }

  function setAllDuplicates(overwrite: boolean) {
    if (!preview) return;
    setDecisions((current) => {
      const next = { ...current };
      for (const row of preview.rows.filter((item) => item.status === "duplicate")) {
        // Ghi đè hàng loạt chỉ khi trùng đúng một bản ghi; trùng nhiều bản ghi thì người dùng chọn từng dòng.
        next[row.rowNumber] = overwrite && row.duplicates?.length === 1 ? { action: "overwrite", targetId: row.duplicates[0].id } : { action: "skip" };
      }
      return next;
    });
  }

  const chosen = useMemo(() => (preview ? preview.rows.filter((row) => row.status !== "error" && decisions[row.rowNumber]?.action !== "skip") : []), [preview, decisions]);

  async function commit() {
    if (!preview) return;
    setBusy(true);
    const rows = preview.rows.filter((row) => row.status !== "error").map((row) => ({ rowNumber: row.rowNumber, values: row.values, ...decisions[row.rowNumber] }));
    try {
      const response = await fetch(`/api/imports/${kind}/commit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ batchId: preview.batchId, rows }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) { message.error(body?.error?.message ?? "Không nhập được dữ liệu."); return; }
      setResults(body.results as CommitResult[]);
    } catch {
      message.error("Không kết nối được máy chủ.");
    } finally {
      setBusy(false);
    }
  }

  const visible = preview ? preview.rows.filter((row) => filter === "all" || row.status === filter) : [];
  const count = (outcome: CommitResult["outcome"]) => results?.filter((result) => result.outcome === outcome).length ?? 0;

  return (
    <Modal
      open={open} onCancel={close} centered destroyOnHidden width="min(980px, calc(100vw - 32px))"
      title={<ModalTitle icon={<UploadOutlined />}>{`Nhập ${title.toLowerCase()} từ Excel`}</ModalTitle>}
      footer={results ? <Button type="primary" onClick={close}>Xong</Button> : preview ? (
        <Space wrap>
          {preview.counts.error > 0 && <Button icon={<DownloadOutlined />} onClick={() => downloadErrorRows(preview.rows, `dong-loi-${kind}.csv`)}>Tải danh sách dòng lỗi</Button>}
          <Button onClick={reset} disabled={busy}>Chọn file khác</Button>
          <Button type="primary" loading={busy} disabled={chosen.length === 0} onClick={() => void commit()}>Nhập {chosen.length} dòng</Button>
        </Space>
      ) : null}
    >
      <div className="std-form-scroll" style={{ display: "grid", gap: 12 }}>
        {!preview && <UploadStep kind={kind} busy={busy} error={error} onFile={(file) => void read(file)} />}
        {preview && !results && (
          <>
            <PreviewSummary preview={preview} />
            <Space wrap>
              <Segmented value={filter} onChange={(value) => setFilter(value as typeof filter)} options={[{ value: "all", label: "Tất cả" }, { value: "ok", label: "Hợp lệ" }, { value: "duplicate", label: "Trùng" }, { value: "error", label: "Lỗi" }]} />
              {preview.counts.duplicate > 0 && (<>
                <Button size="small" onClick={() => setAllDuplicates(true)}>Ghi đè tất cả dòng trùng</Button>
                <Button size="small" onClick={() => setAllDuplicates(false)}>Bỏ qua tất cả dòng trùng</Button>
              </>)}
            </Space>
            <Table<PreviewRow>
              size="small" rowKey="rowNumber" dataSource={visible} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 760 }}
              columns={[
                { title: "Dòng", dataIndex: "rowNumber", width: 64 },
                { title: "Trạng thái", dataIndex: "status", width: 96, render: (status: PreviewRow["status"]) => <StatusTag status={status} /> },
                { title: "Nội dung", dataIndex: "summary", ellipsis: true },
                {
                  title: "Xử lý", key: "action", width: 360,
                  render: (_: unknown, row: PreviewRow) => row.status === "error"
                    ? <Typography.Text type="danger" style={{ fontSize: 13 }}>{row.errors.join(" ")}</Typography.Text>
                    : row.status === "ok"
                      ? <Typography.Text type="secondary" style={{ fontSize: 13 }}>Tạo mới</Typography.Text>
                      : (
                        <Select
                          size="small" style={{ width: "100%" }} aria-label={`Xử lý dòng ${row.rowNumber}`}
                          value={decisions[row.rowNumber]?.action === "overwrite" ? decisions[row.rowNumber]?.targetId : "skip"}
                          onChange={(value: string) => setDecisions((current) => ({ ...current, [row.rowNumber]: value === "skip" ? { action: "skip" } : { action: "overwrite", targetId: value } }))}
                          options={[{ value: "skip", label: "Bỏ qua (giữ nguyên bản đang có)" }, ...(row.duplicates ?? []).map((target) => ({ value: target.id, label: `Ghi đè: ${target.label}${target.detail ? ` (${target.detail})` : ""}` }))]}
                        />
                      ),
                },
              ]}
            />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>Ghi đè chỉ thay các ô có dữ liệu trong file; cột không có trong file hoặc ô trống giữ nguyên dữ liệu đang có.</Typography.Text>
          </>
        )}
        {results && (
          <>
            <Typography.Text>Đã tạo {count("created")}, cập nhật {count("updated")}, bỏ qua {count("skipped")}{count("failed") ? `, không nhập được ${count("failed")}` : ""}.</Typography.Text>
            {count("failed") > 0 && (
              <Table<CommitResult>
                size="small" rowKey="rowNumber" pagination={{ pageSize: 20, hideOnSinglePage: true }} dataSource={results.filter((result) => result.outcome === "failed")}
                columns={[{ title: "Dòng", dataIndex: "rowNumber", width: 64 }, { title: "Lý do", dataIndex: "message" }]}
              />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
