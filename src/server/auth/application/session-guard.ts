import { cookies } from "next/headers";
import { getPrismaClient } from "@/server/db/prisma";
import { getAuthenticatedDoctor } from "./auth-service";
import { SESSION_COOKIE } from "../domain/session";

export async function getCurrentDoctor() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getAuthenticatedDoctor(getPrismaClient(), token);
}
