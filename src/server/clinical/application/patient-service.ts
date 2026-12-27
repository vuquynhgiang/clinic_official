import { createHash } from "node:crypto";
import { parsePatientFilter, parsePatientInput, parsePatientId, parsePatientStatus, PatientDomainError, normalizePhone, type PatientFilter, type PatientInput, type PatientGender, type PatientStatusInput } from "../domain/patient-command";

export type PatientRecord = {
  id: string;
  patientCode: string;
  fullName: string;
  gender: PatientGender;
  birthDate: Date | null;
  birthYear: number | null;
  phoneRaw: string | null;
  address: string | null;
  provinceId: string | null;
  wardId: string | null;
  province: { id: string; code: string; name: string } | null;
  ward: { id: string; code: string; name: string } | null;
  notes: string | null;
  nationalId: string | null;
  healthId: string | null;
  insuranceNumber: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianAddress: string | null;
  active: boolean;
  inactiveReason: string | null;
  inactivatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
export type PatientListResult = { items: PatientRecord[]; page: number; pageSize: number; total: number; totalPages: number };
export type PatientDuplicateCandidate = Pick<PatientRecord, "id" | "patientCode" | "fullName" | "gender" | "birthDate" | "birthYear" | "phoneRaw">;

export interface PatientRepository {
  list(filter: PatientFilter): Promise<PatientListResult>;
  findById(id: string): Promise<PatientRecord | null>;
  findDuplicateCandidates(input: PatientInput, excludeId?: string): Promise<PatientDuplicateCandidate[]>;
  findCreateRequest(idempotencyKey: string): Promise<{ requestHash: string; patient: PatientRecord } | null>;
  create(input: PatientInput, actorId: string, idempotencyKey: string, requestHash: string): Promise<PatientRecord>;
  update(id: string, input: PatientInput, actorId: string): Promise<PatientRecord>;
  setStatus(id: string, status: PatientStatusInput, actorId: string): Promise<PatientRecord>;
}

function stableInput(input: PatientInput) {
  return JSON.stringify({ ...input, birthDate: input.birthDate?.toISOString() ?? null, phoneRaw: input.phoneRaw ?? null, address: input.address ?? null, provinceId: input.provinceId ?? null, wardId: input.wardId ?? null, notes: input.notes ?? null });
}
export function patientRequestHash(input: PatientInput) { return createHash("sha256").update(stableInput(input)).digest("hex"); }

export async function listPatients(input: unknown, repository: PatientRepository) { return repository.list(parsePatientFilter(input)); }

export async function getPatient(id: string, repository: PatientRepository) {
  const patient = await repository.findById(parsePatientId(id));
  if (!patient) throw new PatientDomainError("NOT_FOUND", "Không tìm thấy hồ sơ bệnh nhân.");
  return patient;
}

export async function createPatient(input: unknown, actorId: string, repository: PatientRepository, options?: { confirmDuplicate?: boolean; idempotencyKey?: string }) {
  const parsed = parsePatientInput(input);
  const idempotencyKey = options?.idempotencyKey?.trim();
  if (!idempotencyKey) throw new PatientDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency cho thao tác tạo hồ sơ.");
  if (idempotencyKey.length > 100) throw new PatientDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  const requestHash = patientRequestHash(parsed);
  const existingRequest = await repository.findCreateRequest(idempotencyKey);
  if (existingRequest) {
    if (existingRequest.requestHash !== requestHash) throw new PatientDomainError("CONFLICT", "Khóa idempotency đã được dùng cho dữ liệu khác.");
    return existingRequest.patient;
  }
  const candidates = await repository.findDuplicateCandidates(parsed);
  if (candidates.length > 0 && !options?.confirmDuplicate) throw new PatientDomainError("DUPLICATE_CANDIDATES", "Hồ sơ có thông tin trùng hoặc gần trùng. Hãy xác nhận tạo mới.", candidates);
  return repository.create(parsed, actorId, idempotencyKey, requestHash);
}

/**
 * Sửa hồ sơ có đổi thông tin nhận diện không: họ tên, số điện thoại (đã chuẩn hóa), ngày sinh, giấy tờ. Trường giấy tờ không gửi
 * (undefined) là giữ nguyên nên không tính là đổi.
 */
function changesIdentity(current: PatientRecord, next: PatientInput): boolean {
  const name = (value: string) => value.trim().toLocaleLowerCase("vi-VN");
  if (name(current.fullName) !== name(next.fullName)) return true;
  if (normalizePhone(current.phoneRaw) !== normalizePhone(next.phoneRaw)) return true;
  if ((current.birthDate?.getTime() ?? null) !== (next.birthDate?.getTime() ?? null)) return true;
  return (["nationalId", "healthId", "insuranceNumber"] as const).some((key) => next[key] !== undefined && (next[key] ?? null) !== current[key]);
}

/**
 * Chỉ kiểm tra trùng khi đổi thông tin nhận diện. Hồ sơ đã được xác nhận tạo dù gần trùng (anh chị em sinh đôi, mẹ và con chung số
 * điện thoại) vẫn sửa được địa chỉ, ghi chú... mà không bị chặn. Đổi thông tin nhận diện mà trùng hồ sơ khác thì trả `CONFLICT` kèm
 * ứng viên; gửi lại với `confirmDuplicate` để vẫn lưu, giống lúc tạo.
 */
export async function updatePatient(id: string, input: unknown, actorId: string, repository: PatientRepository, options?: { confirmDuplicate?: boolean }) {
  const patientId = parsePatientId(id);
  const parsed = parsePatientInput(input);
  const patient = await repository.findById(patientId);
  if (!patient) throw new PatientDomainError("NOT_FOUND", "Không tìm thấy hồ sơ bệnh nhân.");
  if (changesIdentity(patient, parsed) && !options?.confirmDuplicate) {
    const candidates = await repository.findDuplicateCandidates(parsed, patientId);
    if (candidates.length > 0) throw new PatientDomainError("CONFLICT", "Thông tin cập nhật trùng với hồ sơ bệnh nhân khác. Kiểm tra lại, hoặc xác nhận đây là người khác.", candidates);
  }
  return repository.update(patientId, parsed, actorId);
}

/** D65: ngừng hoặc dùng lại hồ sơ. Lịch sử khám giữ nguyên; hồ sơ ngừng không hiện ở tìm kiếm, gợi ý, đặt lịch, lấy số. */
export async function setPatientStatus(id: string, input: unknown, actorId: string, repository: PatientRepository) {
  return repository.setStatus(parsePatientId(id), parsePatientStatus(input), actorId);
}

export { normalizePhone };
