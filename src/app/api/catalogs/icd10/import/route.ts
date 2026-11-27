import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { CatalogDomainError, importIcd10Csv } from "@/server/clinical/application/diagnosis-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;

/** Nhập danh mục mã bệnh ICD-10 từ file CSV (UTF-8): multipart, trường `file`. Mã đã có thì cập nhật tên. */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  // Database dùng chung: danh mục mã bệnh dùng chung cho mọi phòng khám, chỉ quản trị nền tảng được nạp (scripts/tenancy/icd10-import.mjs).
  if (process.env.TENANCY_MODE === "shared") return Response.json({ error: { code: "PLATFORM_MANAGED", message: "Danh mục mã bệnh dùng chung do quản trị hệ thống cập nhật; phòng khám không nhập được." } }, { status: 403 });
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new CatalogDomainError("VALIDATION_ERROR", "Chọn file CSV danh mục mã bệnh.");
    if (file.size > MAX_BYTES) throw new CatalogDomainError("VALIDATION_ERROR", "File tối đa 5 MB.");
    return Response.json({ item: await importIcd10Csv(getPrismaClient(), await file.text(), doctor.id) });
  } catch (error) {
    if (error instanceof CatalogDomainError) return domainErrorResponse(error);
    return internalErrorResponse("icd10_import_unhandled_error", error, "Không thể nhập danh mục mã bệnh.");
  }
}

export const POST = guardRoute("catalog.manage", postHandler);
