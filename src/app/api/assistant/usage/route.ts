import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getCreditLimit, getUsageSummary } from "@/server/assistant/application/usage-service";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";

export const runtime = "nodejs";

/** Credit Trợ lý AI của chính tài khoản đang đăng nhập trong tháng này. */
async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  return Response.json({ usage: await getUsageSummary(getPrismaClient(), doctor.id, await getCreditLimit(getPrismaClient())) });
}

export const GET = guardRoute("assistant.use", getHandler);
