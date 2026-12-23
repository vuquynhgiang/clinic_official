import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { EntitlementState } from "./entitlement-client";

export type SubscriptionNotice = { tone: "warning" | "danger"; message: string };

/** Còn bao nhiêu ngày lịch tới ngày hết hạn (âm nếu đã qua). Cả hai là YYYY-MM-DD theo giờ phòng khám. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const EXPIRING_SOON_DAYS = 7;

/**
 * Nội dung banner thuê bao, hoặc null nếu không cần hiện. Chỉ dựa vào `status` do Super Admin đặt; `validUntil` chỉ dùng để
 * báo "còn N ngày" cho thuê bao đang dùng bình thường, không tự suy ra trạng thái.
 */
export function describeSubscription(state: EntitlementState, today: string): SubscriptionNotice | null {
  const entitlement = state.entitlement;
  if (!entitlement || !entitlement.status) return null;
  switch (entitlement.status) {
    case "SUSPENDED":
      return { tone: "danger", message: "Thuê bao đang tạm ngưng: hệ thống chỉ cho xem, không thể thêm hoặc sửa dữ liệu. Liên hệ quản trị viên để gia hạn." };
    case "ARCHIVED":
      return { tone: "danger", message: "Thuê bao đã lưu trữ: hệ thống chỉ cho xem, không thể thêm hoặc sửa dữ liệu. Liên hệ quản trị viên để khôi phục." };
    case "GRACE_PERIOD":
      return { tone: "warning", message: "Thuê bao đã hết hạn và đang trong thời gian ân hạn: phòng khám vẫn dùng đầy đủ, nhưng hết ân hạn sẽ chỉ còn xem được dữ liệu. Liên hệ quản trị viên để gia hạn." };
    default: {
      if (!entitlement.validUntil) return null;
      const daysLeft = daysBetween(today, entitlement.validUntil);
      if (daysLeft < 0 || daysLeft > EXPIRING_SOON_DAYS) return null;
      const when = daysLeft === 0 ? "hết hạn hôm nay" : `còn ${daysLeft} ngày`;
      return { tone: "warning", message: `Thuê bao ${when} (đến ${formatDateOnlyVi(entitlement.validUntil)}). Vui lòng liên hệ quản trị viên để gia hạn.` };
    }
  }
}
