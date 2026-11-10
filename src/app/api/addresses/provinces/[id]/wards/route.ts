import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await params;
    const items = await getPrismaClient().ward.findMany({ where: { provinceId: id }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } });
    return Response.json({ items });
  } catch (error) {
    return internalErrorResponse("addresses_wards_list_unhandled_error", error, "Không thể tải danh sách phường/xã.");
  }
}

export const GET = guardRoute("patient.view", getHandler);
