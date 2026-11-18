import type { ApiClient } from "./api";

export type Profile = { id: string; relation: "SELF" | "DEPENDENT"; fullName: string; birthDate: string | null; gender: "MALE" | "FEMALE" | "OTHER" | null; address: string | null; allergies: string | null; conditions: string | null };
export type ProfileInput = { fullName?: string; birthDate?: string | null; gender?: Profile["gender"]; address?: string | null; allergies?: string | null; conditions?: string | null };
export type Candidate = { tenantId: string; externalPatientId: string; clinicName: string | null; maskedName: string; birthYear: number | null };
export type LinkAnswer = { tenantId: string; externalPatientId: string; answer: "SELF" | "NONE" } | { tenantId: string; externalPatientId: string; answer: "DEPENDENT"; profileId?: string; fullName?: string };
export type PatientLink = { id: string; profileId: string; tenantId: string; clinicName: string | null; status: "LINKED" | "REVOKED"; confirmedAt: string; revokedAt: string | null };
export type ClinicSummary = { linkId: string; profileId: string; tenantId: string; clinicName: string | null; status: "LINKED" | "REVOKED"; lastEventAt: string | null };

export type DoseSlotKey = "morning" | "noon" | "afternoon" | "evening";
export type MealRelation = "BEFORE" | "AFTER" | "WITH" | "FASTING" | "BEDTIME";
export type RxLine = {
  medicineName: string; activeIngredient: string | null; strength: string | null; quantity: number; unit: string; usage: string; notes: string;
  /** Liều có cấu trúc, để sinh nhắc uống thuốc. Toa cũ chưa có các trường này thì đều là undefined/null. */
  dosePerTime?: number | null; timesPerDay?: number | null; days?: number | null; doseSchedule?: Array<{ slot: DoseSlotKey; dose: number }> | null; mealRelation?: MealRelation | string | null; asNeeded?: boolean | null;
  /** Các ảnh thuốc thu nhỏ (data URI JPEG) do phòng khám khai báo, ảnh mặc định đứng đầu; toa gửi trước khi có tính năng này hoặc thuốc chưa có ảnh thì không có. `imageThumb` là dạng một ảnh của bản gửi đầu tiên. */
  imageThumbs?: string[] | null; imageThumb?: string | null;
};
/** Danh sách ảnh của một dòng toa (rỗng nếu chưa có). */
export const lineImages = (line: Pick<RxLine, "imageThumbs" | "imageThumb">): string[] => (line.imageThumbs && line.imageThumbs.length > 0 ? line.imageThumbs : line.imageThumb ? [line.imageThumb] : []);
/** Cận lâm sàng của lần khám (kết quả có khi đã ghi) và chi phí của phiếu; sự kiện đồng bộ trước khi có hai phần này thì thiếu cả hai. */
export type VisitParaclinical = { name: string; status: string; price: number; description: string | null; result: string | null };
export type VisitBill = { serviceFee: number; paraclinicalAmount: number; prescriptionAmount: number; total: number };
/** `visitId` là mã phiếu khám ở phòng khám (duy nhất trong phòng khám đó); sự kiện gửi trước 18/11/2026 chưa có. */
export type VisitPayload = { visitId?: string; visitCode: string | null; visitDate: string; clinicName: string | null; doctorName: string | null; diagnosis: string; diagnoses: Array<{ icdCode: string; icdName: string }>; conclusion: string; recommendation: string; revisitDate: string | null; paraclinical?: VisitParaclinical[]; bill?: VisitBill };
export type PrescriptionPayload = { visitId?: string; visitCode: string | null; visitDate: string; clinicName: string | null; nationalCodes: string[]; lines: RxLine[] };
export type PurchasePayload = { saleCode: string; soldAt: string; clinicName: string | null; lines: Array<{ medicineName: string; quantity: number; unit: string }> };
export type TimelineItem =
  | { id: string; type: "VISIT"; status: "CONFIRMED"; occurredAt: string; clinicName: string | null; payload: VisitPayload }
  | { id: string; type: "PRESCRIPTION"; status: "CONFIRMED"; occurredAt: string; clinicName: string | null; payload: PrescriptionPayload }
  | { id: string; type: "PURCHASE"; status: "ACTIVE" | "VOID"; occurredAt: string; clinicName: string | null; payload: PurchasePayload };

export const patientApi = (api: ApiClient) => ({
  profiles: async () => (await api.request<{ items: Profile[] }>("/patient/profiles")).items,
  createProfile: async (input: ProfileInput & { fullName: string }) => (await api.request<{ item: Profile }>("/patient/profiles", { method: "POST", body: input })).item,
  updateProfile: async (id: string, input: ProfileInput) => (await api.request<{ item: Profile }>(`/patient/profiles/${id}`, { method: "PATCH", body: input })).item,
  candidates: async () => (await api.request<{ items: Candidate[] }>("/patient/link-candidates")).items,
  answerLink: (input: LinkAnswer) => api.request<{ link: { id: string; profileId: string } | null }>("/patient/links", { method: "POST", body: input }),
  links: async () => (await api.request<{ items: PatientLink[] }>("/patient/links")).items,
  revokeLink: (id: string) => api.request<{ ok: true }>(`/patient/links/${id}`, { method: "DELETE" }),
  clinics: async () => (await api.request<{ items: ClinicSummary[] }>("/patient/clinics")).items,
  timeline: (profileId: string, options: { before?: string | null; type?: TimelineItem["type"]; limit?: number } = {}) => {
    const query = new URLSearchParams({ profileId, limit: String(options.limit ?? 20) });
    if (options.before) query.set("before", options.before);
    if (options.type) query.set("type", options.type);
    return api.request<{ items: TimelineItem[]; next: string | null }>(`/patient/timeline?${query.toString()}`);
  },
  prescription: async (id: string) => (await api.request<{ item: Extract<TimelineItem, { type: "PRESCRIPTION" }> }>(`/patient/prescriptions/${id}`)).item,
});
export type PatientApi = ReturnType<typeof patientApi>;
