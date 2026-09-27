import { getPrismaClient } from "@/server/db/prisma";
import { revokeSession } from "@/server/auth/application/auth-service";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (token) await revokeSession(getPrismaClient(), token);
  return Response.json({ ok: true });
}
