/**
 * Kết quả xem trước chung cho mọi loại nhập file. `status`:
 * - `ok`: hợp lệ, sẽ được nhập;
 * - `duplicate`: hợp lệ nhưng trùng bản ghi đã có, người dùng chọn ghi đè hay bỏ qua;
 * - `error`: không nhập được, kèm lý do theo từng ô.
 */
export type PreviewStatus = "ok" | "duplicate" | "error";

export type DuplicateTarget = { id: string; label: string; detail: string };

export type PreviewRow<V> = {
  rowNumber: number;
  status: PreviewStatus;
  errors: string[];
  /** Giá trị đã đọc từ file (dạng JSON); gửi lại khi xác nhận, server kiểm tra lại từ đầu. */
  values: V;
  /** Tóm tắt dòng để hiển thị (vài trường chính). */
  summary: string;
  duplicates?: DuplicateTarget[];
};

export type ImportPreview<V> = {
  kind: string;
  rows: PreviewRow<V>[];
  counts: { total: number; ok: number; duplicate: number; error: number };
  /** Cột có trong file nhưng không dùng (để người dùng biết bị bỏ qua). */
  ignoredColumns: string[];
};

export type CommitDecision<V> = { rowNumber: number; values: V; action: "create" | "overwrite" | "skip"; targetId?: string };
export type CommitResult = { rowNumber: number; outcome: "created" | "updated" | "skipped" | "failed"; message?: string; id?: string };

export function countRows<V>(rows: PreviewRow<V>[]): ImportPreview<V>["counts"] {
  return { total: rows.length, ok: rows.filter((row) => row.status === "ok").length, duplicate: rows.filter((row) => row.status === "duplicate").length, error: rows.filter((row) => row.status === "error").length };
}

/** Thông báo lỗi zod theo từng trường, gắn tên cột tiếng Việt. */
export function zodMessages(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>, labels: Record<string, string>): string[] {
  return issues.map((issue) => {
    const field = String(issue.path[0] ?? "");
    const label = labels[field];
    return label && !issue.message.startsWith(label) ? `${label}: ${issue.message}` : issue.message;
  });
}
