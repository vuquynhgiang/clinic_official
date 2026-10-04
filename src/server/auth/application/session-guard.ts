import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { getAuthenticatedDoctor } from "./auth-service";
import { SESSION_COOKIE } from "../domain/session";

// cache() dedupe trong cùng 1 request-render-pass: layout (clinic) và từng page.tsx bên
// trong đều tự gọi getCurrentDoctor() (layout cần để render ClinicShell, page cần doctor.id
// cho query riêng) — không có cache sẽ query DB theo tokenHash 2 lần mỗi lần tải trang.
export const getCurrentDoctor = cache(async () => {
  const authorization = (await headers()).get("authorization");
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const token = bearerToken ?? (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getAuthenticatedDoctor(getPrismaClient(), token);
});
