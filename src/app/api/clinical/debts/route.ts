import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listDebts } from "@/server/clinical/adapters/prisma-debt-repository";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

const intParam = (value: string | null, fallback: number, max: number) => { const n = Number(value); return Number.isInteger(n) && n >= 1 ? Math.min(n, max) : fallback; };

/** Công nợ: lượt khám đã hoàn thành còn nợ, cũ nhất trước. Query: search, page, pageSize (tối đa 100). */
async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = new URL(request.url).searchParams;
    const page = intParam(params.get("page"), 1, 100_000);
    const pageSize = intParam(params.get("pageSize"), 20, 100);
    const result = await listDebts(getPrismaClient(), { search: (params.get("search") ?? "").trim().slice(0, 100), page, pageSize });
    return Response.json({ ...result, page, pageSize, items: result.items.map((item) => ({ ...item, visitDate: item.visitDate.toISOString().slice(0, 10), lastPaidAt: item.lastPaidAt.toISOString() })) });
  } catch (error) { return internalErrorResponse("clinical_debts_unhandled_error", error, "Không thể tải công nợ."); }
}

export const GET = guardRoute("payment.collect", getHandler);
