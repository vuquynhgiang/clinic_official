import { z } from "zod";
import { upsertBy } from "@/server/shared/upsert";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export class PrintIdentityError extends createDomainErrorClass<"VALIDATION_ERROR">("PrintIdentityError") {}

const text = (label: string, max: number) => z.string().trim().max(max, `${label} tối đa ${max} ký tự.`).nullable().optional();
const UpdateSchema = z.object({
  displayName: text("Tên in", 200), tagline: text("Khẩu hiệu", 300), workingHours: text("Giờ làm việc", 300),
  address: text("Địa chỉ", 300), contact: text("Liên hệ", 300), signPlace: text("Nơi ký", 100),
}).strict();

export type PrintIdentityInput = z.infer<typeof UpdateSchema>;
/** Giá trị đã lưu (chuỗi trống nghĩa là chưa nhập). */
export type PrintIdentityView = { displayName: string; tagline: string; workingHours: string; address: string; contact: string; signPlace: string; hasLogo: boolean; updatedAt: string | null };
/** Giá trị dùng khi in: tên in luôn có (rơi về tên doanh nghiệp rồi "TH CLINIC"); các dòng khác trống thì bỏ qua. */
export type PrintIdentity = { name: string; tagline: string; workingHours: string; address: string; contact: string; signPlace: string; logoUrl: string | null };

const FALLBACK_NAME = "TH CLINIC";
const clean = (value: string | null | undefined) => value?.trim() ?? "";

export async function getPrintIdentityView(prisma: PrismaClient): Promise<PrintIdentityView> {
  const row = await prisma.printIdentity.findUnique({ where: { id: 1 } });
  return {
    displayName: clean(row?.displayName), tagline: clean(row?.tagline), workingHours: clean(row?.workingHours), address: clean(row?.address),
    contact: clean(row?.contact), signPlace: clean(row?.signPlace), hasLogo: Boolean(row?.logoKey), updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

/**
 * Nhận diện phòng khám cho các trang in. `at` là thời điểm phát hành của phiếu: có thì dùng phiên bản có hiệu lực lúc đó (đổi cấu hình sau đó không làm phiếu cũ
 * in khác), không có thì dùng cấu hình hiện hành. Chưa có phiên bản nào lúc đó nghĩa là phòng khám chưa cấu hình: chỉ còn tên doanh nghiệp.
 */
export async function getPrintIdentity(prisma: PrismaClient, at: Date | null = null): Promise<PrintIdentity> {
  const settings = await prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } });
  if (at) {
    const version = await prisma.printIdentityVersion.findFirst({ where: { createdAt: { lte: at } }, orderBy: { version: "desc" } });
    return {
      name: clean(version?.displayName) || clean(settings?.businessName) || FALLBACK_NAME,
      tagline: clean(version?.tagline), workingHours: clean(version?.workingHours), address: clean(version?.address), contact: clean(version?.contact), signPlace: clean(version?.signPlace),
      logoUrl: version?.logoKey ? `/api/settings/print/logo?ver=${version.id}` : null,
    };
  }
  const row = await prisma.printIdentity.findUnique({ where: { id: 1 } });
  return {
    name: clean(row?.displayName) || clean(settings?.businessName) || FALLBACK_NAME,
    tagline: clean(row?.tagline), workingHours: clean(row?.workingHours), address: clean(row?.address), contact: clean(row?.contact), signPlace: clean(row?.signPlace),
    logoUrl: row?.logoKey ? `/api/settings/print/logo?v=${row.updatedAt.getTime()}` : null,
  };
}

/** Ghi một phiên bản mới của nhận diện từ cấu hình hiện hành (gọi trong cùng giao dịch với thay đổi). */
export async function recordIdentityVersion(transaction: Prisma.TransactionClient, actorId: string): Promise<void> {
  const row = await transaction.printIdentity.findUnique({ where: { id: 1 } });
  if (!row) return;
  const last = await transaction.printIdentityVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } });
  await transaction.printIdentityVersion.create({
    data: {
      version: (last?.version ?? 0) + 1, displayName: row.displayName, tagline: row.tagline, workingHours: row.workingHours, address: row.address, contact: row.contact,
      signPlace: row.signPlace, logoKey: row.logoKey, logoContentType: row.logoContentType, createdBy: actorId,
    },
  });
}

export async function savePrintIdentity(prisma: PrismaClient, input: unknown, actorId: string): Promise<PrintIdentityView> {
  const parsed = UpdateSchema.safeParse(input ?? {});
  if (!parsed.success) throw new PrintIdentityError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Thông tin mẫu in không hợp lệ.");
  const data = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined).map(([key, value]) => [key, clean(value) || null]));
  await prisma.$transaction(async (transaction) => {
    await upsertBy(transaction.printIdentity, { id: 1 }, { id: 1, ...data, updatedBy: actorId }, { ...data, updatedBy: actorId });
    await recordIdentityVersion(transaction, actorId);
    await transaction.auditEvent.create({ data: { actorId, action: "PRINT_IDENTITY_UPDATED", objectType: "PrintIdentity", objectId: "1", metadata: { fields: Object.keys(data) } } });
  });
  return getPrintIdentityView(prisma);
}
