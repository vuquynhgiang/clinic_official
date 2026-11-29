import { enqueuePatientAppChange } from "@/server/patient-app/outbox";
import { allocateDailySequence } from "@/server/shared/upsert";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { clinicDayRange, clinicToday, clinicTodayDate } from "@/shared/clinic-date";
import { allocateFefo, allocateManual, type FefoAvailableCandidate, type FefoPreviewLine, type FefoPrescriptionLine } from "../inventory/application/fefo-preview-service";
import { loadFefoCandidates } from "../inventory/adapters/fefo-candidates";
import { postLedgerEntryInTransaction } from "../inventory/adapters/prisma-inventory-repository";
import { withTransactionRetry } from "../inventory/application/post-ledger-entry";
import { PharmacyDomainError, type CreateSaleInput } from "./pharmacy-command";

export type SaleAllocation = { lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; quantityBase: number };
export type PendingVisit = { visitId: string; visitCode: string | null; patientCode: string; patientName: string; completedAt: string; lineCount: number; remainingLineCount: number; remainingAmount: number };
export type SaleLineView = { prescriptionLineId: string; medicineId: string; medicineName: string; unit: string; prescribed: number; sold: number; remaining: number; unitPrice: number; notes: string };
export type SaleView = {
  id: string; saleCode: string; visitId: string; visitCode: string | null; patientName: string; patientCode: string; soldAt: string; status: "ACTIVE" | "VOID"; paymentMethod: "CASH" | "TRANSFER" | "CARD"; total: number; voidReason: string | null;
  lines: Array<{ medicineName: string; unit: string; quantity: number; unitPrice: number; amount: number; allocations: SaleAllocation[] }>;
};
export type VisitSaleDetail = { visitId: string; visitCode: string | null; visitStatus: string; billedWithVisit: boolean; patient: { code: string; name: string; phone: string | null }; lines: SaleLineView[]; sales: SaleView[] };
/** Một lô/vị trí được phân bổ khi xem trước: kèm `stockId` để dược sĩ chỉnh lại. */
export type PreviewAllocation = SaleAllocation & { stockId: string };
export type SalePreview = {
  fullyAvailable: boolean; total: number;
  lines: Array<{ prescriptionLineId: string; medicineName: string; unit: string; quantity: number; unitPrice: number; amount: number; shortage: number; allocations: PreviewAllocation[]; availableCandidates: FefoAvailableCandidate[] }>;
};
type ManualAllocation = { prescriptionLineId: string; stockId: string; quantity: number };

const TX = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const unitOf = (medicine: { prescribingUnit: string | null }) => medicine.prescribingUnit?.trim() || "Cái";
/** Mã phiếu bán thuốc `BT<ddMMyy>-<NNN>`, cùng quy ước với các mã phiếu khác. */
const saleDateCode = (date: Date) => `${String(date.getUTCDate()).padStart(2, "0")}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCFullYear()).slice(-2)}`;

type PrescriptionForSale = Prisma.PrescriptionGetPayload<{ include: { visit: { include: { patient: true } }; lines: { include: { medicine: true } } } }>;

async function soldByLine(client: Prisma.TransactionClient | PrismaClient, lineIds: string[]): Promise<Map<string, number>> {
  if (lineIds.length === 0) return new Map();
  const rows = await client.pharmacySaleLine.groupBy({ by: ["prescriptionLineId"], where: { prescriptionLineId: { in: lineIds }, sale: { status: "ACTIVE" } }, _sum: { quantity: true } });
  return new Map(rows.map((row) => [row.prescriptionLineId, row._sum.quantity ?? 0]));
}

/** Dòng bán được ở quầy dược: bỏ dòng "mua ngoài" (bác sĩ đã chỉ định bệnh nhân mua ở nơi khác, vd thuốc có lô quá hạn/sắp hết hạn). */
const sellable = <T extends { externalPurchase: boolean }>(lines: T[]) => lines.filter((line) => !line.externalPurchase);

function toLines(prescription: PrescriptionForSale, sold: Map<string, number>): SaleLineView[] {
  return sellable(prescription.lines).map((line) => {
    const soldQuantity = sold.get(line.id) ?? 0;
    return { prescriptionLineId: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, unit: unitOf(line.medicine), prescribed: line.quantityBase, sold: soldQuantity, remaining: Math.max(0, line.quantityBase - soldQuantity), unitPrice: line.unitPriceSnapshot, notes: line.notes };
  });
}

