import { mobileFetch } from "./api";

export type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";

export type VisitRecord = {
  id: string;
  visitCode: string;
  patientId: string;
  visitDate: string;
  status: VisitStatus;
  patient: { id: string; patientCode: string; fullName: string; gender: string; phoneRaw: string | null; birthDate: string | null };
  prescription: { id: string; status: string; totalAmount: number };
  reasonForVisit: string;
  symptoms: string;
  examFindings: string;
  diagnosis: string;
  conclusion: string;
  recommendation: string;
  serviceFee: number;
  revisitDate: string | null;
  totalAmount: number;
};

export type VisitListResponse = { items: VisitRecord[]; page: number; pageSize: number; total: number; totalPages: number };

export async function listVisitsForPatient(patientId: string): Promise<VisitRecord[]> {
  const query = new URLSearchParams({ patientId, pageSize: "100" });
  const result = await mobileFetch<VisitListResponse>(`/api/clinical/visits?${query}`);
  return result.items;
}

// Không có API lọc theo khoảng ngày — danh sách trả về sắp xếp visitDate giảm dần (mới
// nhất trước), nên đọc tuần tự theo trang rồi dừng khi đã qua mốc ngày cần, thay vì tải
// toàn bộ lịch sử. Chỉ phù hợp cho cửa sổ gần đây (vài ngày/tuần), không dùng cho báo cáo dài hạn.
export async function listRecentVisits(sinceIsoDate: string, maxPages = 10): Promise<VisitRecord[]> {
  const items: VisitRecord[] = [];
  let page = 1;
  while (page <= maxPages) {
    const result = await mobileFetch<VisitListResponse>(`/api/clinical/visits?${new URLSearchParams({ page: String(page), pageSize: "50" })}`);
    for (const item of result.items) {
      if (item.visitDate < sinceIsoDate) return items;
      items.push(item);
    }
    if (page >= result.totalPages) break;
    page += 1;
  }
  return items;
}

export type VisitCreateInput = {
  patientId: string;
  visitDate?: string;
  reasonForVisit?: string;
  symptoms?: string;
  diagnosis?: string;
  conclusion?: string;
  serviceFee?: number;
  revisitDate?: string | null;
};

export function createVisit(input: VisitCreateInput, idempotencyKey: string) {
  return mobileFetch<{ item: VisitRecord }>("/api/clinical/visits", {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

export type VisitUpdateInput = {
  patientId: string;
  visitDate: string;
  reasonForVisit?: string;
  symptoms?: string;
  diagnosis?: string;
  conclusion?: string;
  serviceFee?: number;
  revisitDate?: string | null;
};

export function updateVisit(id: string, input: VisitUpdateInput) {
  return mobileFetch<{ item: VisitRecord }>(`/api/clinical/visits/${id}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}
