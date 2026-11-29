import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { PharmacyDomainError } from "@/server/pharmacy/pharmacy-command";
import { FefoPreviewDomainError } from "@/server/inventory/domain/fefo-preview-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

export async function requireDoctor() { return getCurrentDoctor(); }

export function pharmacyErrorResponse(error: unknown, event: string): Response {
  // FefoPreviewDomainError: dược sĩ chọn lô không hợp lệ (sai lô, hết hạn, ngừng dùng, không đủ tồn) -> báo rõ, không phải lỗi 500.
  if (error instanceof PharmacyDomainError || error instanceof InventoryDomainError || error instanceof FefoPreviewDomainError) return domainErrorResponse(error);
  return internalErrorResponse(event, error, "Không thể xử lý yêu cầu quầy dược.");
}

export async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { throw new PharmacyDomainError("VALIDATION_ERROR", "JSON request không hợp lệ."); }
}