function toAllocations(value: unknown): SaleAllocation[] {
  return Array.isArray(value) ? (value as SaleAllocation[]) : [];
}

/** Phân bổ FEFO cho các dòng bán lần này, kiểm tra còn lại và tồn kho (chưa ghi gì). */
async function planSale(transaction: Prisma.TransactionClient, prescription: PrescriptionForSale, items: Array<{ prescriptionLineId: string; quantity: number }>, manual?: ManualAllocation[]) {
  if (prescription.visit.status !== "CONFIRMED") throw new PharmacyDomainError("CONFLICT", "Chỉ phiếu khám đã hoàn thành mới bán thuốc tại quầy dược.");
  if (prescription.billedWithVisit) throw new PharmacyDomainError("CONFLICT", "Toa này đã được xuất kho và tính tiền cùng phiếu khám (quy trình cũ), không bán lại ở quầy dược.");
  const sold = await soldByLine(transaction, items.map((item) => item.prescriptionLineId));
  const lineById = new Map(prescription.lines.map((line) => [line.id, line]));
  const requested: FefoPrescriptionLine[] = [];
  for (const item of items) {
    const line = lineById.get(item.prescriptionLineId);
    if (!line) throw new PharmacyDomainError("NOT_FOUND", "Dòng toa không thuộc phiếu khám này.");
    if (line.externalPurchase) throw new PharmacyDomainError("CONFLICT", `${line.medicine.name}: bác sĩ chỉ định mua ngoài, không bán tại quầy dược.`);
    const remaining = line.quantityBase - (sold.get(line.id) ?? 0);
    if (item.quantity > remaining) throw new PharmacyDomainError("CONFLICT", `${line.medicine.name}: còn lại ${Math.max(0, remaining)} chưa bán, không thể bán ${item.quantity}.`);
    requested.push({ id: line.id, prescriptionId: prescription.id, medicineId: line.medicineId, quantityBase: item.quantity, medicine: { id: line.medicine.id, name: line.medicine.name, active: line.medicine.active } });
  }
  const candidates = await loadFefoCandidates(transaction, requested.map((line) => line.medicineId));
  const clinicDate = clinicToday();
  if (manual && manual.length > 0) {
    const known = new Set(requested.map((line) => line.id));
    if (manual.some((allocation) => !known.has(allocation.prescriptionLineId))) throw new PharmacyDomainError("VALIDATION_ERROR", "Phân bổ lô có dòng toa không nằm trong số thuốc đang bán.");
    // Phân bổ thủ công thay FEFO nhưng vẫn chỉ trong lô hợp lệ (còn hạn, thuốc/vị trí hoạt động, đủ tồn) và tổng từng dòng phải khớp số lượng bán.
    const allocated = allocateManual(requested, candidates, manual.map((allocation) => ({ lineId: allocation.prescriptionLineId, stockId: allocation.stockId, quantityBase: allocation.quantity })), clinicDate);
    const mismatch = allocated.find((entry) => entry.quantityAllocatedBase > entry.quantityRequestedBase);
    if (mismatch) throw new PharmacyDomainError("VALIDATION_ERROR", `${mismatch.medicineName}: số lượng lấy từ các lô vượt số lượng bán.`);
    return { allocated, lineById };
  }
  return { allocated: allocateFefo(requested, candidates, clinicDate), lineById };
}

function toPreview(plan: Awaited<ReturnType<typeof planSale>>, quantities: Map<string, number>): SalePreview {
  const lines = plan.allocated.map((entry: FefoPreviewLine) => {
    const line = plan.lineById.get(entry.lineId)!;
    const quantity = quantities.get(entry.lineId) ?? entry.quantityRequestedBase;
    return {
      prescriptionLineId: entry.lineId, medicineName: line.medicine.name, unit: unitOf(line.medicine), quantity, unitPrice: line.unitPriceSnapshot, amount: quantity * line.unitPriceSnapshot, shortage: entry.shortageBase,
      availableCandidates: entry.availableCandidates,
      allocations: entry.allocations.map((a) => ({ stockId: a.stockId, lotId: a.lotId, lotNumber: a.lotNumber, expiryDate: a.expiryDate, locationId: a.locationId, locationCode: a.locationCode, quantityBase: a.quantityBase })),
    };
  });
  return { fullyAvailable: plan.allocated.every((entry: FefoPreviewLine) => entry.fullyAvailable), total: lines.reduce((sum, line) => sum + line.amount, 0), lines };
}

