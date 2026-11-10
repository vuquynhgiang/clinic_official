export type DisplayStatus = "WAITING" | "IN_PROGRESS" | "IN_PARACLINICAL" | "AWAITING_PAYMENT" | "DONE" | "CANCELLED";
export type PatientOption = { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
export type Ticket = {
  id: string; number: number; patient: PatientOption; appointmentCode: string | null; visitId: string; visitCode: string | null; status: DisplayStatus;
  calledAt: string | null; createdAt: string; completedAt: string | null; position: number | null; openOrders: number; resultedOrders: number;
  regularPaymentCount: number; prepayOutstanding: number; paraclinicalSince: string | null; amountDue: number; paid: number; paymentCount: number; outstanding: number;
};

export const STATUS_LABEL: Record<DisplayStatus, string> = { WAITING: "Đang chờ", IN_PROGRESS: "Đang khám", IN_PARACLINICAL: "Đang cận lâm sàng", AWAITING_PAYMENT: "Chờ thu ngân", DONE: "Xong", CANCELLED: "Đã hủy" };
// Màu qua token CSS, không hardcode mã màu.
export const STATUS_COLOR: Record<DisplayStatus, string> = { WAITING: "var(--warning)", IN_PROGRESS: "var(--primary)", IN_PARACLINICAL: "var(--primary-dark)", AWAITING_PAYMENT: "var(--secondary)", DONE: "var(--accent)", CANCELLED: "var(--muted)" };
