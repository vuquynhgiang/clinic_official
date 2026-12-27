import type { Prisma, PrismaClient, PatientGender as PrismaPatientGender } from "@/generated/prisma/client";
import { allocateDailySequence } from "@/server/shared/upsert";
import type { PatientRepository, PatientListResult, PatientRecord, PatientDuplicateCandidate } from "../application/patient-service";
import { PatientDomainError, type PatientFilter, type PatientInput, type PatientStatusInput } from "../domain/patient-command";
import { normalizePhone } from "../domain/patient-command";
import { clinicDayRange, clinicToday, clinicTodayDate } from "@/shared/clinic-date";
import { isPrismaErrorCode } from "@/server/shared/domain-error";

const genderToPrisma = { Nam: "MALE", Nữ: "FEMALE", Khác: "OTHER", "Chưa xác định": "UNKNOWN" } as const;
const genderFromPrisma: Record<PrismaPatientGender, PatientRecord["gender"]> = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác", UNKNOWN: "Chưa xác định" };

function toRecord(patient: { id: string; patientCode: string; fullName: string; gender: PrismaPatientGender; birthDate: Date | null; birthYear: number | null; phoneRaw: string | null; address: string | null; provinceId: string | null; wardId: string | null; province?: { id: string; code: string; name: string } | null; ward?: { id: string; code: string; name: string } | null; notes: string | null; nationalId: string | null; healthId: string | null; insuranceNumber: string | null; guardianName: string | null; guardianPhone: string | null; guardianAddress: string | null; active: boolean; inactiveReason?: string | null; inactivatedAt?: Date | null; createdAt: Date; updatedAt: Date }): PatientRecord {
  return { ...patient, inactiveReason: patient.inactiveReason ?? null, inactivatedAt: patient.inactivatedAt ?? null, province: patient.province ?? null, ward: patient.ward ?? null, gender: genderFromPrisma[patient.gender] };
}
function toCandidate(patient: Parameters<typeof toRecord>[0]): PatientDuplicateCandidate {
  const record = toRecord(patient);
  return { id: record.id, patientCode: record.patientCode, fullName: record.fullName, gender: record.gender, birthDate: record.birthDate, birthYear: record.birthYear, phoneRaw: record.phoneRaw };
}
function toData(input: PatientInput) { return { fullName: input.fullName, gender: genderToPrisma[input.gender], birthDate: input.birthDate ?? null, birthYear: input.birthYear ?? null, phoneRaw: input.phoneRaw ?? null, phoneNormalized: normalizePhone(input.phoneRaw), address: input.address ?? null, provinceId: input.provinceId ?? null, wardId: input.wardId ?? null, notes: input.notes ?? null,
    // Trường đơn thuốc quốc gia: không gửi (undefined) thì giữ nguyên, gửi null là xóa.
    ...(input.nationalId !== undefined ? { nationalId: input.nationalId } : {}), ...(input.healthId !== undefined ? { healthId: input.healthId } : {}), ...(input.insuranceNumber !== undefined ? { insuranceNumber: input.insuranceNumber } : {}),
    ...(input.guardianName !== undefined ? { guardianName: input.guardianName } : {}), ...(input.guardianPhone !== undefined ? { guardianPhone: input.guardianPhone } : {}), ...(input.guardianAddress !== undefined ? { guardianAddress: input.guardianAddress } : {}),
  }; }
function dateCode(date: Date) { return `${String(date.getUTCFullYear()).slice(-2)}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`; }
function clinicSequenceDate(now = new Date()) {
  return clinicTodayDate(now);
}
function phoneSearchVariants(value: string) {
  const compact = value.trim().replace(/[\s().-]/g, "");
  const variants = new Set([compact]);
  if (compact.startsWith("+84")) variants.add(`0${compact.slice(3)}`).add(`84${compact.slice(3)}`);
  else if (compact.startsWith("84")) variants.add(`0${compact.slice(2)}`).add(`+84${compact.slice(2)}`);
  else if (compact.startsWith("0")) variants.add(`84${compact.slice(1)}`).add(`+84${compact.slice(1)}`);
  return [...variants].filter(Boolean);
}

