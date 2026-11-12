import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { suggestPatients } from "@/server/clinical/application/patient-suggest";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const text = (params: URLSearchParams, key: string, max = 200) => { const value = params.get(key)?.trim(); return value ? value.slice(0, max) : null; };

/** Gợi ý hồ sơ gần giống khi đang tạo bệnh nhân mới. Chỉ người được tạo bệnh nhân mới gọi được; trả trường tối thiểu. */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = new URL(request.url).searchParams;
    const birthDate = text(params, "birthDate", 10);
    const items = await suggestPatients(getPrismaClient(), {
      name: text(params, "name") ?? "", birthDate: birthDate && /^\d{4}-\d{2}-\d{2}$/.test(birthDate) ? birthDate : null,
      phone: text(params, "phone", 50), nationalId: text(params, "nationalId", 12), healthId: text(params, "healthId", 10), insuranceNumber: text(params, "insuranceNumber", 15),
    });
    return Response.json({ items });
  } catch (error) { return internalErrorResponse("patient_suggest_unhandled_error", error, "Không thể gợi ý hồ sơ bệnh nhân."); }
}

export const GET = guardRoute("patient.manage", getHandler);
