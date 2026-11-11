import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";
import { importMedicineNationalDataCsv } from "@/server/medicine/application/medicine-national-import";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const MAX_BYTES = 2 * 1024 * 1024;

/** Nhập hàng loạt số đăng ký, hoạt chất... cho thuốc đã có từ CSV UTF-8 (multipart, trường `file`). */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new MedicineDomainError("VALIDATION_ERROR", "Chọn file CSV dữ liệu thuốc.");
    if (file.size > MAX_BYTES) throw new MedicineDomainError("VALIDATION_ERROR", "File tối đa 2 MB.");
    return Response.json({ item: await importMedicineNationalDataCsv(getPrismaClient(), await file.text(), doctor.id) });
  } catch (error) {
    if (error instanceof MedicineDomainError) return domainErrorResponse(error);
    return internalErrorResponse("medicine_national_import_unhandled_error", error, "Không thể nhập dữ liệu thuốc.");
  }
}

export const POST = guardRoute("catalog.manage", postHandler);
