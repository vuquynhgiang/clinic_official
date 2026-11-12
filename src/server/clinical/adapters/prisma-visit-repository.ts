import { billedPrescriptionAmount, visitAmountDue } from "@/shared/visit-amount";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, PatientGender as PrismaPatientGender, PrescriptionStatus as PrismaPrescriptionStatus, VisitStatus as PrismaVisitStatus } from "@/generated/prisma/client";
import { normalizeBodySites } from "@/shared/body-regions";
import type { BodySiteHistoryItem, VisitRepository, VisitListResult, VisitPatient, VisitRecord } from "../application/visit-service";
import { legacyVisitRequestHash, VisitDomainError, type VisitFilter, type VisitInput, type VisitUpdateInput } from "../domain/visit-command";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";
import { clinicTodayDate } from "@/shared/clinic-date";

const genderFromPrisma: Record<PrismaPatientGender, VisitPatient["gender"]> = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác", UNKNOWN: "Chưa xác định" };
const statusFromPrisma: Record<PrismaVisitStatus, VisitRecord["status"]> = { DRAFT: "DRAFT", CONFIRMED: "CONFIRMED", CANCELLED: "CANCELLED" };
const prescriptionStatusFromPrisma: Record<PrismaPrescriptionStatus, VisitRecord["prescription"]["status"]> = { DRAFT: "DRAFT", PENDING_DISPENSE: "PENDING_DISPENSE", CONFIRMED: "CONFIRMED", CANCELLED: "CANCELLED" };

type VisitWithRelations = {
  id: string;
  visitCode: string | null;
  patientId: string;
  visitDate: Date;
  status: PrismaVisitStatus;
  reasonForVisit: string;
  symptoms: string;
  examFindings: string;
  diagnosis: string;
  conclusion: string;
  recommendation: string;
  serviceFee: number;
  revisitDate: Date | null;
  weightKg: number | null;
  treatmentForm: string | null;
  diagnoses: { icdCode: string; icdName: string; conclusion: string }[];
  bodySites: { regionCode: string; side: "LEFT" | "RIGHT" | "NONE" }[];
  cancelReason: string | null;
  cancelledAt: Date | null;
  reopenReason: string | null;
  reopenedAt: Date | null;
  prescription: { id: string; status: PrismaPrescriptionStatus; totalAmount: number; billedWithVisit: boolean } | null;
  paraclinicalOrders: { price: number; status: "ORDERED" | "IN_PROGRESS" | "RESULTED" | "CANCELLED" }[];
  patient: { id: string; patientCode: string; fullName: string; gender: PrismaPatientGender; phoneRaw: string | null; birthDate: Date | null };
};

