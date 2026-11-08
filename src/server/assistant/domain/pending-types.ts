export type PendingKind = "RECEIPT" | "COUNT" | "TRANSFER" | "DISPATCH";
export type PendingStatus = "DRAFT" | "CONFIRMED" | "CANCELLED" | "CLOSED";

/** Một phiếu kho đang chờ xác nhận. `totalAmount` chỉ có với phiếu nhập và chỉ khi người dùng có quyền xem giá vốn. */
export type PendingDocumentSummary = {
  kind: PendingKind; id: string; code: string; date: string; status: PendingStatus;
  lineCount: number; totalAmount: number | null; reason: string | null;
};

export type PendingDetailColumn = { key: string; label: string; align?: "right" };
export type PendingDocumentDetail = {
  kind: PendingKind; id: string; code: string; date: string; status: PendingStatus;
  meta: { label: string; value: string }[];
  columns: PendingDetailColumn[]; rows: Record<string, string | number | null>[];
  totalAmount: number | null;
};
