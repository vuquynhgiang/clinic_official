import type { PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { upsertBy } from "@/server/shared/upsert";
import { isBrandColor, normalizeBrandColor } from "@/shared/brand-palette";
import { currentTenantId } from "@/server/tenancy/tenant-context";

const NIL_TENANT = "00000000-0000-0000-0000-000000000000";

/** Nhận diện thương hiệu của phòng khám (bảng tenant_branding). Logo lưu trong kho tệp (đường vật lý có tiền tố tenant). */
export class BrandingError extends createDomainErrorClass<"VALIDATION_ERROR">("BrandingError") {}

export const BRAND_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const BRAND_LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };

/** `name`: tên hiển thị ở thanh bên (tên doanh nghiệp tự đặt, không có thì tên phòng khám trên hệ thống); null = "TH CLINIC". */
export type Branding = { color: string | null; logoUrl: string | null; name: string | null };

/** Trống = mặc định TH Clinic. `logoUrl` kèm phiên bản để trình duyệt tải lại khi đổi logo. */
export async function getBranding(prisma: Pick<PrismaClient, "tenantBranding" | "tenantSettings" | "tenant">): Promise<Branding> {
  const [row, settings] = await Promise.all([
    prisma.tenantBranding.findUnique({ where: { id: 1 } }),
    prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } }),
  ]);
  return {
    color: row?.color ?? null,
    logoUrl: row?.logoKey ? `/api/settings/brand/logo?v=${row.updatedAt.getTime()}` : null,
    name: settings?.businessName?.trim() || (await tenantName(prisma)),
  };
}

/** Tên phòng khám trên hệ thống (bảng tenants, chỉ có ở database dùng chung); database riêng không có thì null. */
async function tenantName(prisma: Pick<PrismaClient, "tenant">): Promise<string | null> {
  const tenantId = currentTenantId();
  if (!tenantId || tenantId === NIL_TENANT) return null;
  return (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name?.trim() || null;
}

/** `null` = về màu mặc định. */
export async function setBrandColor(prisma: PrismaClient, input: unknown, actorId: string): Promise<Branding> {
  const color = input === null ? null : typeof input === "string" ? normalizeBrandColor(input) : undefined;
  if (color === undefined || (color !== null && !isBrandColor(color))) throw new BrandingError("VALIDATION_ERROR", "Màu chủ đạo phải dạng #rrggbb.");
  await prisma.$transaction(async (transaction) => {
    await upsertBy(transaction.tenantBranding, { id: 1 }, { id: 1, color, updatedBy: actorId }, { color, updatedBy: actorId });
    await transaction.auditEvent.create({ data: { actorId, action: "BRAND_COLOR_UPDATED", objectType: "TenantBranding", objectId: "1", metadata: { color } } });
  });
  return getBranding(prisma);
}

export async function setBrandLogo(prisma: PrismaClient, storage: { put(input: { key: string; body: Buffer; contentType: string }): Promise<unknown> }, file: File, actorId: string): Promise<Branding> {
  const extension = BRAND_LOGO_TYPES[file.type];
  if (!extension) throw new BrandingError("VALIDATION_ERROR", "Logo chỉ hỗ trợ ảnh PNG, JPG, WebP hoặc SVG.");
  if (file.size > BRAND_LOGO_MAX_BYTES) throw new BrandingError("VALIDATION_ERROR", "Logo tối đa 2 MB.");
  const key = `branding/logo-${Date.now()}.${extension}`;
  await storage.put({ key, body: Buffer.from(await file.arrayBuffer()), contentType: file.type });
  await prisma.$transaction(async (transaction) => {
    await upsertBy(transaction.tenantBranding, { id: 1 }, { id: 1, logoKey: key, logoContentType: file.type, updatedBy: actorId }, { logoKey: key, logoContentType: file.type, updatedBy: actorId });
    await transaction.auditEvent.create({ data: { actorId, action: "BRAND_LOGO_UPDATED", objectType: "TenantBranding", objectId: "1", metadata: { contentType: file.type, size: file.size } } });
  });
  return getBranding(prisma);
}

export async function removeBrandLogo(prisma: PrismaClient, actorId: string): Promise<Branding> {
  await prisma.$transaction(async (transaction) => {
    await transaction.tenantBranding.updateMany({ where: { id: 1 }, data: { logoKey: null, logoContentType: null, updatedBy: actorId } });
    await transaction.auditEvent.create({ data: { actorId, action: "BRAND_LOGO_REMOVED", objectType: "TenantBranding", objectId: "1" } });
  });
  return getBranding(prisma);
}
