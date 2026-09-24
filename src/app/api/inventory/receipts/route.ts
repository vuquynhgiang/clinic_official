import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { InventoryReceiptInputError, parseDateOnly, parseInventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { clinicTodayDate } from "@/shared/clinic-date";

export const runtime = "nodejs";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

function receiptPrefix(date: Date) {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear()).slice(-2);
  return `NK${day}${month}${year}-`;
}

async function nextReceiptCode(date: Date) {
  const prefix = receiptPrefix(date);
  const count = await getPrismaClient().inventoryReceipt.count({ where: { receiptCode: { startsWith: prefix } } });
  return `${prefix}${String(count + 1).padStart(3, "0")}`;
}

export async function GET(request: Request) {
  if (!(await getCurrentDoctor())) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
  const date = parseDateOnly(new URL(request.url).searchParams.get("date") ?? undefined) ?? clinicTodayDate();
  const db = getPrismaClient();
  const [items, nextCode] = await Promise.all([
    db.inventoryReceipt.findMany({ include: { location: true, lines: { include: { medicine: { select: { name: true, unitBase: true } } } } }, orderBy: { createdAt: "desc" } }),
    nextReceiptCode(date),
  ]);
  return Response.json({ items, nextReceiptCode: nextCode });
}

export async function POST(request: Request) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
  let input;
  try { input = parseInventoryReceiptInput(body); } catch (error) { return error instanceof InventoryReceiptInputError ? errorResponse("VALIDATION_ERROR", error.message, 400) : errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
  const db = getPrismaClient();
  const [location, medicines] = await Promise.all([
    db.location.findFirst({ where: { id: input.locationId, active: true }, select: { id: true } }),
    db.medicine.findMany({ where: { id: { in: input.lines.map((line) => line.medicineId) }, active: true }, select: { id: true } }),
  ]);
  if (!location) return errorResponse("INVALID_LOCATION", "Vị trí không tồn tại hoặc đã ngưng sử dụng.", 400);
  if (new Set(medicines.map((medicine) => medicine.id)).size !== new Set(input.lines.map((line) => line.medicineId)).size) return errorResponse("INVALID_MEDICINE", "Detail chỉ được chọn thuốc đang sử dụng.", 400);
  const receiptCode = await nextReceiptCode(input.receiptDate);
  try {
    const item = await db.$transaction(async (tx) => {
      const created = await tx.inventoryReceipt.create({ data: { receiptCode, receiptDate: input.receiptDate, locationId: input.locationId, notes: input.notes, lines: { create: input.lines } }, include: { location: true, lines: { include: { medicine: { select: { name: true, unitBase: true } } } } } });
      await tx.auditEvent.create({ data: { actorId: doctor.id, action: "INVENTORY_RECEIPT_CREATED", objectType: "InventoryReceipt", objectId: created.id, metadata: { receiptCode: created.receiptCode, lineCount: input.lines.length } } });
      return created;
    });
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    const duplicate = typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
    return errorResponse(duplicate ? "DUPLICATE_RECEIPT" : "INTERNAL_ERROR", duplicate ? "Mã phiếu đã tồn tại, vui lòng dùng mã khác." : "Không thể tạo phiếu nhập kho.", duplicate ? 409 : 500);
  }
}
