import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function GET() {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const items = await getPrismaClient().province.findMany({ orderBy: { name: "asc" }, select: { id: true, code: true, name: true } });
    return Response.json({ items });
  } catch (error) {
    return internalErrorResponse("addresses_provinces_list_unhandled_error", error, "Không thể tải danh sách tỉnh/thành.");
  }
}
