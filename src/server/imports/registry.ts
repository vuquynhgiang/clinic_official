import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { canNow, guardRoute } from "@/server/authz/guards";
import type { Permission } from "@/server/authz/permissions";
import { getPrismaClient } from "@/server/db/prisma";
import { DomainError, internalErrorResponse } from "@/server/shared/domain-error";
import type { ColumnSpec } from "./columns";
import { INVENTORY_DOCUMENT_COLUMNS, previewInventoryDocumentImport, type InventoryDocumentKind } from "./inventory-document-import";
import { commitMedicineImport, MEDICINE_COLUMNS, previewMedicineImport } from "./medicine-import";
import { commitPatientImport, PATIENT_COLUMNS, previewPatientImport } from "./patient-import";
import { ImportFileError, readImportTable } from "./table";
import { buildImportTemplate } from "./template";

/** Các loại nhập file, quyền cần có (giống API nghiệp vụ tương ứng), cột và tên file mẫu. */
export const IMPORT_KINDS = {
  patients: { title: "Bệnh nhân", permission: "patient.manage", columns: PATIENT_COLUMNS, file: "mau-nhap-benh-nhan.xlsx" },
  medicines: { title: "Danh mục thuốc", permission: ["catalog.manage", "stock.cost.view"], columns: MEDICINE_COLUMNS, file: "mau-nhap-danh-muc-thuoc.xlsx" },
  receipt: { title: "Phiếu nhập kho", permission: "stock.receive", columns: INVENTORY_DOCUMENT_COLUMNS.receipt, file: "mau-phieu-nhap-kho.xlsx" },
  count: { title: "Phiếu kiểm kê", permission: "stock.adjust", columns: INVENTORY_DOCUMENT_COLUMNS.count, file: "mau-phieu-kiem-ke.xlsx" },
  transfer: { title: "Phiếu chuyển kho", permission: "stock.adjust", columns: INVENTORY_DOCUMENT_COLUMNS.transfer, file: "mau-phieu-chuyen-kho.xlsx" },
  dispatch: { title: "Phiếu xuất kho", permission: "stock.adjust", columns: INVENTORY_DOCUMENT_COLUMNS.dispatch, file: "mau-phieu-xuat-kho.xlsx" },
} as const satisfies Record<string, { title: string; permission: Permission | readonly Permission[]; columns: ReadonlyArray<ColumnSpec>; file: string }>;
export type ImportKind = keyof typeof IMPORT_KINDS;
export const isImportKind = (value: string): value is ImportKind => Object.hasOwn(IMPORT_KINDS, value);

type Ctx = { params: Promise<{ kind: string }> };
const notFound = () => Response.json({ error: { code: "NOT_FOUND", message: "Loại nhập file không tồn tại." } }, { status: 404 });
const badRequest = (message: string) => Response.json({ error: { code: "VALIDATION_ERROR", message } }, { status: 400 });

function perKind(handler: (kind: ImportKind, request: Request) => Promise<Response>) {
  const guarded = Object.fromEntries(Object.entries(IMPORT_KINDS).map(([kind, spec]) => [kind, guardRoute(spec.permission, (request: Request) => handler(kind as ImportKind, request))])) as unknown as Record<ImportKind, (request: Request) => Promise<Response>>;
  return async (request: Request, context: Ctx): Promise<Response> => {
    const { kind } = await context.params;
    return isImportKind(kind) ? guarded[kind](request) : notFound();
  };
}

export const templateRoute = perKind(async (kind) => {
  const spec = IMPORT_KINDS[kind];
  const body = await buildImportTemplate(spec.title, spec.columns);
  return new Response(new Uint8Array(body), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${spec.file}"`, "cache-control": "no-store" } });
});

export const previewRoute = perKind(async (kind, request) => {
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return badRequest("Chưa chọn file.");
    const table = await readImportTable(Buffer.from(await file.arrayBuffer()), file.name);
    const prisma = getPrismaClient();
    const preview = kind === "patients" ? await previewPatientImport(prisma, table)
      : kind === "medicines" ? await previewMedicineImport(prisma, table)
      : await previewInventoryDocumentImport(prisma, kind as InventoryDocumentKind, table, { canViewCost: await canViewCost() });
    // batchId: khóa của lần nhập này, ghép với số dòng làm khóa idempotency khi xác nhận (bấm lại không tạo trùng).
    return Response.json({ ...preview, batchId: randomUUID() });
  } catch (error) {
    if (error instanceof ImportFileError) return badRequest(error.message);
    if (error instanceof DomainError) return badRequest(error.message);
    return internalErrorResponse("import_preview_unhandled_error", error, "Không đọc được file lúc này.");
  }
});

const CommitSchema = z.object({
  batchId: z.string().uuid(),
  rows: z.array(z.object({ rowNumber: z.number().int().positive(), values: z.record(z.string(), z.union([z.string(), z.number(), z.null()])), action: z.enum(["create", "overwrite", "skip"]), targetId: z.string().uuid().optional() })).min(1).max(2_000),
}).strict();

/** Chỉ bệnh nhân và danh mục thuốc ghi qua đây; phiếu kho được tạo qua API tạo phiếu của từng loại. */
export const commitRoute = perKind(async (kind, request) => {
  if (kind !== "patients" && kind !== "medicines") return notFound();
  const parsed = CommitSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest("Dữ liệu xác nhận không hợp lệ.");
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const prisma = getPrismaClient();
    const results = kind === "patients"
      ? await commitPatientImport(prisma, doctor.id, parsed.data.batchId, parsed.data.rows)
      : await commitMedicineImport(prisma, doctor.id, parsed.data.rows);
    await prisma.auditEvent.create({ data: { actorId: doctor.id, action: `import.${kind}`, objectType: "import", objectId: parsed.data.batchId, metadata: { created: results.filter((r) => r.outcome === "created").length, updated: results.filter((r) => r.outcome === "updated").length, skipped: results.filter((r) => r.outcome === "skipped").length, failed: results.filter((r) => r.outcome === "failed").length } } });
    return Response.json({ results });
  } catch (error) {
    return internalErrorResponse("import_commit_unhandled_error", error, "Không nhập được dữ liệu lúc này.");
  }
});

async function canViewCost(): Promise<boolean> {
  const doctor = await getCurrentDoctor();
  return doctor ? canNow(doctor, "stock.cost.view") : false;
}