/** Hash nội dung bán: thứ tự dòng và phân bổ không quan trọng. */
function saleRequestHash(input: CreateSaleInput): string {
  const items = [...input.items].map((item) => `${item.prescriptionLineId}:${item.quantity}`).sort();
  const allocations = [...(input.allocations ?? [])].map((item) => `${item.prescriptionLineId}:${item.stockId}:${item.quantity}`).sort();
  return createHash("sha256").update(JSON.stringify({ visitId: input.visitId, paymentMethod: input.paymentMethod, items, allocations })).digest("hex");
}

export class PrismaPharmacyRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Phiếu khám đã hoàn thành còn thuốc chưa bán ở quầy dược (không gồm toa theo quy trình cũ). */
  async listPending(search: string): Promise<PendingVisit[]> {
    const term = search.trim();
    const prescriptions = await this.prisma.prescription.findMany({
      where: {
        billedWithVisit: false, visit: { status: "CONFIRMED", ...(term ? { OR: [{ visitCode: { contains: term, mode: "insensitive" } }, { patient: { fullName: { contains: term, mode: "insensitive" } } }, { patient: { patientCode: { contains: term, mode: "insensitive" } } }, { patient: { phoneRaw: { contains: term } } }] } : {}) },
        lines: { some: { externalPurchase: false } },
      },
      include: { visit: { include: { patient: true } }, lines: { include: { medicine: true } } },
      orderBy: { updatedAt: "desc" }, take: 200,
    });
    const sold = await soldByLine(this.prisma, prescriptions.flatMap((p) => p.lines.map((line) => line.id)));
    // Giờ hoàn thành thật = lần hoàn thành phiếu mới nhất (mỗi lần hoàn thành ghi một prescription_dispense_requests);
    // prescription.updatedAt đổi theo mọi lần sửa toa sau đó (vd cấp mã đơn quốc gia) nên không dùng để hiển thị/sắp xếp.
    const completions = await this.prisma.prescriptionDispenseRequest.groupBy({ by: ["visitId"], where: { visitId: { in: prescriptions.map((p) => p.visitId) } }, _max: { createdAt: true } });
    const completedAt = new Map(completions.map((row) => [row.visitId, row._max.createdAt]));
    const completedOf = (prescription: (typeof prescriptions)[number]) => (completedAt.get(prescription.visitId) ?? prescription.visit.updatedAt).toISOString();
    const pending = prescriptions.flatMap((prescription) => {
      const lines = toLines(prescription, sold);
      const open = lines.filter((line) => line.remaining > 0);
      if (open.length === 0) return [];
      return [{ visitId: prescription.visitId, visitCode: prescription.visit.visitCode, patientCode: prescription.visit.patient.patientCode, patientName: prescription.visit.patient.fullName, completedAt: completedOf(prescription), lineCount: lines.length, remainingLineCount: open.length, remainingAmount: open.reduce((sum, line) => sum + line.remaining * line.unitPrice, 0) }];
    });
    return pending.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }

  async getVisitDetail(visitId: string): Promise<VisitSaleDetail> {
    const prescription = await this.prisma.prescription.findUnique({ where: { visitId }, include: { visit: { include: { patient: true } }, lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: true } } } });
    if (!prescription) throw new PharmacyDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của phiếu khám.");
    const sold = await soldByLine(this.prisma, prescription.lines.map((line) => line.id));
    const sales = await this.prisma.pharmacySale.findMany({ where: { visitId }, orderBy: [{ soldAt: "desc" }, { id: "desc" }], include: { lines: true } });
    return {
      visitId, visitCode: prescription.visit.visitCode, visitStatus: prescription.visit.status, billedWithVisit: prescription.billedWithVisit,
      patient: { code: prescription.visit.patient.patientCode, name: prescription.visit.patient.fullName, phone: prescription.visit.patient.phoneRaw },
      lines: toLines(prescription, sold),
      sales: await this.toSaleViews(sales, { visitCode: prescription.visit.visitCode, patientName: prescription.visit.patient.fullName, patientCode: prescription.visit.patient.patientCode }, prescription),
    };
  }

  private async toSaleViews(sales: Array<Prisma.PharmacySaleGetPayload<{ include: { lines: true } }>>, who: { visitCode: string | null; patientName: string; patientCode: string }, prescription: PrescriptionForSale): Promise<SaleView[]> {
    const lineById = new Map(prescription.lines.map((line) => [line.id, line]));
    return sales.map((sale) => {
      const lines = sale.lines.map((line) => {
        const source = lineById.get(line.prescriptionLineId);
        return { medicineName: source?.medicine.name ?? "—", unit: source ? unitOf(source.medicine) : "Cái", quantity: line.quantity, unitPrice: line.unitPriceSnapshot, amount: line.quantity * line.unitPriceSnapshot, allocations: toAllocations(line.allocations) };
      });
      return { id: sale.id, saleCode: sale.saleCode, visitId: sale.visitId, visitCode: who.visitCode, patientName: who.patientName, patientCode: who.patientCode, soldAt: sale.soldAt.toISOString(), status: sale.status as "ACTIVE" | "VOID", paymentMethod: sale.paymentMethod, total: lines.reduce((sum, line) => sum + line.amount, 0), voidReason: sale.voidReason, lines };
    });
  }

  async preview(visitId: string, items: Array<{ prescriptionLineId: string; quantity: number }>, manual?: ManualAllocation[]): Promise<SalePreview> {
    return this.prisma.$transaction(async (transaction) => {
      const prescription = await transaction.prescription.findUnique({ where: { visitId }, include: { visit: { include: { patient: true } }, lines: { include: { medicine: true } } } });
      if (!prescription) throw new PharmacyDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của phiếu khám.");
      const plan = await planSale(transaction, prescription, items, manual);
      return toPreview(plan, new Map(items.map((item) => [item.prescriptionLineId, item.quantity])));
    });
  }

  /** Bán thuốc: xuất kho FEFO (ghi ledger) và ghi phiếu bán thuốc kèm thanh toán trong cùng một giao dịch Serializable. Thiếu tồn ở bất kỳ dòng nào thì không ghi gì. */
  async createSale(input: CreateSaleInput, actorId: string, idempotencyKey: string): Promise<SaleView> {
    const requestHash = saleRequestHash(input);
    // Xung đột tuần tự (hai quầy cùng bán một lô) hoặc trùng mã BT đầu ngày: chạy lại; an toàn vì kiểm tra idempotency nằm trong giao dịch.
    return withTransactionRetry(() => this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.pharmacySale.findUnique({ where: { idempotencyKey }, include: { lines: true } });
      if (existing) {
        if (existing.visitId !== input.visitId) throw new PharmacyDomainError("CONFLICT", "Khóa idempotency đã được dùng cho lượt khám khác.");
        if (existing.requestHash && existing.requestHash !== requestHash) throw new PharmacyDomainError("CONFLICT", "Yêu cầu bán thuốc này đã được ghi với nội dung khác. Tải lại phiếu để xem phiếu bán đã tạo.");
        return (await this.viewSale(transaction, existing.id));
      }
      // Khóa toa để hai phiếu bán không cùng "ăn" một số lượng còn lại.
      await transaction.$queryRaw(Prisma.sql`SELECT id FROM prescriptions WHERE visit_id = ${input.visitId}::uuid FOR UPDATE`);
      const prescription = await transaction.prescription.findUnique({ where: { visitId: input.visitId }, include: { visit: { include: { patient: true } }, lines: { include: { medicine: true } } } });
      if (!prescription) throw new PharmacyDomainError("NOT_FOUND", "Không tìm thấy toa thuốc của phiếu khám.");
      const plan = await planSale(transaction, prescription, input.items, input.allocations);
      const short = plan.allocated.filter((entry: FefoPreviewLine) => !entry.fullyAvailable);
      if (short.length > 0) throw new PharmacyDomainError("INSUFFICIENT_STOCK", `Không đủ tồn kho: ${short.map((entry: FefoPreviewLine) => `${entry.medicineName} thiếu ${entry.shortageBase}`).join("; ")}.`);

      const sequenceDate = clinicTodayDate();
      const sequenceNumber = await allocateDailySequence(transaction, "pharmacy_sale_sequences", sequenceDate);
      const saleCode = `BT${saleDateCode(sequenceDate)}-${String(sequenceNumber).padStart(3, "0")}`;
      const sale = await transaction.pharmacySale.create({ data: { saleCode, visitId: input.visitId, prescriptionId: prescription.id, paymentMethod: input.paymentMethod, soldBy: actorId, idempotencyKey, requestHash } });

      for (const entry of plan.allocated as FefoPreviewLine[]) {
        const line = plan.lineById.get(entry.lineId)!;
        const allocations: SaleAllocation[] = [];
        for (const [index, allocation] of entry.allocations.entries()) {
          const ledgerKey = createHash("sha256").update(`pharmacy-sale:${idempotencyKey}:${entry.lineId}:${index}`).digest("hex").slice(0, 100);
          const ledgerHash = createHash("sha256").update(`pharmacy-sale-line:${entry.lineId}:${allocation.stockId}:${allocation.quantityBase}`).digest("hex");
          await postLedgerEntryInTransaction(transaction, { type: "XUAT", locationId: allocation.locationId, medicineId: allocation.medicineId, lotId: allocation.lotId, qtyDelta: -allocation.quantityBase, idempotencyKey: ledgerKey, performedBy: actorId, reason: `Bán thuốc tại quầy dược ${saleCode}, lượt khám ${prescription.visit.visitCode ?? input.visitId}` }, ledgerHash);
          allocations.push({ lotId: allocation.lotId, lotNumber: allocation.lotNumber, expiryDate: allocation.expiryDate, locationId: allocation.locationId, locationCode: allocation.locationCode, quantityBase: allocation.quantityBase });
        }
        await transaction.pharmacySaleLine.create({ data: { saleId: sale.id, prescriptionLineId: entry.lineId, medicineId: line.medicineId, quantity: entry.quantityRequestedBase, unitPriceSnapshot: line.unitPriceSnapshot, allocations: allocations as unknown as Prisma.InputJsonValue } });
      }
      const total = (plan.allocated as FefoPreviewLine[]).reduce((sum, entry) => sum + entry.quantityRequestedBase * plan.lineById.get(entry.lineId)!.unitPriceSnapshot, 0);
      await enqueuePatientAppChange(transaction, prescription.visit.patientId, "SALE", sale.id);
      await transaction.auditEvent.create({ data: { actorId, action: "PHARMACY_SALE_CREATED", objectType: "PharmacySale", objectId: sale.id, metadata: { saleCode, visitId: input.visitId, lineCount: input.items.length, total, paymentMethod: input.paymentMethod } } });
      return this.viewSale(transaction, sale.id);
    }, TX));
  }

  /** Hủy phiếu bán thuốc: hoàn kho bằng bút toán NHAP mới đúng lô/vị trí đã xuất (không sửa/xóa bút toán cũ), đánh dấu VOID. Hoàn tiền do dược sĩ làm ngoài hệ thống, lý do được lưu. */
  async voidSale(saleId: string, reason: string, actorId: string): Promise<SaleView> {
    return withTransactionRetry(() => this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw(Prisma.sql`SELECT id FROM pharmacy_sales WHERE id = ${saleId}::uuid FOR UPDATE`);
      const sale = await transaction.pharmacySale.findUnique({ where: { id: saleId }, include: { lines: true } });
      if (!sale) throw new PharmacyDomainError("NOT_FOUND", "Không tìm thấy phiếu bán thuốc.");
      if (sale.status === "VOID") throw new PharmacyDomainError("CONFLICT", "Phiếu bán thuốc này đã được hủy trước đó.");
      for (const line of sale.lines) {
        for (const [index, allocation] of toAllocations(line.allocations).entries()) {
          if (!(allocation.quantityBase > 0)) continue;
          // Cố ý KHÔNG chặn theo vị trí/thuốc đã ngừng dùng: hoàn kho một giao dịch cũ không nên bị chặn bởi trạng thái hiện tại.
          await transaction.$executeRaw(Prisma.sql`
            INSERT INTO "stock_by_location" ("id", "location_id", "medicine_id", "lot_id", "qty_on_hand", "updated_at")
            VALUES (gen_random_uuid(), ${allocation.locationId}::uuid, ${line.medicineId}::uuid, ${allocation.lotId}::uuid, 0, CURRENT_TIMESTAMP)
            ON CONFLICT ("location_id", "medicine_id", "lot_id") DO NOTHING
          `);
          await transaction.$executeRaw(Prisma.sql`
            UPDATE "stock_by_location" SET "qty_on_hand" = "qty_on_hand" + ${allocation.quantityBase}, "updated_at" = CURRENT_TIMESTAMP
            WHERE "location_id" = ${allocation.locationId}::uuid AND "medicine_id" = ${line.medicineId}::uuid AND "lot_id" = ${allocation.lotId}::uuid
          `);
          const key = createHash("sha256").update(`pharmacy-void:${sale.id}:${line.id}:${index}`).digest("hex").slice(0, 100);
          const hash = createHash("sha256").update(`pharmacy-void-line:${sale.id}:${line.id}:${allocation.locationId}:${allocation.lotId}:${allocation.quantityBase}`).digest("hex");
          await transaction.inventoryLedger.create({ data: { type: "NHAP", locationId: allocation.locationId, medicineId: line.medicineId, lotId: allocation.lotId, qtyDelta: allocation.quantityBase, idempotencyKey: key, requestHash: hash, performedBy: actorId, reason: `Hoàn kho do hủy phiếu bán thuốc ${sale.saleCode}: ${reason}`.slice(0, 2000) } });
        }
      }
      await transaction.pharmacySale.update({ where: { id: sale.id }, data: { status: "VOID", voidedAt: new Date(), voidedBy: actorId, voidReason: reason } });
      const saleVisit = await transaction.visit.findUnique({ where: { id: sale.visitId }, select: { patientId: true } });
      if (saleVisit) await enqueuePatientAppChange(transaction, saleVisit.patientId, "SALE", sale.id);
      await transaction.auditEvent.create({ data: { actorId, action: "PHARMACY_SALE_VOIDED", objectType: "PharmacySale", objectId: sale.id, metadata: { saleCode: sale.saleCode, visitId: sale.visitId, reasonLength: reason.length } } });
      return this.viewSale(transaction, sale.id);
    }, TX));
  }

  private async viewSale(client: Prisma.TransactionClient | PrismaClient, saleId: string): Promise<SaleView> {
    const sale = await client.pharmacySale.findUniqueOrThrow({ where: { id: saleId }, include: { lines: true } });
    const prescription = await client.prescription.findUniqueOrThrow({ where: { id: sale.prescriptionId }, include: { visit: { include: { patient: true } }, lines: { include: { medicine: true } } } });
    return (await this.toSaleViews([sale], { visitCode: prescription.visit.visitCode, patientName: prescription.visit.patient.fullName, patientCode: prescription.visit.patient.patientCode }, prescription))[0];
  }

  /** Lịch sử bán thuốc, mới nhất trước; lọc theo ngày bán và từ khóa (mã phiếu, mã khám, tên hoặc mã bệnh nhân). */
  async listSales(filter: { search: string; date: string | null }): Promise<SaleView[]> {
    const term = filter.search.trim();
    const sales = await this.prisma.pharmacySale.findMany({
      where: {
        ...(filter.date ? (() => { const day = clinicDayRange(filter.date); return { soldAt: { gte: day.start, lt: day.end } }; })() : {}),
        ...(term ? { OR: [{ saleCode: { contains: term, mode: "insensitive" } }, { prescription: { visit: { visitCode: { contains: term, mode: "insensitive" } } } }, { prescription: { visit: { patient: { fullName: { contains: term, mode: "insensitive" } } } } }, { prescription: { visit: { patient: { patientCode: { contains: term, mode: "insensitive" } } } } }] } : {}),
      },
      // Một truy vấn kèm toa và bệnh nhân (trước đây mỗi phiếu hai truy vấn: khoảng 200 truy vấn cho 100 phiếu).
      orderBy: [{ soldAt: "desc" }, { id: "desc" }], take: 100,
      include: { lines: true, prescription: { include: { visit: { include: { patient: true } }, lines: { include: { medicine: true } } } } },
    });
    const views: SaleView[] = [];
    for (const { prescription, ...sale } of sales) {
      views.push(...(await this.toSaleViews([sale], { visitCode: prescription.visit.visitCode, patientName: prescription.visit.patient.fullName, patientCode: prescription.visit.patient.patientCode }, prescription)));
    }
    return views;
  }
}

