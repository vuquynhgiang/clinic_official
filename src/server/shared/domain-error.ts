import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client";

/**
 * Mọi mã lỗi domain dùng trong dự án — xem docs/api.md. Mỗi module chỉ dùng một
 * tập con của các code này (khai báo qua type riêng khi tạo error class bằng
 * createDomainErrorClass), nhưng status HTTP tương ứng với từng code luôn giống
 * nhau ở mọi module, nên dùng một bảng tra cứu chung.
 */
export const DOMAIN_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  ERR_PLAN_UPGRADE_REQUIRED: 403,
  CONFLICT: 409,
  DUPLICATE_CANDIDATES: 409,
  INSUFFICIENT_STOCK: 409,
  IDEMPOTENCY_CONFLICT: 409,
  STALE_STOCK: 409,
  INACTIVE_REFERENCE: 409,
  OPERATION_CONFLICT: 409,
  INTERNAL_ERROR: 500,
} as const;

export type DomainErrorCode = keyof typeof DOMAIN_ERROR_STATUS;

/** HTTP status cho một mã lỗi domain; 400 nếu gặp code lạ chưa khai báo ở trên. */
export function statusForDomainErrorCode(code: string): number {
  return (DOMAIN_ERROR_STATUS as Record<string, number>)[code] ?? 400;
}

/**
 * Base class chung: mọi XxxDomainError kế thừa từ đây thì tự có `code`, `message`,
 * `name` đúng tên class, và (tuỳ chọn) dữ liệu phụ như `candidates` của
 * PatientDomainError. Tạo class riêng cho từng module bằng createDomainErrorClass
 * để `error instanceof XxxDomainError` vẫn phân biệt đúng module nào ném lỗi —
 * đây là điều 28+ route đang dựa vào, nên không gộp thành một class dùng chung.
 */
export class DomainError<Code extends string = DomainErrorCode> extends Error {
  constructor(readonly code: Code, message: string, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

/**
 * Tạo một class lỗi domain riêng cho một module, ví dụ:
 *   export class PatientDomainError extends createDomainErrorClass<
 *     "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "DUPLICATE_CANDIDATES"
 *   >("PatientDomainError") {}
 * Giữ được `error.name === "PatientDomainError"` và `instanceof PatientDomainError`
 * đúng như khi viết tay, nhưng không phải lặp lại constructor ở mỗi module.
 */
export function createDomainErrorClass<Code extends string>(name: string) {
  return class extends DomainError<Code> {
    constructor(code: Code, message: string, details?: Record<string, unknown>) {
      super(code, message, details);
      this.name = name;
    }
  };
}

/** Response lỗi chuẩn cho route handler, dùng cho mọi DomainError không cần xử lý riêng (ví dụ không có `candidates`). */
export function domainErrorResponse(error: DomainError): Response {
  return Response.json({ error: { code: error.code, message: error.message, ...(error.details ?? {}) } }, { status: statusForDomainErrorCode(error.code) });
}

/** Log + response 500 chuẩn cho lỗi không xác định, dùng ở nhánh catch cuối của mọi route. */
export function internalErrorResponse(event: string, error: unknown, fallbackMessage: string): Response {
  console.error(event, {
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage: error instanceof Error ? error.message : undefined,
    // Mã lỗi Prisma (vd "P2002") nếu có — giúp phân biệt nhanh nguyên nhân khi đọc log
    // production mà không phải lần theo stack trace trước.
    prismaCode: error instanceof PrismaClientKnownRequestError ? error.code : undefined,
  });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: fallbackMessage } }, { status: 500 });
}

/**
 * Kiểm tra lỗi Prisma có đúng một mã lỗi cụ thể không (vd "P2002" trùng khóa duy nhất,
 * "P2025" không tìm thấy bản ghi) — dùng `instanceof PrismaClientKnownRequestError`
 * thay vì duck-typing `"code" in error` từng được copy-paste ở nhiều route, để không vô
 * tình khớp một object lỗi khác cũng tình cờ có field `code` trùng tên.
 * Mỗi route tự chọn message/HTTP status theo domain riêng (vd "Mã thuốc đã tồn tại" khác
 * "Số lô đã tồn tại" dù cùng P2002) — helper này chỉ gọn phần nhận diện mã lỗi.
 */
export function isPrismaErrorCode(error: unknown, code: string): boolean {
  return error instanceof PrismaClientKnownRequestError && error.code === code;
}
