import { describe, expect, it } from "vitest";
import { dropDecision } from "../../src/app/(clinic)/waiting-room/queue-board-rules";
import type { Ticket } from "../../src/app/(clinic)/waiting-room/queue-types";

const ticket = (patch: Partial<Ticket>): Ticket => ({
  id: "t", number: 1, patient: { id: "p", patientCode: "BN1", fullName: "A", phoneRaw: null }, appointmentCode: null, visitId: "v", visitCode: null, status: "WAITING",
  calledAt: null, createdAt: "2026-11-10T00:00:00Z", completedAt: null, position: null, openOrders: 0, resultedOrders: 0, regularPaymentCount: 0, prepayOutstanding: 0,
  paraclinicalSince: null, amountDue: 0, paid: 0, paymentCount: 0, outstanding: 0, ...patch,
});
const all = { manage: true, collect: true };
const kind = (patch: Partial<Ticket>, target: Parameters<typeof dropDecision>[1], can = all) => dropDecision(ticket(patch), target, can).kind;

describe("kéo thả thẻ phòng chờ", () => {
  it("cùng cột thì đổi thứ tự (cột Xong thì không)", () => {
    expect(kind({ status: "WAITING" }, "WAITING")).toBe("reorder");
    expect(kind({ status: "DONE" }, "DONE")).toBe("blocked");
    expect(kind({ status: "WAITING" }, "WAITING", { manage: false, collect: true })).toBe("blocked");
  });
  it("chờ khám ↔ đang khám là gọi số và hoàn gọi số; hoàn gọi bị chặn khi đã có chỉ định cận lâm sàng", () => {
    expect(kind({ status: "WAITING" }, "IN_PROGRESS")).toBe("call");
    expect(kind({ status: "IN_PROGRESS" }, "WAITING")).toBe("uncall");
    expect(kind({ status: "IN_PROGRESS", resultedOrders: 1 }, "WAITING")).toBe("blocked");
    expect(kind({ status: "IN_PROGRESS" }, "WAITING", { manage: false, collect: true })).toBe("blocked");
  });
  it("chờ thu ngân → xong là thu tiền, cần quyền thu", () => {
    expect(kind({ status: "AWAITING_PAYMENT" }, "DONE")).toBe("pay");
    expect(kind({ status: "AWAITING_PAYMENT" }, "DONE", { manage: true, collect: false })).toBe("blocked");
  });
  it("thả vào cột Hủy khám là hủy số: chỉ khi chờ khám hoặc đang khám, cần quyền; số đã hủy không kéo ra được", () => {
    expect(kind({ status: "WAITING" }, "CANCELLED")).toBe("cancel");
    expect(kind({ status: "IN_PROGRESS" }, "CANCELLED")).toBe("cancel");
    expect(kind({ status: "WAITING" }, "CANCELLED", { manage: false, collect: true })).toBe("blocked");
    expect(kind({ status: "IN_PARACLINICAL" }, "CANCELLED")).toBe("blocked");
    expect(kind({ status: "AWAITING_PAYMENT" }, "CANCELLED")).toBe("blocked");
    expect(kind({ status: "CANCELLED" }, "WAITING")).toBe("blocked");
    expect(kind({ status: "CANCELLED" }, "CANCELLED")).toBe("blocked");
  });
  it("các chặng suy ra từ dữ liệu và chuyển ngược bị chặn kèm lý do", () => {
    for (const [status, target] of [["IN_PROGRESS", "IN_PARACLINICAL"], ["IN_PARACLINICAL", "IN_PROGRESS"], ["IN_PROGRESS", "AWAITING_PAYMENT"], ["IN_PROGRESS", "DONE"], ["WAITING", "DONE"], ["DONE", "AWAITING_PAYMENT"], ["AWAITING_PAYMENT", "IN_PROGRESS"]] as const) {
      const decision = dropDecision(ticket({ status }), target, all);
      expect(decision.kind).toBe("blocked");
      expect(decision.kind === "blocked" && decision.reason.length).toBeGreaterThan(0);
    }
  });
});
