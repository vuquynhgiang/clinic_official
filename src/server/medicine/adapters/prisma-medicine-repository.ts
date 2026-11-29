import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { MedicineBaseUnit as PrismaMedicineBaseUnit, MedicineType as PrismaMedicineType } from "@/generated/prisma/enums";
import { UNIT_CODE_BY_LABEL, UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import type { MedicineRepository, MedicineListResult, MedicineRecord, MedicineSpecificationRecord } from "../application/medicine-service";
import { MedicineDomainError, type MedicineFilter, type MedicineInput, type MedicineSpecificationInput } from "../domain/medicine-command";

const unitToPrisma = UNIT_CODE_BY_LABEL;
const typeToPrisma = { "Thuốc uống": "ORAL", "Thuốc tiêm": "INJECTABLE", "Dụng cụ y tế": "MEDICAL_DEVICE" } as const;
const unitFromPrisma: Record<PrismaMedicineBaseUnit, MedicineRecord["unitBase"]> = UNIT_LABEL_BY_CODE;
const typeFromPrisma: Record<PrismaMedicineType, MedicineRecord["medicineType"]> = { ORAL: "Thuốc uống", INJECTABLE: "Thuốc tiêm", MEDICAL_DEVICE: "Dụng cụ y tế" };
/** Bảng national_drugs là bản sao toàn cục (không khóa ngoại): kiểm tra id liên kết tồn tại trước khi ghi. */
async function assertNationalDrug(transaction: Pick<PrismaClient, "nationalDrug">, id: string | null | undefined) {
  if (id && !(await transaction.nationalDrug.findUnique({ where: { id }, select: { id: true } }))) throw new MedicineDomainError("VALIDATION_ERROR", "Thuốc trong danh mục quốc gia không tồn tại.");
}
async function createInTransaction(transaction: Prisma.TransactionClient, input: MedicineInput, actorId: string): Promise<MedicineRecord> {
  await assertNationalDrug(transaction, input.nationalDrugId);
  if (input.code && await transaction.medicine.findFirst({ where: { code: input.code }, select: { id: true } })) throw new MedicineDomainError("CONFLICT", `Mã thuốc ${input.code} đã tồn tại.`);
  const medicine = await transaction.medicine.create({ data: toPrismaInput(input) });
  await transaction.medicineSpecification.create({ data: { medicineId: medicine.id, barcode: input.barcode ?? null, unitBase: unitToPrisma[input.unitBase], conversionUnit: input.conversionUnit, effectiveFrom: medicine.createdAt } });
  await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_CREATED", objectType: "Medicine", objectId: medicine.id } });
  return toRecord(medicine as PrismaMedicineRecord);
}
type PrismaMedicineRecord = Omit<MedicineRecord, "unitBase" | "medicineType"> & { unitBase: PrismaMedicineBaseUnit; medicineType: PrismaMedicineType };

function toRecord(medicine: PrismaMedicineRecord): MedicineRecord { return { ...medicine, unitBase: unitFromPrisma[medicine.unitBase], medicineType: typeFromPrisma[medicine.medicineType] }; }
function toPrismaInput(input: MedicineInput) { return { ...input, unitBase: unitToPrisma[input.unitBase], medicineType: typeToPrisma[input.medicineType] }; }
function toSpecificationRecord(specification: { id: string; medicineId: string; barcode: string | null; unitBase: PrismaMedicineBaseUnit; conversionUnit: number; effectiveFrom: Date; effectiveTo: Date | null }): MedicineSpecificationRecord { return { ...specification, unitBase: unitFromPrisma[specification.unitBase] }; }

/** Thuốc (không phải dụng cụ y tế) thiếu số đăng ký, hoạt chất hoặc đơn vị kê đơn. */
export const nationalGapWhere = {
  medicineType: { not: "MEDICAL_DEVICE" as const },
  OR: [{ registrationNumber: null }, { registrationNumber: { startsWith: "TAM-" } }, { activeIngredient: null }, { prescribingUnit: null }],
};

export class PrismaMedicineRepository implements MedicineRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: MedicineFilter): Promise<MedicineListResult> {
    const where = {
      // Tìm theo tên, mã thuốc (đầu chuỗi) hoặc barcode (đúng).
      ...(filter.search ? { OR: [{ name: { contains: filter.search, mode: "insensitive" as const } }, { code: { startsWith: filter.search.trim().toUpperCase() } }, { barcode: filter.search.trim() }] } : {}),
      ...(filter.active === "all" ? {} : { active: filter.active === "active" }),
      ...(filter.nationalGaps ? nationalGapWhere : {}),
    };
    const [items, total, nationalGapCount] = await Promise.all([
      this.prisma.medicine.findMany({ where, orderBy: [{ active: "desc" }, { name: "asc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.medicine.count({ where }),
      this.prisma.medicine.count({ where: { active: true, ...nationalGapWhere } }),
    ]);
    return { items: items.map(toRecord), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)), nationalGapCount };
  }

  async create(input: MedicineInput, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction((transaction) => createInTransaction(transaction, input, actorId));
  }

  /** Tạo cả lô trong MỘT transaction (lỗi một dòng thì không ghi dòng nào); mã thuốc do trigger cấp lần lượt. Có idempotency. */
  async createMany(inputs: MedicineInput[], actorId: string, idempotencyKey: string, requestHash: string): Promise<{ items: MedicineRecord[]; replayed: boolean }> {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.medicineBulkRequest.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new MedicineDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
        const ids = existing.medicineIds as string[];
        const rows = await transaction.medicine.findMany({ where: { id: { in: ids } } });
        return { items: ids.map((id) => toRecord(rows.find((row) => row.id === id)!)), replayed: true };
      }
      const items: MedicineRecord[] = [];
      for (const input of inputs) items.push(await createInTransaction(transaction, input, actorId));
      await transaction.medicineBulkRequest.create({ data: { idempotencyKey, requestHash, medicineIds: items.map((item) => item.id) } });
      return { items, replayed: false };
    });
  }

  async replayBulk(idempotencyKey: string, requestHash: string): Promise<MedicineRecord[] | null> {
    const existing = await this.prisma.medicineBulkRequest.findUnique({ where: { idempotencyKey } });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) throw new MedicineDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
    const ids = existing.medicineIds as string[];
    const rows = await this.prisma.medicine.findMany({ where: { id: { in: ids } } });
    return ids.map((id) => toRecord(rows.find((row) => row.id === id) as PrismaMedicineRecord));
  }

  /** Thuốc đang có trong danh mục (kể cả đã ngừng) trùng liên kết quốc gia hoặc số đăng ký. */
  async findByNationalOrRegistration(nationalDrugIds: string[], registrationNumbers: string[]) {
    if (nationalDrugIds.length === 0 && registrationNumbers.length === 0) return [];
    return this.prisma.medicine.findMany({ where: { OR: [{ nationalDrugId: { in: nationalDrugIds } }, { registrationNumber: { in: registrationNumbers } }] }, select: { id: true, code: true, name: true, nationalDrugId: true, registrationNumber: true } });
  }

  async update(id: string, input: MedicineInput, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.medicine.findUniqueOrThrow({ where: { id } });
      await assertNationalDrug(transaction, input.nationalDrugId);
      const specificationChanged = current.barcode !== (input.barcode ?? null) || current.unitBase !== unitToPrisma[input.unitBase] || current.conversionUnit !== input.conversionUnit;
      const data = toPrismaInput(input);
      delete data.code; // mã thuốc không sửa được (database cũng chặn bằng trigger)
      const medicine = await transaction.medicine.update({ where: { id }, data });
      if (specificationChanged) {
        const now = new Date();
        await transaction.medicineSpecification.updateMany({ where: { medicineId: id, effectiveTo: null, effectiveFrom: { lte: now } }, data: { effectiveTo: now } });
        await transaction.medicineSpecification.create({ data: { medicineId: id, barcode: input.barcode ?? null, unitBase: unitToPrisma[input.unitBase], conversionUnit: input.conversionUnit, effectiveFrom: now } });
      }
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_UPDATED", objectType: "Medicine", objectId: medicine.id } });
      return toRecord(medicine);
    });
  }

  async deactivate(id: string, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.update({ where: { id }, data: { active: false } });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_DEACTIVATED", objectType: "Medicine", objectId: medicine.id } });
      return toRecord(medicine);
    });
  }

  async activate(id: string, actorId: string): Promise<MedicineRecord> {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.update({ where: { id }, data: { active: true } });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_ACTIVATED", objectType: "Medicine", objectId: medicine.id } });
      return toRecord(medicine);
    });
  }

  async lookupBarcode(barcode: string, at = new Date()) {
    const specification = await this.prisma.medicineSpecification.findFirst({ where: { barcode, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }], medicine: { active: true } }, orderBy: { effectiveFrom: "desc" }, include: { medicine: true } });
    if (!specification) return null;
    return { medicine: toRecord(specification.medicine), specification: toSpecificationRecord(specification) };
  }

  async listSpecifications(medicineId: string) {
    const specifications = await this.prisma.medicineSpecification.findMany({ where: { medicineId }, orderBy: { effectiveFrom: "desc" } });
    return specifications.map(toSpecificationRecord);
  }

  async createSpecification(medicineId: string, input: MedicineSpecificationInput, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const medicine = await transaction.medicine.findUnique({ where: { id: medicineId } });
      if (!medicine) throw new MedicineDomainError("NOT_FOUND", "Không tìm thấy thuốc.");
      if (!medicine.active) throw new MedicineDomainError("CONFLICT", "Không thể thêm quy cách cho thuốc đã ngừng sử dụng.");
      if (input.effectiveFrom < medicine.createdAt) throw new MedicineDomainError("VALIDATION_ERROR", "Thời điểm hiệu lực không được trước ngày tạo thuốc.");
      const end = input.effectiveTo ?? new Date("9999-12-31T00:00:00.000Z");
      const overlap = await transaction.medicineSpecification.findFirst({ where: { medicineId, effectiveFrom: { lt: end }, AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: input.effectiveFrom } }] }] } });
      if (overlap) throw new MedicineDomainError("CONFLICT", "Khoảng hiệu lực quy cách bị chồng lấn.");
      if (input.barcode) {
        const barcodeOverlap = await transaction.medicineSpecification.findFirst({ where: { barcode: input.barcode, effectiveFrom: { lt: end }, AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: input.effectiveFrom } }] }] } });
        if (barcodeOverlap) throw new MedicineDomainError("CONFLICT", "Barcode đã tồn tại trong thời gian hiệu lực.");
      }
      const specification = await transaction.medicineSpecification.create({ data: { medicineId, barcode: input.barcode ?? null, unitBase: unitToPrisma[input.unitBase], conversionUnit: input.conversionUnit, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null } });
      if (input.effectiveFrom <= new Date() && !input.effectiveTo) await transaction.medicine.update({ where: { id: medicineId }, data: { barcode: input.barcode ?? null, unitBase: unitToPrisma[input.unitBase], conversionUnit: input.conversionUnit } });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_SPECIFICATION_CREATED", objectType: "MedicineSpecification", objectId: specification.id } });
      return toSpecificationRecord(specification);
    });
  }
}
