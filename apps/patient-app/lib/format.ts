/** Việt Nam không dùng giờ mùa hè (UTC+7 quanh năm) nên cộng 7 giờ rồi đọc theo UTC là đủ, không phụ thuộc Intl của thiết bị. */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const two = (n: number) => String(n).padStart(2, "0");

/** "2026-11-17" hoặc ISO có giờ thành "17/11/2026". Ngày lịch (không giờ) giữ nguyên, không đổi múi giờ. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) { const [y, m, d] = value.split("-"); return `${d}/${m}/${y}`; }
  const date = new Date(Date.parse(value) + VN_OFFSET_MS);
  return Number.isNaN(date.getTime()) ? "" : `${two(date.getUTCDate())}/${two(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(Date.parse(value) + VN_OFFSET_MS);
  return Number.isNaN(date.getTime()) ? "" : `${two(date.getUTCHours())}:${two(date.getUTCMinutes())} ${formatDate(value)}`;
}

/** "0901234567" hoặc "+84901234567" thành "0901 234 567" để hiển thị. */
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  const local = digits.startsWith("84") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : value;
}

/** Số di động Việt Nam 10 số đầu 0 (cùng quy tắc chuẩn hóa của máy chủ). */
export function isValidPhone(value: string): boolean {
  const compact = value.trim().replace(/[\s().-]/g, "");
  return /^\+84\d{9}$/.test(compact) || /^84\d{9}$/.test(compact) || /^0\d{9}$/.test(compact);
}

/** Ngày sinh người dùng gõ dạng dd/mm/yyyy thành yyyy-mm-dd; sai thì null. */
export function parseBirthDate(input: string): string | null {
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(input.trim());
  if (!match) return null;
  const [, d, m, y] = match;
  const iso = `${y}-${two(Number(m))}-${two(Number(d))}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

export const GENDER_LABEL = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác" } as const;
export const profileTitle = (profile: { relation: "SELF" | "DEPENDENT"; fullName: string }) => profile.fullName.trim() || (profile.relation === "SELF" ? "Bản thân" : "Người thân");

/** Giờ:phút (HH:mm) theo giờ máy, dùng cho lịch nhắc trong ngày. */
export function formatTime(value: Date): string {
  return `${two(value.getHours())}:${two(value.getMinutes())}`;
}
