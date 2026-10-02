import { mobileFetch } from "./api";

export type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";

export type VisitRecord = {
  id: string;
  patientId: string;
  visitDate: string;
  status: VisitStatus;
  patient: { id: string; patientCode: string; fullName: string; gender: string; phoneRaw: string | null; birthDate: string | null };
  prescription: { id: string; status: string; totalAmountVnd: number };
  reasonForVisit: string;
  symptoms: string;
  examFindings: string;
  diagnosis: string;
  conclusion: string;
  recommendation: string;
  serviceFeeVnd: number;
  totalAmountVnd: number;
};

export type VisitListResponse = { items: VisitRecord[]; page: number; pageSize: number; total: number; totalPages: number };

// Lưu ý: /api/clinical/visits chỉ hỗ trợ search (substring theo patientCode/fullName/phoneRaw), không có filter patientId
// → phải lọc lại kết quả theo đúng patientId để tránh lẫn bệnh nhân khác có mã gần giống.
export async function listVisitsForPatient(patientId: string, patientCode: string): Promise<VisitRecord[]> {
  const query = new URLSearchParams({ search: patientCode, pageSize: "100" });
  const result = await mobileFetch<VisitListResponse>(`/api/clinical/visits?${query}`);
  return result.items.filter((visit) => visit.patientId === patientId);
}
