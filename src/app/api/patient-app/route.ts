import { z } from "zod";
import { guardRoute } from "@/server/authz/guards";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { patientApiClientFromEnv } from "@/server/patient-app/patient-api-client";
import { getPatientAppStatus, runPatientAppSync, setPatientAppEnabled } from "@/server/patient-app/sync-service";

export const runtime = "nodejs";

const BodySchema = z.object({ action: z.enum(["enable", "disable", "sync"]) }).strict();
const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

/** Trạng thái kết nối app bệnh nhân: đã cấu hình dịch vụ chưa, đã bật chưa, lần đồng bộ gần nhất và số hồ sơ đã liên kết. */
async function getHandler(): Promise<Response> {
  if (!(await getCurrentDoctor())) return unauthorized();
  return Response.json({ configured: patientApiClientFromEnv() !== null, ...(await getPatientAppStatus(getPrismaClient())) });
}

/** Bật, tắt hoặc đồng bộ ngay. Bật kết nối cần đã cấu hình dịch vụ (PATIENT_API_URL và khóa dịch vụ Ecosystem). */
async function postHandler(request: Request): Promise<Response> {
  if (!(await getCurrentDoctor())) return unauthorized();
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thao tác không hợp lệ." } }, { status: 400 });
  const prisma = getPrismaClient();
  const client = patientApiClientFromEnv();
  const { action } = parsed.data;
  if (action === "disable") { await setPatientAppEnabled(prisma, false); return Response.json({ configured: client !== null, ...(await getPatientAppStatus(prisma)) }); }
  if (!client) return Response.json({ error: { code: "NOT_CONFIGURED", message: "Chưa cấu hình dịch vụ app bệnh nhân (PATIENT_API_URL và khóa dịch vụ Ecosystem)." } }, { status: 409 });
  if (action === "enable") await setPatientAppEnabled(prisma, true);
  const outcome = await runPatientAppSync(prisma, client);
  return Response.json({ configured: true, ...(await getPatientAppStatus(prisma)), outcome });
}

export const GET = guardRoute("org.view", getHandler);
export const POST = guardRoute("org.manage", postHandler);
