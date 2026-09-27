import { cookies } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { revokeSession } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE, REFRESH_COOKIE } from "@/server/auth/domain/session";
import { redirect } from "next/navigation";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const refresh = cookieStore.get(REFRESH_COOKIE)?.value;
  if (token) await revokeSession(getPrismaClient(), token);
  if (refresh) await revokeSession(getPrismaClient(), refresh);
  cookieStore.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  cookieStore.set(REFRESH_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  redirect("/login");
}