function toRecord(visit: VisitWithRelations): VisitRecord {
  if (!visit.prescription) throw new VisitDomainError("CONFLICT", "Lượt khám chưa có toa thuốc nháp.");
  const paraclinicalAmount = visit.paraclinicalOrders.reduce((total, order) => total + order.price, 0);
  return {
    id: visit.id,
    visitCode: visit.visitCode,
    patientId: visit.patientId,
    visitDate: visit.visitDate,
    status: statusFromPrisma[visit.status],
    patient: { ...visit.patient, gender: genderFromPrisma[visit.patient.gender] },
    prescription: { ...visit.prescription, status: prescriptionStatusFromPrisma[visit.prescription.status] },
    reasonForVisit: visit.reasonForVisit,
    symptoms: visit.symptoms,
    examFindings: visit.examFindings,
    diagnosis: visit.diagnosis,
    conclusion: visit.conclusion,
    recommendation: visit.recommendation,
    serviceFee: visit.serviceFee,
    revisitDate: visit.revisitDate,
    weightKg: visit.weightKg,
    treatmentForm: visit.treatmentForm,
    diagnoses: visit.diagnoses.map((item) => ({ icdCode: item.icdCode, icdName: item.icdName, conclusion: item.conclusion })),
    bodySites: normalizeBodySites(visit.bodySites),
    cancelReason: visit.cancelReason,
    cancelledAt: visit.cancelledAt,
    reopenReason: visit.reopenReason,
    reopenedAt: visit.reopenedAt,
    paraclinicalAmount,
    paraclinicalOpenOrders: visit.paraclinicalOrders.filter((order) => order.status === "ORDERED" || order.status === "IN_PROGRESS").length,
    paraclinicalResultedOrders: visit.paraclinicalOrders.filter((order) => order.status === "RESULTED").length,
    totalAmount: visitAmountDue({ serviceFee: visit.serviceFee, prescriptionAmount: billedPrescriptionAmount(visit.prescription), paraclinicalAmount }),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return isPrismaErrorCode(error, "P2002");
}

function legacyRequestHash(input: VisitInput, visitDate: string) {
  return createHash("sha256").update(legacyVisitRequestHash(input, visitDate)).digest("hex");
}

/** Hình thức điều trị phải có trong danh mục và đang bật (giữ nguyên mã cũ của chính phiếu dù sau đó bị tắt). */
async function assertTreatmentForm(transaction: Prisma.TransactionClient, code: string | null | undefined, current: string | null): Promise<void> {
  if (!code || code === current) return;
  const form = await transaction.treatmentForm.findUnique({ where: { code }, select: { active: true } });
  if (!form) throw new VisitDomainError("VALIDATION_ERROR", "Hình thức điều trị không có trong danh mục.");
  if (!form.active) throw new VisitDomainError("VALIDATION_ERROR", "Hình thức điều trị này chưa được bật cho phòng khám.");
}

const includeRelations = {
  patient: { select: { id: true, patientCode: true, fullName: true, gender: true, phoneRaw: true, birthDate: true } },
  prescription: { select: { id: true, status: true, totalAmount: true, billedWithVisit: true } },
  bodySites: { select: { regionCode: true, side: true } },
  diagnoses: { select: { icdCode: true, icdName: true, conclusion: true }, orderBy: { position: "asc" as const } },
  // Chỉ định chưa hủy: khoản thứ ba của tiền phải thu (visitAmountDue).
  paraclinicalOrders: { where: { status: { not: "CANCELLED" as const } }, select: { price: true, status: true } },
} as const;

/** Khoảng ngày khám (00:00 UTC của cột @db.Date) của bộ lọc, tính theo ngày hôm nay giờ phòng khám: từ N-1 ngày trước đến hết hôm nay (không gồm phiếu ngày tương lai). */
function periodRange(period: "today" | "7d" | "30d"): { gte: Date; lte: Date } {
  const end = clinicTodayDate();
  const start = clinicTodayDate();
  start.setUTCDate(start.getUTCDate() - (period === "today" ? 0 : period === "7d" ? 6 : 29));
  return { gte: start, lte: end };
}

export class PrismaVisitRepository implements VisitRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: VisitFilter): Promise<VisitListResult> {
    const search = filter.search.trim();
    const where: Prisma.VisitWhereInput = {
      ...(filter.patientId ? { patientId: filter.patientId } : {}),
      ...(search ? { OR: [
        { visitCode: { contains: search, mode: "insensitive" as const } },
        { patient: { patientCode: { contains: search, mode: "insensitive" as const } } },
        { patient: { fullName: { contains: search, mode: "insensitive" as const } } },
        { patient: { phoneRaw: { contains: search, mode: "insensitive" as const } } },
      ] } : {}),
      // "Có hẹn tái khám" bỏ phiếu đã hủy (không còn là lịch tái khám hợp lệ, khớp danh sách nhắc tái khám); kết hợp với lọc trạng thái theo VÀ.
      AND: [
        ...(filter.status.length > 0 ? [{ status: { in: filter.status } }] : []),
        ...(filter.revisit === "has" ? [{ revisitDate: { not: null }, status: { not: "CANCELLED" as const } }] : []),
      ],
      ...(filter.period ? { visitDate: periodRange(filter.period) } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.visit.findMany({ where, include: includeRelations, orderBy: [{ visitDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.visit.count({ where }),
    ]);
    return { items: items.map((item) => toRecord(item as VisitWithRelations)), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
  }

  async findById(id: string) {
    const visit = await this.prisma.visit.findUnique({ where: { id }, include: includeRelations });
    return visit ? toRecord(visit as VisitWithRelations) : null;
  }

  async findCreateRequest(idempotencyKey: string) {
    const request = await this.prisma.visitCreateRequest.findUnique({ where: { idempotencyKey }, include: { visit: { include: includeRelations } } });
    return request ? { requestHash: request.requestHash, visit: toRecord(request.visit as VisitWithRelations) } : null;
  }

  async update(id: string, input: VisitUpdateInput, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({ where: { id: input.patientId, active: true } });
      if (!patient) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân đang hoạt động.");
      const current = await transaction.visit.findUnique({ where: { id }, select: { status: true, treatmentForm: true } });
      if (!current) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
      if (current.status !== "DRAFT") throw new VisitDomainError("CONFLICT", "Chỉ lượt khám nháp mới được chỉnh sửa.");
      await assertTreatmentForm(transaction, input.treatmentForm, current.treatmentForm);
      const clinicalData = Object.fromEntries(Object.entries({
        reasonForVisit: input.reasonForVisit,
        symptoms: input.symptoms,
        examFindings: input.examFindings,
        diagnosis: input.diagnosis,
        conclusion: input.conclusion,
        recommendation: input.recommendation,
        serviceFee: input.serviceFee,
        weightKg: input.weightKg,
        treatmentForm: input.treatmentForm,
        revisitDate: input.revisitDate === undefined ? undefined : input.revisitDate === null ? null : new Date(`${input.revisitDate}T00:00:00.000Z`),
      }).filter(([, value]) => value !== undefined));
      const updateResult = await transaction.visit.updateMany({ where: { id, status: "DRAFT" }, data: { patientId: input.patientId, visitDate: new Date(`${input.visitDate}T00:00:00.000Z`), ...clinicalData } });
      if (updateResult.count !== 1) throw new VisitDomainError("CONFLICT", "Lượt khám không còn ở trạng thái nháp để chỉnh sửa.");
      // Thay toàn bộ vị trí cơ thể trong cùng transaction với phần còn lại của lượt khám.
      if (input.bodySites !== undefined) {
        await transaction.visitBodySite.deleteMany({ where: { visitId: id } });
        if (input.bodySites.length > 0) await transaction.visitBodySite.createMany({ data: input.bodySites.map((site) => ({ visitId: id, regionCode: site.regionCode, side: site.side })) });
      }
      // Chẩn đoán ICD-10 cũng thay toàn bộ; thiếu key thì giữ nguyên.
      if (input.diagnoses !== undefined) {
        await transaction.visitDiagnosis.deleteMany({ where: { visitId: id } });
        if (input.diagnoses.length > 0) await transaction.visitDiagnosis.createMany({ data: input.diagnoses.map((item, position) => ({ visitId: id, position, icdCode: item.icdCode, icdName: item.icdName, conclusion: item.conclusion })) });
      }
      const visit = await transaction.visit.findUnique({ where: { id }, include: includeRelations });
      if (!visit) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
      const changedFields = [...Object.keys(clinicalData), ...(input.bodySites !== undefined ? ["bodySites"] : []), ...(input.diagnoses !== undefined ? ["diagnoses"] : [])];
      await transaction.auditEvent.create({ data: { actorId, action: "VISIT_UPDATED", objectType: "Visit", objectId: visit.id, metadata: { visitId: visit.id, status: visit.status, fields: ["patientId", "visitDate", ...changedFields] } } });
      return toRecord(visit as VisitWithRelations);
    });
  }

  async bodySiteHistory(patientId: string, options?: { excludeVisitId?: string }): Promise<BodySiteHistoryItem[] | null> {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { id: true } });
    if (!patient) return null;
    const rows = await this.prisma.visitBodySite.findMany({
      // Chỉ phiếu đã hoàn thành (CONFIRMED) mới là hồ sơ chính thức; nháp và đã hủy không tính vào lịch sử.
      where: { visit: { patientId, status: "CONFIRMED", ...(options?.excludeVisitId ? { id: { not: options.excludeVisitId } } : {}) } },
      select: { regionCode: true, side: true, visit: { select: { id: true, visitCode: true, visitDate: true, status: true, diagnosis: true } } },
    });
    const groups = new Map<string, BodySiteHistoryItem>();
    for (const row of rows) {
      const key = `${row.regionCode}:${row.side}`;
      const visit = { visitId: row.visit.id, visitCode: row.visit.visitCode, visitDate: row.visit.visitDate, status: statusFromPrisma[row.visit.status], diagnosis: row.visit.diagnosis };
      const group = groups.get(key) ?? { regionCode: row.regionCode, side: row.side, count: 0, lastVisitDate: visit.visitDate, visits: [] };
      group.visits.push(visit);
      group.count += 1;
      if (visit.visitDate > group.lastVisitDate) group.lastVisitDate = visit.visitDate;
      groups.set(key, group);
    }
    const items = [...groups.values()].map((group) => ({ ...group, visits: group.visits.sort((a, b) => b.visitDate.getTime() - a.visitDate.getTime()) }));
    const order = normalizeBodySites(items).map((site) => `${site.regionCode}:${site.side}`);
    return items.sort((a, b) => order.indexOf(`${a.regionCode}:${a.side}`) - order.indexOf(`${b.regionCode}:${b.side}`));
  }

