import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { EntitlementState } from "./entitlement-client";

export type SubscriptionNotice = { tone: "warning" | "danger"; message: string; action?: { label: string; href: string } };

/**
 * Ai đang xem banner. Chỉ chủ phòng khám báo chuyển khoản được ở Ecosystem, nên chỉ chủ thấy nút Gia hạn (ADR D56 của EcosystemClinic).
 * `renewUrl`: trang Thuê bao của cổng Ecosystem, null khi chưa cấu hình ECOSYSTEM_PORTAL_URL.
 */
export type SubscriptionViewer = { isOwner: boolean; renewUrl: string | null };

/** Câu cuối của banner và nút đi kèm: chủ có liên kết thì bấm Gia hạn; chủ không có liên kết thì liên hệ MedPharma; người khác báo chủ. */
function renewHint(viewer: SubscriptionViewer): { text: string; action?: SubscriptionNotice["action"] } {
  if (!viewer.isOwner) return { text: "Liên hệ chủ phòng khám để gia hạn." };
  if (!viewer.renewUrl) return { text: "Liên hệ MedPharma để gia hạn." };
  return { text: "Bấm Gia hạn để xem cách thanh toán và báo đã chuyển khoản.", action: { label: "Gia hạn", href: viewer.renewUrl } };
}

/** Còn bao nhiêu ngày lịch tới ngày hết hạn (âm nếu đã qua). Cả hai là YYYY-MM-DD theo giờ phòng khám. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const EXPIRING_SOON_DAYS = 7;

/**
 * Nội dung banner thuê bao, hoặc null nếu không cần hiện. Chỉ dựa vào `status` do Super Admin đặt; `validUntil` chỉ dùng để
 * báo "còn N ngày" cho thuê bao đang dùng bình thường, không tự suy ra trạng thái.
 */
export function describeSubscription(state: EntitlementState, today: string, viewer: SubscriptionViewer = { isOwner: false, renewUrl: null }): SubscriptionNotice | null {
  const entitlement = state.entitlement;
  if (!entitlement || !entitlement.status) return null;
  const hint = renewHint(viewer);
  const notice = (tone: SubscriptionNotice["tone"], lead: string): SubscriptionNotice => ({ tone, message: `${lead} ${hint.text}`, ...(hint.action ? { action: hint.action } : {}) });
  switch (entitlement.status) {
    case "SUSPENDED":
      return notice("danger", "Thuê bao đang tạm ngưng: hệ thống chỉ cho xem, không thể thêm hoặc sửa dữ liệu.");
    case "ARCHIVED":
      return { tone: "danger", message: "Phòng khám đã được lưu trữ và không còn sử dụng được. Liên hệ quản trị viên MedPharma nếu cần khôi phục." };
    case "GRACE_PERIOD":
      return notice("warning", "Thuê bao đã hết hạn và đang trong thời gian ân hạn: phòng khám vẫn dùng đầy đủ, nhưng hết ân hạn sẽ chỉ còn xem được dữ liệu.");
    default: {
      if (!entitlement.validUntil) return null;
      const daysLeft = daysBetween(today, entitlement.validUntil);
      if (daysLeft < 0 || daysLeft > EXPIRING_SOON_DAYS) return null;
      const when = daysLeft === 0 ? "hết hạn hôm nay" : `còn ${daysLeft} ngày`;
      return notice("warning", `Thuê bao ${when} (đến ${formatDateOnlyVi(entitlement.validUntil)}).`);
    }
  }
}
