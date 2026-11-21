import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { upsertBy } from "@/server/shared/upsert";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { isPrintDocType, PRINT_DOC_TYPES, printTemplateSchema, resolvePrintTemplate, type PrintDocType, type PrintTemplate } from "@/shared/print-templates";

export class PrintTemplateError extends createDomainErrorClass<"VALIDATION_ERROR">("PrintTemplateError") {}

export function parseDocType(value: unknown): PrintDocType {
  if (typeof value !== "string" || !isPrintDocType(value)) throw new PrintTemplateError("VALIDATION_ERROR", "Loại phiếu không hợp lệ.");
  return value;
}

/**
 * Mẫu của một loại phiếu cho trang in (không có cấu hình thì mặc định). `at` là thời điểm phát hành của phiếu: có thì dùng phiên bản có hiệu lực lúc đó,
 * chưa có phiên bản nào lúc đó thì mặc định; không có thì dùng cấu hình hiện hành.
 */
export async function getPrintTemplate(prisma: PrismaClient, docType: PrintDocType, at: Date | null = null): Promise<PrintTemplate> {
  if (at) {
    const version = await prisma.printTemplateVersion.findFirst({ where: { docType, createdAt: { lte: at } }, orderBy: { version: "desc" } });
    return resolvePrintTemplate(docType, version?.config);
  }
  const row = await prisma.printTemplate.findUnique({ where: { docType } });
  return resolvePrintTemplate(docType, row?.config);
}

async function recordTemplateVersion(transaction: Prisma.TransactionClient, docType: PrintDocType, config: unknown, actorId: string): Promise<void> {
  const last = await transaction.printTemplateVersion.findFirst({ where: { docType }, orderBy: { version: "desc" }, select: { version: true } });
  await transaction.printTemplateVersion.create({ data: { docType, version: (last?.version ?? 0) + 1, config: (config ?? undefined) as Prisma.InputJsonValue | undefined, createdBy: actorId } });
}

/** Mẫu của mọi loại phiếu cho màn cấu hình; `custom` cho biết loại phiếu đã có cấu hình riêng. */
export async function listPrintTemplates(prisma: PrismaClient): Promise<Array<{ docType: PrintDocType; custom: boolean; template: PrintTemplate }>> {
  const rows = await prisma.printTemplate.findMany();
  return PRINT_DOC_TYPES.map((docType) => {
    const row = rows.find((item) => item.docType === docType);
    return { docType, custom: Boolean(row), template: resolvePrintTemplate(docType, row?.config) };
  });
}

export async function savePrintTemplate(prisma: PrismaClient, docType: PrintDocType, input: unknown, actorId: string): Promise<PrintTemplate> {
  const parsed = printTemplateSchema(docType).safeParse(input);
  if (!parsed.success) throw new PrintTemplateError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Mẫu in không hợp lệ.");
  await prisma.$transaction(async (transaction) => {
    await upsertBy(transaction.printTemplate, { docType }, { docType, config: parsed.data, updatedBy: actorId }, { config: parsed.data, updatedBy: actorId });
    await recordTemplateVersion(transaction, docType, parsed.data, actorId);
    await transaction.auditEvent.create({ data: { actorId, action: "PRINT_TEMPLATE_UPDATED", objectType: "PrintTemplate", objectId: docType, metadata: { fields: parsed.data.patientFields.length, signers: parsed.data.signers.map((signer) => signer.key), paper: parsed.data.paper } } });
  });
  return parsed.data;
}

/** Xóa cấu hình riêng để quay về mẫu mặc định. */
export async function resetPrintTemplate(prisma: PrismaClient, docType: PrintDocType, actorId: string): Promise<PrintTemplate> {
  await prisma.$transaction(async (transaction) => {
    await transaction.printTemplate.deleteMany({ where: { docType } });
    await recordTemplateVersion(transaction, docType, null, actorId);
    await transaction.auditEvent.create({ data: { actorId, action: "PRINT_TEMPLATE_RESET", objectType: "PrintTemplate", objectId: docType, metadata: {} } });
  });
  return resolvePrintTemplate(docType, null);
}
