import { describe, expect, it } from "vitest";
import { memoryStore } from "./kv";
import { detectNewVisits, loadVisitState, markNotified, markVisitSeen, reconcileVisits, saveVisitState } from "./new-visits";
import type { VisitItem } from "./records";

const visit = (id: string, code: string | null = `PK${id}`): VisitItem => ({ id, type: "VISIT", status: "CONFIRMED", occurredAt: "2026-11-18T03:00:00Z", clinicName: "TH Clinic", payload: { visitCode: code, visitDate: "2026-11-18", clinicName: "TH Clinic", doctorName: null, diagnosis: "", diagnoses: [], conclusion: "", recommendation: "", revisitDate: null } });

describe("detectNewVisits", () => {
  it("lần đầu chỉ ghi mốc: các lần khám có sẵn không bị coi là mới", () => {
    const result = detectNewVisits([visit("a"), visit("b")], null);
    expect(result.fresh).toEqual([]);
    expect(result.toNotify).toEqual([]);
    expect(result.next).toEqual({ seen: ["a", "b"], notified: ["a", "b"] });
  });
  it("phiếu khám xuất hiện sau mốc là mới, báo đúng một lần", () => {
    const state = { seen: ["a"], notified: ["a"] };
    const first = detectNewVisits([visit("b"), visit("a")], state);
    expect(first.fresh.map((item) => item.id)).toEqual(["b"]);
    expect(first.toNotify.map((item) => item.id)).toEqual(["b"]);
    expect(first.fresh[0]).toMatchObject({ visitCode: "PKb", clinicName: "TH Clinic" });
    // Tải lại khi chưa mở xem: vẫn là "mới" trên chuông nhưng không báo lại.
    const second = detectNewVisits([visit("b"), visit("a")], first.next);
    expect(second.fresh.map((item) => item.id)).toEqual(["b"]);
    expect(second.toNotify).toEqual([]);
  });
  it("chưa có mốc mà mở một phiếu xem thì không tạo mốc rỗng (lần tải đầu mới ghi mốc đủ mọi phiếu)", async () => {
    const store = memoryStore();
    await markVisitSeen(store, "p1", "x");
    expect(await loadVisitState(store, "p1")).toBeNull();
    const first = await reconcileVisits(store, "p1", [visit("x"), visit("a")]);
    expect(first.fresh).toEqual([]);
  });
  it("chỉ coi là đã báo khi được đánh dấu; mở xem và đánh dấu chạy chồng nhau không ghi đè lên nhau", async () => {
    const store = memoryStore();
    await reconcileVisits(store, "p1", [visit("a")]);
    const both = await Promise.all([reconcileVisits(store, "p1", [visit("b"), visit("a")]), markVisitSeen(store, "p1", "a"), markNotified(store, "p1", ["b"]), markVisitSeen(store, "p1", "b")]);
    expect(both[0].toNotify.map((item) => item.id)).toEqual(["b"]);
    const state = await loadVisitState(store, "p1");
    expect(state?.seen).toEqual(["a", "b"]);
    expect(state?.notified).toEqual(["a", "b"]);
    expect((await reconcileVisits(store, "p1", [visit("b"), visit("a")])).fresh).toEqual([]);
  });
  it("trạng thái có phần tử không phải chuỗi thì loại bỏ phần tử đó", async () => {
    const store = memoryStore();
    await store.set("thhealth.visits-seen.p3", JSON.stringify({ seen: [1, null, "a"], notified: ["a", {}] }));
    expect(await loadVisitState(store, "p3")).toEqual({ seen: ["a"], notified: ["a"] });
  });
  it("mở xem thì không còn là mới; trạng thái hỏng thì coi như chưa có", async () => {
    const store = memoryStore();
    await saveVisitState(store, "p1", { seen: ["a"], notified: ["a"] });
    await markVisitSeen(store, "p1", "b");
    const state = await loadVisitState(store, "p1");
    expect(detectNewVisits([visit("b"), visit("a")], state).fresh).toEqual([]);
    await store.set("thhealth.visits-seen.p2", "{hỏng");
    expect(await loadVisitState(store, "p2")).toBeNull();
  });
});
