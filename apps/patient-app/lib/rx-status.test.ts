import { describe, expect, it } from "vitest";
import { memoryStore } from "./kv";
import type { RxLine } from "./patient-api";
import type { PrescriptionItem } from "./records";
import { loadStopped, rxStatus, setStopped } from "./rx-status";

const line = (extra: Partial<RxLine> = {}): RxLine => ({ medicineName: "A", activeIngredient: null, strength: null, quantity: 2, unit: "Viên", usage: "", notes: "", ...extra });
const rx = (id: string, date: string, lines: RxLine[]): PrescriptionItem => ({
  id, type: "PRESCRIPTION", status: "CONFIRMED", occurredAt: `${date}T03:00:00Z`, clinicName: "TH Clinic",
  payload: { visitCode: null, visitDate: date, clinicName: "TH Clinic", nationalCodes: [], lines },
} as unknown as PrescriptionItem);
const now = new Date(2026, 10, 17);

describe("rxStatus", () => {
  it("còn trong số ngày dùng: đang dùng; hết số ngày: đã dùng xong", () => {
    expect(rxStatus(rx("a", "2026-11-15", [line({ days: 5 })]), now, false)).toBe("ACTIVE");
    expect(rxStatus(rx("b", "2026-11-01", [line({ days: 5 })]), now, false)).toBe("DONE");
  });
  it("báo dừng dùng thì luôn là dừng dùng, kể cả khi còn trong số ngày", () => {
    expect(rxStatus(rx("a", "2026-11-15", [line({ days: 5 })]), now, true)).toBe("STOPPED");
  });
  it("toa không có số ngày rõ ràng (chỉ dùng khi cần) thì không kết luận", () => {
    expect(rxStatus(rx("c", "2026-11-15", [line({ asNeeded: true })]), now, false)).toBeNull();
  });
});

describe("lưu dừng dùng", () => {
  it("đánh dấu và bỏ đánh dấu theo từng toa", async () => {
    const store = memoryStore();
    await setStopped(store, "a", true);
    expect([...(await loadStopped(store, ["a", "b"]))]).toEqual(["a"]);
    await setStopped(store, "a", false);
    expect((await loadStopped(store, ["a", "b"])).size).toBe(0);
  });
});
