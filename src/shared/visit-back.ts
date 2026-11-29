/** Trang mà người dùng mở phiếu khám từ đó; nút quay lại trên phiếu khám trở về đúng trang này (mặc định là danh sách phiếu khám). */
const BACK_TARGETS: Record<string, string> = {
  "/paraclinical": "Cận lâm sàng",
  "/waiting-room": "Phòng chờ",
  "/debts": "Công nợ",
  "/appointments": "Lịch hẹn",
  "/patients": "Bệnh nhân",
  "/": "Trang chủ",
};
export const DEFAULT_VISIT_BACK = { href: "/visits", label: "Phiếu khám" } as const;

/** Chỉ nhận các đường dẫn nằm trong danh sách trên (không chuyển hướng tùy ý), còn lại về danh sách phiếu khám. */
export function resolveVisitBack(from: string | null | undefined): { href: string; label: string } {
  if (from && Object.prototype.hasOwnProperty.call(BACK_TARGETS, from)) return { href: from, label: BACK_TARGETS[from] };
  // Mở từ popup lịch sử khám của một bệnh nhân: quay lại đúng popup đó (chỉ nhận id dạng UUID).
  const history = from ? /^\/patients\?history=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(from) : null;
  if (history) return { href: `/patients?history=${history[1].toLowerCase()}`, label: "Lịch sử khám" };
  return { ...DEFAULT_VISIT_BACK };
}

/** Liên kết mở phiếu khám từ một trang, nhớ trang đó để quay lại. */
export const visitLinkFrom = (visitId: string, from: string): string => `/visits/${visitId}?from=${encodeURIComponent(from)}`;

/** Địa chỉ trang Bệnh nhân đang mở popup lịch sử khám của một bệnh nhân (để mở phiếu rồi quay lại đúng chỗ). */
export const patientHistoryPath = (patientId: string): string => `/patients?history=${patientId}`;