export class PrismaPatientRepository implements PatientRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: PatientFilter): Promise<PatientListResult> {
    const search = filter.search.trim();
    const phoneVariants = search ? phoneSearchVariants(search) : [];
    const state = new Set(filter.state.length > 0 ? filter.state : ["active"]);
    const conditions: Prisma.PatientWhereInput[] = state.size === 2 ? [] : [{ active: state.has("active") }];
    if (search) conditions.push({ OR: [{ patientCode: { contains: search, mode: "insensitive" } }, { fullName: { contains: search, mode: "insensitive" } }, { phoneRaw: { contains: search, mode: "insensitive" } }, ...phoneVariants.map((variant) => ({ phoneNormalized: { contains: variant } }))] });
    if (filter.gender.length > 0) conditions.push({ gender: { in: filter.gender.map((gender) => genderToPrisma[gender]) } });
    const phone = new Set(filter.phone);
    if (phone.size === 1) conditions.push(phone.has("has") ? { phoneNormalized: { not: null } } : { phoneNormalized: null });
    const where: Prisma.PatientWhereInput = { AND: conditions };
    const dir = filter.dir;
    const sortOrder: Prisma.PatientOrderByWithRelationInput[] = filter.sort === "birth"
      ? [{ birthDate: { sort: dir, nulls: "last" } }, { birthYear: { sort: dir, nulls: "last" } }]
      : filter.sort === "phoneRaw" ? [{ phoneRaw: { sort: dir, nulls: "last" } }]
      : filter.sort ? [{ [filter.sort]: dir }] : [];
    const [items, total] = await Promise.all([
      this.prisma.patient.findMany({ where, include: { province: true, ward: true }, orderBy: [...sortOrder, { createdAt: "desc" }, { patientCode: "desc" }], skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      this.prisma.patient.count({ where }),
    ]);
    return { items: items.map(toRecord), page: filter.page, pageSize: filter.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filter.pageSize)) };
  }

  async findById(id: string) { const patient = await this.prisma.patient.findUnique({ where: { id }, include: { province: true, ward: true } }); return patient ? toRecord(patient) : null; }

  async findCreateRequest(idempotencyKey: string) {
    const request = await this.prisma.patientCreateRequest.findUnique({ where: { idempotencyKey }, include: { patient: true } });
    return request ? { requestHash: request.requestHash, patient: toRecord(request.patient) } : null;
  }

  async findDuplicateCandidates(input: PatientInput, excludeId?: string) {
    const phoneNormalized = normalizePhone(input.phoneRaw);
    // Trùng theo giấy tờ định danh (gần như duy nhất), theo số điện thoại + họ tên, hoặc theo ngày sinh + họ tên (kể cả khi chưa có số điện thoại).
    const conditions: Prisma.PatientWhereInput[] = [];
    if (phoneNormalized) conditions.push({ phoneNormalized });
    if (input.nationalId) conditions.push({ nationalId: input.nationalId });
    if (input.healthId) conditions.push({ healthId: input.healthId });
    if (input.insuranceNumber) conditions.push({ insuranceNumber: input.insuranceNumber });
    if (input.birthDate) conditions.push({ birthDate: input.birthDate });
    if (conditions.length === 0) return [];
    const candidates = await this.prisma.patient.findMany({ where: { active: true, OR: conditions, ...(excludeId ? { id: { not: excludeId } } : {}) }, orderBy: { createdAt: "desc" } });
    const normalizedName = input.fullName.trim().toLocaleLowerCase("vi-VN");
    const sameName = (candidateName: string) => {
      const name = candidateName.trim().toLocaleLowerCase("vi-VN");
      return name === normalizedName || name.includes(normalizedName) || normalizedName.includes(name);
    };
    return candidates.filter((candidate) => {
      const idMatch = Boolean((input.nationalId && candidate.nationalId === input.nationalId) || (input.healthId && candidate.healthId === input.healthId) || (input.insuranceNumber && candidate.insuranceNumber === input.insuranceNumber));
      if (idMatch) return true;
      const phoneMatch = Boolean(phoneNormalized && candidate.phoneNormalized === phoneNormalized);
      const birthMatch = Boolean(input.birthDate && candidate.birthDate && candidate.birthDate.getTime() === input.birthDate.getTime());
      return (phoneMatch || birthMatch) && sameName(candidate.fullName);
    }).map(toCandidate).slice(0, 10);
  }

  async create(input: PatientInput, actorId: string, idempotencyKey: string, requestHash: string) {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.patientCreateRequest.findUnique({ where: { idempotencyKey }, include: { patient: true } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw new PatientDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
        return toRecord(existing.patient);
      }
      const sequenceDate = clinicSequenceDate();
      const sequenceNumber = await allocateDailySequence(transaction, "patient_code_sequences", sequenceDate);
      const patientCode = `BN${dateCode(sequenceDate)}-${String(sequenceNumber).padStart(3, "0")}`;
      const patient = await transaction.patient.create({ data: { patientCode, ...toData(input) }, include: { province: true, ward: true } });
      await transaction.patientCreateRequest.create({ data: { idempotencyKey, requestHash, patientId: patient.id } });
      await transaction.auditEvent.create({ data: { actorId, action: "PATIENT_CREATED", objectType: "Patient", objectId: patient.id, metadata: { patientCode } } });
      return toRecord(patient);
    });
  }

  async setStatus(id: string, status: PatientStatusInput, actorId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.patient.findUnique({ where: { id }, select: { id: true, patientCode: true, active: true } });
      if (!current) throw new PatientDomainError("NOT_FOUND", "Không tìm thấy hồ sơ bệnh nhân.");
      if (current.active === status.active) return toRecord(await transaction.patient.findUniqueOrThrow({ where: { id }, include: { province: true, ward: true } }));
      if (!status.active) {
        // Không để việc dở dang trỏ vào hồ sơ đã ngừng: phiếu khám nháp hoặc lịch hẹn Đã đặt từ hôm nay phải xử lý trước.
        const [drafts, booked] = await Promise.all([
          transaction.visit.count({ where: { patientId: id, status: "DRAFT" } }),
          transaction.appointment.count({ where: { patientId: id, status: "BOOKED", scheduledAt: { gte: clinicDayRange(clinicToday()).start } } }),
        ]);
        if (drafts > 0 || booked > 0) throw new PatientDomainError("CONFLICT", `Hồ sơ còn ${[drafts ? `${drafts} phiếu khám nháp` : "", booked ? `${booked} lịch hẹn đã đặt` : ""].filter(Boolean).join(" và ")}. Hoàn thành hoặc hủy trước khi ngừng hồ sơ.`);
      }
      const patient = await transaction.patient.update({ where: { id }, data: status.active ? { active: true, inactiveReason: null, inactivatedAt: null, inactivatedBy: null } : { active: false, inactiveReason: status.reason, inactivatedAt: new Date(), inactivatedBy: actorId }, include: { province: true, ward: true } });
      await transaction.auditEvent.create({ data: { actorId, action: status.active ? "PATIENT_REACTIVATED" : "PATIENT_DEACTIVATED", objectType: "Patient", objectId: id, metadata: { patientCode: current.patientCode, ...(status.active ? {} : { reason: status.reason }) } } });
      return toRecord(patient);
    });
  }

  async update(id: string, input: PatientInput, actorId: string) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const patient = await transaction.patient.update({ where: { id }, data: toData(input), include: { province: true, ward: true } });
        await transaction.auditEvent.create({ data: { actorId, action: "PATIENT_UPDATED", objectType: "Patient", objectId: patient.id, metadata: { patientCode: patient.patientCode, fields: Object.keys(toData(input)) } } });
        return toRecord(patient);
      });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2025")) throw new PatientDomainError("NOT_FOUND", "Không tìm thấy hồ sơ bệnh nhân.");
      throw error;
    }
  }
}
