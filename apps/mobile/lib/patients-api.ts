import { mobileFetch } from "./api";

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
  province: { name: string } | null;
  ward: { name: string } | null;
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
