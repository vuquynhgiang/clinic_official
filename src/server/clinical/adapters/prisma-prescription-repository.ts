import { Prisma, type PrismaClient, type MedicineBaseUnit as PrismaMedicineBaseUnit, type PrescriptionStatus as PrismaPrescriptionStatus } from "@/generated/prisma/client";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import type { PrescriptionRepository, PrescriptionLineRecord, PrescriptionRecord } from "../application/prescription-service";
import { PrescriptionDomainError, type PrescriptionLineInput } from "../domain/prescription-command";

const unitFromPrisma: Record<PrismaMedicineBaseUnit, PrescriptionLineRecord["unitBaseSnapshot"]> = UNIT_LABEL_BY_CODE;
const statusFromPrisma: Record<PrismaPrescriptionStatus, PrescriptionRecord["status"]> = { DRAFT: "DRAFT", PENDING_DISPENSE: "PENDING_DISPENSE", CONFIRMED: "CONFIRMED", CANCELLED: "CANCELLED" };

const lineInclude = { medicine: { select: { id: true, name: true, active: true, prescribingUnit: true, administrationRoute: true } } } satisfies Prisma.PrescriptionLineInclude;
const prescriptionInclude = { lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: lineInclude } } satisfies Prisma.PrescriptionInclude;

type PrismaLine = {
  id: string;
  prescriptionId: string;
  medicineId: string;
  quantityBase: number;
  unitBaseSnapshot: PrismaMedicineBaseUnit;
  conversionUnitSnapshot: number;
  unitPriceSnapshot: number;
  externalPurchase: boolean;
  dosePerTime: { toNumber(): number } | null;
  timesPerDay: number | null;
  days: number | null;
  doseSchedule: unknown;
  mealRelation: string | null;
  asNeeded: boolean;
  notes: string;
  createdAt: Date;
  medicine: { id: string; name: string; active: boolean; prescribingUnit: string | null; administrationRoute: string | null };
};

type PrismaPrescription = Prisma.PrescriptionGetPayload<{ include: typeof prescriptionInclude }>;

function toLine(line: PrismaLine): PrescriptionLineRecord {
  return { ...line, doseSchedule: (Array.isArray(line.doseSchedule) ? line.doseSchedule : null) as PrescriptionLineRecord["doseSchedule"], quantityUnit: line.medicine.prescribingUnit?.trim() || "Cái", dosePerTime: line.dosePerTime ? line.dosePerTime.toNumber() : null, unitBaseSnapshot: unitFromPrisma[line.unitBaseSnapshot], lineAmount: line.externalPurchase ? 0 : line.quantityBase * line.unitPriceSnapshot };
}

function toRecord(prescription: PrismaPrescription): PrescriptionRecord {
  const lines = prescription.lines.map(toLine);
  return { id: prescription.id, visitId: prescription.visitId, status: statusFromPrisma[prescription.status], totalAmount: prescription.totalAmount, lines };
}


/**
 * Phần liều của dòng toa. Có lịch theo buổi thì xóa liều đều (một nguồn duy nhất); gửi liều đều mà không gửi lịch thì xóa lịch cũ.
 * Thiếu key = giữ nguyên (client cũ), null hoặc rỗng = xóa.
 */
function doseData(input: PrescriptionLineInput) {
  const data: Record<string, unknown> = {};
  if (input.doseSchedule !== undefined) {
    if (input.doseSchedule && input.doseSchedule.length > 0) { data.doseSchedule = input.doseSchedule; data.dosePerTime = null; data.timesPerDay = null; }
    else data.doseSchedule = Prisma.DbNull;
  } else if ((input.dosePerTime !== undefined && input.dosePerTime !== null) || (input.timesPerDay !== undefined && input.timesPerDay !== null)) data.doseSchedule = Prisma.DbNull;
  if (input.mealRelation !== undefined) data.mealRelation = input.mealRelation;
  if (input.asNeeded !== undefined) data.asNeeded = input.asNeeded;
  return data;
}

