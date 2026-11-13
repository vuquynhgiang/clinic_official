/**
 * Credit của Trợ lý AI quy từ token thật mô hình trả về: token ra đắt hơn token vào nên nhân hệ số, rồi chia cho đơn vị credit.
 * Hạn mức mỗi tài khoản mỗi tháng do chủ phòng khám đặt ở Thông tin doanh nghiệp (`TenantSettings.assistantMonthlyCredits`), áp chung cho mọi tài khoản; để trống thì không giới hạn.
 */
export const TOKENS_PER_CREDIT = 1000;
export const OUTPUT_TOKEN_WEIGHT = 4;

export const tokensToCredits = (inputTokens: number, outputTokens: number): number => (inputTokens + OUTPUT_TOKEN_WEIGHT * outputTokens) / TOKENS_PER_CREDIT;

export type AssistantUsageSummary = {
  /** Credit đã dùng trong tháng (làm tròn 1 chữ số). */
  used: number;
  /** null = gói không giới hạn hoặc chưa kết nối quản trị hệ thống. */
  limit: number | null;
  /** null khi không giới hạn; không âm. */
  remaining: number | null;
  exhausted: boolean;
  /** Ngày lịch YYYY-MM-DD credit được làm mới (mùng 1 tháng sau, giờ phòng khám). */
  resetsOn: string;
};

export const roundCredits = (value: number): number => Math.round(value * 10) / 10;
