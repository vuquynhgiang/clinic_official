import { ApiRequestError, mobileFetch } from "./api";

export type PatientRecord = {
  id: string;
  patientCode: string;
  fullName: string;
  gender: string;
  birthDate: string | null;
  birthYear: number | null;
  phoneRaw: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
  province: { id: string; name: string } | null;
  ward: { id: string; name: string } | null;
};

export type PatientListResponse = { items: PatientRecord[]; page: number; pageSize: number; total: number; totalPages: number };

export function listPatients(params: { search?: string; page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams({ page: String(params.page ?? 1), pageSize: String(params.pageSize ?? 20) });
  if (params.search?.trim()) query.set("search", params.search.trim());
  return mobileFetch<PatientListResponse>(`/api/clinical/patients?${query}`);
}

export function getPatient(id: string) {
  return mobileFetch<{ item: PatientRecord }>(`/api/clinical/patients/${id}`);
}

export type PatientGender = "Nam" | "Nữ" | "Khác" | "Chưa xác định";

export type PatientCandidate = {
  id: string;
  patientCode: string;
  fullName: string;
  gender: string;
  birthDate: string | null;
  birthYear: number | null;
  phoneRaw: string | null;
};

export type PatientCreateInput = {
  fullName: string;
  gender: PatientGender;
  birthDate?: string | null;
  phoneRaw?: string | null;
  address?: string | null;
  provinceId?: string | null;
  wardId?: string | null;
  notes?: string | null;
  confirmDuplicate?: boolean;
};

// Bọc lỗi 409 DUPLICATE_CANDIDATES thành type riêng ngay trong lib, để UI không phải tự
// kiểm tra cause.code/cause.details rải rác — chỉ cần bắt đúng class này.
export class DuplicateCandidatesError extends Error {
  constructor(message: string, public candidates: PatientCandidate[]) { super(message); }
}

export async function createPatient(input: PatientCreateInput, idempotencyKey: string) {
  try {
    return await mobileFetch<{ item: PatientRecord }>("/api/clinical/patients", {
      method: "POST",
      body: JSON.stringify(input),
      headers: { "Idempotency-Key": idempotencyKey },
    });
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 409 && cause.code === "DUPLICATE_CANDIDATES") {
      const candidates = (cause.details as { candidates?: PatientCandidate[] } | undefined)?.candidates ?? [];
      throw new DuplicateCandidatesError(cause.message, candidates);
    }
    throw cause;
  }
}

// PATCH thay thế toàn bộ thông tin: trường vắng mặt bị đặt về rỗng ở server — nên luôn gửi đủ các trường,
// kể cả birthYear (dữ liệu cũ chỉ có năm sinh) để không vô tình xóa.
export type PatientUpdateInput = Omit<PatientCreateInput, "confirmDuplicate"> & { birthYear?: number | null };

export function updatePatient(id: string, input: PatientUpdateInput) {
  return mobileFetch<{ item: PatientRecord }>(`/api/clinical/patients/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}
