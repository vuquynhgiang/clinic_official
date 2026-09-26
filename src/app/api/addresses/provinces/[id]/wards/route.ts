import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id } = await params;
  const items = await getPrismaClient().ward.findMany({ where: { provinceId: id }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } });
  return Response.json({ items });
}
