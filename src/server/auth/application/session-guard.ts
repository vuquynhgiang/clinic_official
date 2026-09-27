import { cookies, headers } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { getAuthenticatedDoctor } from "./auth-service";
import { SESSION_COOKIE } from "../domain/session";

export async function getCurrentDoctor() {
  const authorization = (await headers()).get("authorization");
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const token = bearerToken ?? (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getAuthenticatedDoctor(getPrismaClient(), token);
}
