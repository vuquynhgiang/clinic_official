import type { PrismaClient } from "@/generated/prisma/client";
import type { MedicineRepository, MedicineListResult, MedicineRecord } from "../application/medicine-service";
import type { MedicineFilter, MedicineInput } from "../domain/medicine-command";

function toRecord(medicine: MedicineRecord): MedicineRecord { return medicine; }

export class PrismaMedicineRepository implements MedicineRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: MedicineFilter): Promise<MedicineListResult> {
    const where = {
      ...(filter.search ? { name: { contains: filter.search, mode: "insensitive" as const } } : {}),
      ...(filter.active === "all" ? {} : { active: filter.active === "active" }),
    };
    const [items, total] = await Promise.all([
      this.prisma.medicine.findMany({ where, orderBy: [{ active: "desc" }, { name: "asc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.medicine.count({ where }),
    ]);
    return { items: items.map(toRecord), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.ceil(total / filter.pageSize) };
  }

  async create(input: MedicineInput, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.create({ data: input });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_CREATED", objectType: "Medicine", objectId: medicine.id } });
      return medicine;
    });
  }

  async update(id: string, input: MedicineInput, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.update({ where: { id }, data: input });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_UPDATED", objectType: "Medicine", objectId: medicine.id } });
      return medicine;
    });
  }

  async deactivate(id: string, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.update({ where: { id }, data: { active: false } });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_DEACTIVATED", objectType: "Medicine", objectId: medicine.id } });
      return medicine;
    });
  }
}