  async create(input: VisitInput, visitDate: string, actorId: string, idempotencyKey: string, requestHash: string) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
      const patient = await transaction.patient.findFirst({ where: { id: input.patientId, active: true } });
      if (!patient) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân đang hoạt động.");
      const existing = await transaction.visitCreateRequest.findUnique({ where: { idempotencyKey }, include: { visit: { include: includeRelations } } });
      if (existing) {
        if (existing.requestHash !== requestHash && existing.requestHash !== legacyRequestHash(input, visitDate)) throw new VisitDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
        return toRecord(existing.visit as VisitWithRelations);
      }
      const visitDateUtc = new Date(`${visitDate}T00:00:00.000Z`);
      await assertTreatmentForm(transaction, input.treatmentForm, null);
      const visitCode = await allocateDocumentCode(transaction, "VISIT", visitDateUtc);
      const visit = await transaction.visit.create({ data: { visitCode, patientId: input.patientId, visitDate: visitDateUtc, createdBy: actorId, reasonForVisit: input.reasonForVisit, symptoms: input.symptoms, examFindings: input.examFindings, diagnosis: input.diagnosis, conclusion: input.conclusion, recommendation: input.recommendation, serviceFee: input.serviceFee, weightKg: input.weightKg ?? null, treatmentForm: input.treatmentForm ?? null, revisitDate: input.revisitDate ? new Date(`${input.revisitDate}T00:00:00.000Z`) : null, prescription: { create: { status: "DRAFT", totalAmount: 0 } }, bodySites: { create: input.bodySites.map((site) => ({ regionCode: site.regionCode, side: site.side })) }, diagnoses: { create: input.diagnoses.map((item, position) => ({ position, icdCode: item.icdCode, icdName: item.icdName, conclusion: item.conclusion })) } }, include: includeRelations });
      await transaction.visitCreateRequest.create({ data: { idempotencyKey, requestHash, visitId: visit.id } });
      await transaction.auditEvent.create({ data: { actorId, action: "VISIT_CREATED", objectType: "Visit", objectId: visit.id, metadata: { visitId: visit.id, prescriptionId: visit.prescription?.id, status: "DRAFT" } } });
      return toRecord(visit as VisitWithRelations);
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const existing = await this.findCreateRequest(idempotencyKey);
      if (!existing) throw error;
      if (existing.requestHash !== requestHash && existing.requestHash !== legacyRequestHash(input, visitDate)) throw new VisitDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
      return existing.visit;
    }
  }
}
