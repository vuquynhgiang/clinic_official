import { createHash } from "node:crypto";
import type { PrismaClient, PatientGender as PrismaPatientGender, PrescriptionStatus as PrismaPrescriptionStatus, VisitStatus as PrismaVisitStatus } from "@/generated/prisma/client";
import type { VisitRepository, VisitListResult, VisitPatient, VisitRecord } from "../application/visit-service";
import { legacyVisitRequestHash, VisitDomainError, type VisitFilter, type VisitInput, type VisitUpdateInput } from "../domain/visit-command";
import { isPrismaErrorCode } from "@/server/shared/domain-error";
import { allocateDocumentCode } from "@/server/shared/document-code-sequence";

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
  prescription: { id: string; status: PrismaPrescriptionStatus; totalAmount: number } | null;
  patient: { id: string; patientCode: string; fullName: string; gender: PrismaPatientGender; phoneRaw: string | null; birthDate: Date | null };
};

function toRecord(visit: VisitWithRelations): VisitRecord {
  if (!visit.prescription) throw new VisitDomainError("CONFLICT", "Lượt khám chưa có toa thuốc nháp.");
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
    totalAmount: visit.serviceFee + visit.prescription.totalAmount,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return isPrismaErrorCode(error, "P2002");
}

function legacyRequestHash(input: VisitInput, visitDate: string) {
  return createHash("sha256").update(legacyVisitRequestHash(input, visitDate)).digest("hex");
}

const includeRelations = {
  patient: { select: { id: true, patientCode: true, fullName: true, gender: true, phoneRaw: true, birthDate: true } },
  prescription: { select: { id: true, status: true, totalAmount: true } },
} as const;

export class PrismaVisitRepository implements VisitRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: VisitFilter): Promise<VisitListResult> {
    const search = filter.search.trim();
    const where = {
      ...(filter.patientId ? { patientId: filter.patientId } : {}),
      ...(search ? { OR: [
        { visitCode: { contains: search, mode: "insensitive" as const } },
        { patient: { patientCode: { contains: search, mode: "insensitive" as const } } },
        { patient: { fullName: { contains: search, mode: "insensitive" as const } } },
        { patient: { phoneRaw: { contains: search, mode: "insensitive" as const } } },
      ] } : {}),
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
      const current = await transaction.visit.findUnique({ where: { id }, select: { status: true } });
      if (!current) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
      if (current.status !== "DRAFT") throw new VisitDomainError("CONFLICT", "Chỉ lượt khám nháp mới được chỉnh sửa.");
      const clinicalData = Object.fromEntries(Object.entries({
        reasonForVisit: input.reasonForVisit,
        symptoms: input.symptoms,
        examFindings: input.examFindings,
        diagnosis: input.diagnosis,
        conclusion: input.conclusion,
        recommendation: input.recommendation,
        serviceFee: input.serviceFee,
        revisitDate: input.revisitDate === undefined ? undefined : input.revisitDate === null ? null : new Date(`${input.revisitDate}T00:00:00.000Z`),
      }).filter(([, value]) => value !== undefined));
      const updateResult = await transaction.visit.updateMany({ where: { id, status: "DRAFT" }, data: { patientId: input.patientId, visitDate: new Date(`${input.visitDate}T00:00:00.000Z`), ...clinicalData } });
      if (updateResult.count !== 1) throw new VisitDomainError("CONFLICT", "Lượt khám không còn ở trạng thái nháp để chỉnh sửa.");
      const visit = await transaction.visit.findUnique({ where: { id }, include: includeRelations });
      if (!visit) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
      await transaction.auditEvent.create({ data: { actorId, action: "VISIT_UPDATED", objectType: "Visit", objectId: visit.id, metadata: { visitId: visit.id, status: visit.status, fields: ["patientId", "visitDate", ...Object.keys(clinicalData)] } } });
      return toRecord(visit as VisitWithRelations);
    });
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
      const visitCode = await allocateDocumentCode(transaction, "VISIT", visitDateUtc);
      const visit = await transaction.visit.create({ data: { visitCode, patientId: input.patientId, visitDate: visitDateUtc, createdBy: actorId, reasonForVisit: input.reasonForVisit, symptoms: input.symptoms, examFindings: input.examFindings, diagnosis: input.diagnosis, conclusion: input.conclusion, recommendation: input.recommendation, serviceFee: input.serviceFee, revisitDate: input.revisitDate ? new Date(`${input.revisitDate}T00:00:00.000Z`) : null, prescription: { create: { status: "DRAFT", totalAmount: 0 } } }, include: includeRelations });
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
