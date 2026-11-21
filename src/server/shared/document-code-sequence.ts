import { Prisma, type PrismaClient } from "@/generated/prisma/client";

export type DocumentCodeKind = "RECEIPT" | "COUNT" | "TRANSFER" | "DISPATCH" | "VISIT" | "APPOINTMENT" | "PAYMENT";

const prefixByKind: Record<DocumentCodeKind, string> = { RECEIPT: "NK", COUNT: "KK", TRANSFER: "CK", DISPATCH: "XK", VISIT: "PK", APPOINTMENT: "LH", PAYMENT: "PT" };

/** Prefix mã phiếu theo ngày nghiệp vụ (Date 00:00 UTC của cột @db.Date), ví dụ NK240926-. */
export function documentCodePrefix(kind: DocumentCodeKind, date: Date) {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear()).slice(-2);
  return `${prefixByKind[kind]}${day}${month}${year}-`;
}

function formatCode(prefix: string, number: number) {
  return `${prefix}${String(number).padStart(3, "0")}`;
}

/** Cấp mã phiếu kế tiếp; phải gọi trong cùng transaction tạo phiếu để rollback thì số cũng rollback. */
export async function allocateDocumentCode(transaction: Prisma.TransactionClient, kind: DocumentCodeKind, date: Date) {
  const prefix = documentCodePrefix(kind, date);
  const rows = await transaction.$queryRaw<Array<{ last_number: number }>>(Prisma.sql`
    INSERT INTO "inventory_document_code_sequences" ("prefix", "last_number")
    VALUES (${prefix}, 1)
    ON CONFLICT ("tenant_id", "prefix") DO UPDATE SET "last_number" = "inventory_document_code_sequences"."last_number" + 1
    RETURNING "last_number"
  `);
  return formatCode(prefix, rows[0].last_number);
}

/** Mã preview cho client; không giữ chỗ, mã thật do allocateDocumentCode cấp khi lưu. */
export async function previewDocumentCode(database: PrismaClient | Prisma.TransactionClient, kind: DocumentCodeKind, date: Date) {
  const prefix = documentCodePrefix(kind, date);
  const sequence = await database.inventoryDocumentCodeSequence.findUnique({ where: { prefix }, select: { lastNumber: true } });
  return formatCode(prefix, (sequence?.lastNumber ?? 0) + 1);
}
