import { createHash } from "node:crypto";
import type { BodySiteValue } from "@/shared/body-regions";
import { parsePatientId, parseVisitFilter, parseVisitId, parseVisitInput, parseVisitUpdateInput, VisitDomainError, legacyVisitRequestHash, visitRequestHash, type VisitFilter, type VisitInput, type VisitUpdateInput } from "../domain/visit-command";

export type VisitPatient = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: Date | null };
export type VisitPrescription = { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number; billedWithVisit: boolean };
export type VisitDiagnosisItem = { icdCode: string; icdName: string; conclusion: string };
export type VisitClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFee: number; revisitDate: Date | null; weightKg: number | null; treatmentForm: string | null; diagnoses: VisitDiagnosisItem[] };
export type VisitRecord = { id: string; visitCode: string | null; patientId: string; visitDate: Date; status: "DRAFT" | "CONFIRMED" | "CANCELLED"; patient: VisitPatient; prescription: VisitPrescription; bodySites: BodySiteValue[]; cancelReason: string | null; cancelledAt: Date | null; reopenReason: string | null; reopenedAt: Date | null } & VisitClinicalFields & { totalAmount: number; paraclinicalAmount: number; paraclinicalOpenOrders: number; paraclinicalResultedOrders: number };

/** Lịch sử của một vị trí cơ thể trong các lượt khám đã hoàn thành của một bệnh nhân. */
export type BodySiteHistoryItem = {
  regionCode: string;
  side: BodySiteValue["side"];
  count: number;
  lastVisitDate: Date;
  visits: { visitId: string; visitCode: string | null; visitDate: Date; status: VisitRecord["status"]; diagnosis: string }[];
};
export type VisitListResult = { items: VisitRecord[]; page: number; pageSize: number; total: number; totalPages: number };

export interface VisitRepository {
  list(filter: VisitFilter): Promise<VisitListResult>;
  findById(id: string): Promise<VisitRecord | null>;
  findCreateRequest(idempotencyKey: string): Promise<{ requestHash: string; visit: VisitRecord } | null>;
  create(input: VisitInput, visitDate: string, actorId: string, idempotencyKey: string, requestHash: string): Promise<VisitRecord>;
  update(id: string, input: VisitUpdateInput, actorId: string): Promise<VisitRecord>;
  /** null nếu bệnh nhân không tồn tại. */
  bodySiteHistory(patientId: string, options?: { excludeVisitId?: string }): Promise<BodySiteHistoryItem[] | null>;
}

export function requestHash(input: VisitInput, visitDate: string) {
  return createHash("sha256").update(visitRequestHash(input, visitDate)).digest("hex");
}

function legacyRequestHash(input: VisitInput, visitDate: string) {
  return createHash("sha256").update(legacyVisitRequestHash(input, visitDate)).digest("hex");
}

export async function listVisits(input: unknown, repository: VisitRepository) {
  return repository.list(parseVisitFilter(input));
}

export async function getVisit(id: string, repository: VisitRepository) {
  const visit = await repository.findById(parseVisitId(id));
  if (!visit) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy lượt khám.");
  return visit;
}

/** `excludeVisitId`: bỏ một lượt khám khỏi lịch sử (khi đang sửa chính lượt khám đó, để không tự đếm vào "các lần trước"). */
export async function getPatientBodySiteHistory(patientId: string, repository: VisitRepository, options?: { excludeVisitId?: string }) {
  const parsed = parsePatientId(patientId);
  const excludeVisitId = options?.excludeVisitId ? parseVisitId(options.excludeVisitId) : undefined;
  const history = await repository.bodySiteHistory(parsed, { excludeVisitId });
  if (!history) throw new VisitDomainError("NOT_FOUND", "Không tìm thấy bệnh nhân.");
  return history;
}

export async function updateVisit(id: string, input: unknown, actorId: string, repository: VisitRepository) {
  return repository.update(parseVisitId(id), parseVisitUpdateInput(input), actorId);
}

export async function createVisit(input: unknown, actorId: string, repository: VisitRepository, options?: { idempotencyKey?: string; today?: string }) {
  const parsed = parseVisitInput(input);
  const idempotencyKey = options?.idempotencyKey?.trim();
  if (!idempotencyKey) throw new VisitDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency cho thao tác tạo lượt khám.");
  if (idempotencyKey.length > 100) throw new VisitDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  const visitDate = parsed.visitDate ?? options?.today;
  if (!visitDate) throw new VisitDomainError("VALIDATION_ERROR", "Thiếu ngày khám.");
  const hash = requestHash(parsed, visitDate);
  const existingRequest = await repository.findCreateRequest(idempotencyKey);
  if (existingRequest) {
    if (existingRequest.requestHash !== hash && existingRequest.requestHash !== legacyRequestHash(parsed, visitDate)) throw new VisitDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
    return existingRequest.visit;
  }
  return repository.create(parsed, visitDate, actorId, idempotencyKey, hash);
}

export { parseVisitInput, visitRequestHash };
