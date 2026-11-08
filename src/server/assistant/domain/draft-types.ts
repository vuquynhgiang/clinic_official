export type DraftKind = "RECEIPT" | "DISPATCH";
export type DraftStatus = "PENDING_CONFIRMATION" | "CONFIRMED" | "CANCELLED" | "EXPIRED";

export type ReceiptDraftLine = {
  key: string;
  /** null = dòng chưa khớp được thuốc nào trong danh mục: bắt buộc chọn thuốc (hoặc tạo nhanh) trước khi xác nhận. */
  medicineId: string | null;
  medicineName: string;
  /** Tên người dùng gõ / đọc được từ chứng từ khi chưa khớp hoặc khớp chưa chắc chắn; chỉ để hiển thị. */
  rawName?: string | null;
  /** Mã vạch của thuốc: tính lúc hiển thị, không lưu trong nháp. */
  medicineCode?: string | null;
  lotNumber: string;
  expiryDate: string | null;
  quantity: number;
  /** Đơn giá nhập (giá mua) theo Cái; trị giá dòng = số lượng × đơn giá, tính khi hiển thị. */
  purchasePrice: number | null;
  /** Thuốc khớp ở mức "cần kiểm tra" (không chắc chắn), hiển thị cảnh báo cho dòng này. */
  needsReview: boolean;
};
export type ReceiptDraftPayload = { receiptDate: string; locationId: string | null; notes: string | null; lines: ReceiptDraftLine[] };

/** medicineId null = chưa khớp thuốc; lotId/locationId null = chưa chọn lô/vị trí (trùng nhiều lô hoặc chưa có tồn). */
export type DispatchDraftLine = { key: string; locationId: string | null; locationCode: string | null; medicineId: string | null; medicineName: string; rawName?: string | null; medicineCode?: string | null; lotId: string | null; lotNumber: string | null; quantity: number };
export type DispatchDraftPayload = { dispatchDate: string; dispatchType: "HUY" | "TRA_NHA_CUNG_CAP"; supplierName: string | null; reason: string; lines: DispatchDraftLine[] };

/** Thuốc trong danh mục để chọn lại cho dòng nháp nhập. */
export type DraftMedicineOption = { id: string; name: string; barcode: string | null };
/** Một dòng tồn còn hàng để chọn thuốc/lô/vị trí cho dòng nháp xuất. */
export type DraftStockOption = { medicineId: string; medicineName: string; barcode: string | null; locationId: string; locationCode: string; lotId: string; lotNumber: string; qtyOnHand: number };

export type DraftLocationOption = { id: string; code: string; label: string };

/** Dữ liệu một phiếu nháp gửi cho giao diện. `issues` và `lineIssues` chặn xác nhận; `warnings` chỉ để người dùng chú ý. */
export type DraftView =
  | { kind: "RECEIPT"; id: string; status: DraftStatus; expiresAt: string; documentCode: string | null; warnings: string[]; issues: string[]; lineIssues: Record<string, string[]>; payload: ReceiptDraftPayload; locations: DraftLocationOption[]; medicines: DraftMedicineOption[] }
  | { kind: "DISPATCH"; id: string; status: DraftStatus; expiresAt: string; documentCode: string | null; warnings: string[]; issues: string[]; lineIssues: Record<string, string[]>; payload: DispatchDraftPayload; locations: DraftLocationOption[]; stock: DraftStockOption[] };
