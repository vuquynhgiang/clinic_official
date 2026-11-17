import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";

const optionalText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional();
export const SupplierInputSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên nhà cung cấp.").max(200, "Tên tối đa 200 ký tự.").transform((value) => value.replace(/\s+/g, " ")),
  taxCode: optionalText(20), phone: optionalText(30), address: optionalText(500),
});
export type SupplierInput = z.infer<typeof SupplierInputSchema>;
const select = { id: true, name: true, taxCode: true, phone: true, address: true } as const;

export class PrismaSupplierRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(search = "") {
    const text = search.trim();
    return this.prisma.supplier.findMany({ where: text ? { OR: [{ name: { contains: text, mode: "insensitive" } }, { taxCode: { contains: text, mode: "insensitive" } }, { phone: { contains: text } }] } : undefined, orderBy: { name: "asc" }, take: 500, select });
  }

  /** Tạo nhanh ở phiếu nhập: trùng tên (không phân biệt hoa thường) thì dùng lại nhà cung cấp đã có thay vì tạo bản thứ hai. */
  async createOrGet(input: SupplierInput, actorId: string): Promise<{ item: Awaited<ReturnType<PrismaSupplierRepository["list"]>>[number]; existing: boolean }> {
    const find = () => this.prisma.supplier.findFirst({ where: { name: { equals: input.name, mode: "insensitive" } }, select });
    const existing = await find();
    if (existing) return { item: existing, existing: true };
    try {
      const item = await this.prisma.$transaction(async (tx) => {
        const created = await tx.supplier.create({ data: { name: input.name, taxCode: input.taxCode ?? null, phone: input.phone ?? null, address: input.address ?? null }, select });
        await tx.auditEvent.create({ data: { actorId, action: "SUPPLIER_CREATED", objectType: "Supplier", objectId: created.id } });
        return created;
      });
      return { item, existing: false };
    } catch (error) {
      // Hai người cùng tạo một tên: chỉ một bản được ghi, người còn lại nhận bản đó.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { const again = await find(); if (again) return { item: again, existing: true }; }
      throw error;
    }
  }
}