export class PrismaPrescriptionRepository implements PrescriptionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByVisitId(visitId: string) {
    const prescription = await this.prisma.prescription.findUnique({ where: { visitId }, include: prescriptionInclude });
    return prescription ? toRecord(prescription) : null;
  }

  private async findDraftAggregate(transaction: Prisma.TransactionClient, visitId: string) {
    const rows = await transaction.$queryRaw<Array<{ prescription_id: string; visit_status: string; prescription_status: string }>>(Prisma.sql`
      SELECT p.id AS prescription_id, v.status::text AS visit_status, p.status::text AS prescription_status
      FROM prescriptions p
      JOIN clinical_visits v ON v.id = p.visit_id
      WHERE p.visit_id = ${visitId}::uuid
      FOR UPDATE OF p, v
    `);
    const aggregate = rows[0];
    if (!aggregate) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");
    if (aggregate.visit_status !== "DRAFT" || aggregate.prescription_status !== "DRAFT") throw new PrescriptionDomainError("CONFLICT", "Chỉ toa thuốc nháp của lượt khám nháp mới được chỉnh sửa.");
    return { id: aggregate.prescription_id };
  }

  private async refreshTotal(transaction: Prisma.TransactionClient, prescriptionId: string) {
    // Dòng mua ngoài không tính tiền: phòng khám không bán thuốc đó.
    const lines = await transaction.prescriptionLine.findMany({ where: { prescriptionId, externalPurchase: false }, select: { quantityBase: true, unitPriceSnapshot: true } });
    const totalAmount = lines.reduce((total: number, line: { quantityBase: number; unitPriceSnapshot: number }) => total + line.quantityBase * line.unitPriceSnapshot, 0);
    if (totalAmount > 2147483647) throw new PrescriptionDomainError("VALIDATION_ERROR", "Tổng tiền toa thuốc vượt quá giới hạn cho phép.");
    await transaction.prescription.update({ where: { id: prescriptionId }, data: { totalAmount } });
  }

  private async readAggregate(transaction: Prisma.TransactionClient, prescriptionId: string) {
    const prescription = await transaction.prescription.findUnique({ where: { id: prescriptionId }, include: prescriptionInclude });
    if (!prescription) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của lượt khám.");
    return toRecord(prescription);
  }

  async createLine(visitId: string, input: PrescriptionLineInput, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const prescription = await this.findDraftAggregate(transaction, visitId);
      const medicine = await transaction.medicine.findUnique({ where: { id: input.medicineId } });
      if (!medicine) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy thuốc.");
      if (!medicine.active) throw new PrescriptionDomainError("CONFLICT", "Không thể kê thuốc đã ngừng sử dụng.");
      const line = await transaction.prescriptionLine.create({ data: { prescriptionId: prescription.id, medicineId: medicine.id, quantityBase: input.quantityBase, unitBaseSnapshot: medicine.unitBase, conversionUnitSnapshot: medicine.conversionUnit, unitPriceSnapshot: input.unitPrice ?? medicine.price, externalPurchase: input.externalPurchase ?? false, dosePerTime: input.dosePerTime ?? null, timesPerDay: input.timesPerDay ?? null, days: input.days ?? null, notes: input.notes, ...doseData(input) } as Prisma.PrescriptionLineUncheckedCreateInput });
      await this.refreshTotal(transaction, prescription.id);
      await transaction.auditEvent.create({ data: { actorId, action: "PRESCRIPTION_LINE_CREATED", objectType: "PrescriptionLine", objectId: line.id, metadata: { prescriptionId: prescription.id, medicineId: medicine.id, quantityBase: input.quantityBase } } });
      return this.readAggregate(transaction, prescription.id);
    });
  }

  async updateLine(visitId: string, lineId: string, input: PrescriptionLineInput, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const prescription = await this.findDraftAggregate(transaction, visitId);
      const current = await transaction.prescriptionLine.findFirst({ where: { id: lineId, prescriptionId: prescription.id } });
      if (!current) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy dòng toa thuốc trong lượt khám.");
      const medicine = await transaction.medicine.findUnique({ where: { id: input.medicineId } });
      if (!medicine) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy thuốc.");
      if (!medicine.active) throw new PrescriptionDomainError("CONFLICT", "Không thể kê thuốc đã ngừng sử dụng.");
      // Giữ nguyên ảnh chụp quy cách và giá lúc kê khi vẫn là thuốc cũ (đổi giá danh mục sau đó không làm đổi toa); đổi sang thuốc khác thì chụp lại.
      const sameMedicine = medicine.id === current.medicineId;
      const snapshot = sameMedicine
        ? { unitBaseSnapshot: current.unitBaseSnapshot, conversionUnitSnapshot: current.conversionUnitSnapshot, unitPriceSnapshot: input.unitPrice ?? current.unitPriceSnapshot }
        : { unitBaseSnapshot: medicine.unitBase, conversionUnitSnapshot: medicine.conversionUnit, unitPriceSnapshot: input.unitPrice ?? medicine.price };
      await transaction.prescriptionLine.update({ where: { id: current.id }, data: { medicineId: medicine.id, quantityBase: input.quantityBase, ...snapshot, ...(input.externalPurchase === undefined ? {} : { externalPurchase: input.externalPurchase }), ...(input.dosePerTime === undefined ? {} : { dosePerTime: input.dosePerTime }), ...(input.timesPerDay === undefined ? {} : { timesPerDay: input.timesPerDay }), ...(input.days === undefined ? {} : { days: input.days }), notes: input.notes, ...doseData(input) } as Prisma.PrescriptionLineUncheckedUpdateInput });
      await this.refreshTotal(transaction, prescription.id);
      await transaction.auditEvent.create({ data: { actorId, action: "PRESCRIPTION_LINE_UPDATED", objectType: "PrescriptionLine", objectId: current.id, metadata: { prescriptionId: prescription.id, medicineId: medicine.id, quantityBase: input.quantityBase } } });
      return this.readAggregate(transaction, prescription.id);
    });
  }

  async deleteLine(visitId: string, lineId: string, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const prescription = await this.findDraftAggregate(transaction, visitId);
      const current = await transaction.prescriptionLine.findFirst({ where: { id: lineId, prescriptionId: prescription.id } });
      if (!current) throw new PrescriptionDomainError("NOT_FOUND", "Không tìm thấy dòng toa thuốc trong lượt khám.");
      await transaction.prescriptionLine.delete({ where: { id: current.id } });
      await this.refreshTotal(transaction, prescription.id);
      await transaction.auditEvent.create({ data: { actorId, action: "PRESCRIPTION_LINE_DELETED", objectType: "PrescriptionLine", objectId: current.id, metadata: { prescriptionId: prescription.id, medicineId: current.medicineId } } });
      return this.readAggregate(transaction, prescription.id);
    });
  }
}
