import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { acknowledgeInventoryAlert, listInventoryAlerts } from "@/server/inventory/application/inventory-alert-service";
import { PrismaInventoryAlertRepository } from "@/server/inventory/adapters/prisma-inventory-alert-repository";
import { InventoryAlertDomainError } from "@/server/inventory/domain/inventory-alert-command";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof InventoryAlertDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : 400 });
  console.error("inventory_alerts_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tải cảnh báo tồn kho." } }, { status: 500 });
}

export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await listInventoryAlerts(new PrismaInventoryAlertRepository(getPrismaClient()), doctor.id);
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  let input: unknown;
  try { input = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  try {
    const result = await acknowledgeInventoryAlert(input, new PrismaInventoryAlertRepository(getPrismaClient()), doctor.id);
    return Response.json({ acknowledged: result });
  } catch (error) {
    return errorResponse(error);
  }
}
