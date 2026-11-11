import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { listPrintTemplates, parseDocType, PrintTemplateError, resetPrintTemplate, savePrintTemplate } from "@/server/settings/application/print-templates";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

async function getHandler(): Promise<Response> {
  try { return Response.json({ items: await listPrintTemplates(getPrismaClient()) }); }
  catch (error) { return internalErrorResponse("print_templates_list_unhandled_error", error, "Không thể tải mẫu in."); }
}

/** Lưu mẫu của một loại phiếu. Body { docType, config: { paper, fontSize, patientFields[], signers[{ key, label }] } }. */
async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = (await request.json().catch(() => null)) as { docType?: unknown; config?: unknown } | null;
  try {
    const docType = parseDocType(body?.docType);
    return Response.json({ item: { docType, custom: true, template: await savePrintTemplate(getPrismaClient(), docType, body?.config, doctor.id) } });
  } catch (error) {
    if (error instanceof PrintTemplateError) return domainErrorResponse(error);
    return internalErrorResponse("print_templates_put_unhandled_error", error, "Không thể lưu mẫu in.");
  }
}

/** Quay về mẫu mặc định của một loại phiếu: ?docType=... */
async function deleteHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const docType = parseDocType(new URL(request.url).searchParams.get("docType"));
    return Response.json({ item: { docType, custom: false, template: await resetPrintTemplate(getPrismaClient(), docType, doctor.id) } });
  } catch (error) {
    if (error instanceof PrintTemplateError) return domainErrorResponse(error);
    return internalErrorResponse("print_templates_delete_unhandled_error", error, "Không thể khôi phục mẫu in.");
  }
}

export const GET = guardRoute("print.manage", getHandler);
export const PUT = guardRoute("print.manage", putHandler);
export const DELETE = guardRoute("print.manage", deleteHandler);
