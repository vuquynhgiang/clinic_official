import { cookies } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { revokeSession } from "@/server/auth/application/auth-service";
import { SESSION_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE } from "@/server/auth/domain/session";
import { redirect } from "next/navigation";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  const refresh = cookieStore.get(REFRESH_COOKIE)?.value;
  // redirect() ném lỗi NEXT_REDIRECT đặc biệt để Next.js điều hướng — luôn gọi ngoài try/catch
  // (theo khuyến nghị chính thức), nên try/catch chỉ bọc phần revokeSession có thể lỗi DB thật.
  try {
    if (token) await revokeSession(getPrismaClient(), token);
    if (refresh) await revokeSession(getPrismaClient(), refresh);
  } catch (error) {
    console.error("auth_logout_revoke_failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
  }
  cookieStore.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  cookieStore.set(REFRESH_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  cookieStore.set(ACCESS_EXPIRES_COOKIE, "", { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  redirect("/login");
}
