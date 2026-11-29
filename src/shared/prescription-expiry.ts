/** Lô còn ≤ số ngày này tới hạn dùng là "sắp hết hạn" (khớp trạng thái Sắp hết hạn của tồn kho và báo cáo). */
export const EXPIRY_NEAR_DAYS = 90;

/** Thuốc có lô còn tồn đã quá hạn (đỏ) hoặc sắp hết hạn (vàng): kê toa phải tích "Mua ngoài". */
export type MedicineExpiryStatus = "EXPIRED" | "EXPIRING";

export const EXPIRY_STATUS_LABEL: Record<MedicineExpiryStatus, string> = { EXPIRED: "Có lô quá hạn", EXPIRING: "Có lô sắp hết hạn" };
