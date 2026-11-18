import { describe, expect, it } from "vitest";
import { memoryStore } from "./kv";
import type { PatientApi, Profile, TimelineItem } from "./patient-api";
import { loadSettings, savePlan, saveSettings } from "./reminder-store";
import { syncReminders, type Scheduler } from "./reminder-sync";
import { DEFAULT_SETTINGS, type Notice } from "./reminders";
import { setStopped } from "./rx-status";

const profile: Profile = { id: "p1", relation: "SELF", fullName: "Tôi", birthDate: null, gender: null, address: null, allergies: null, conditions: null };
const rxItem: TimelineItem = { id: "rx1", type: "PRESCRIPTION", status: "CONFIRMED", occurredAt: "2026-11-13T03:00:00Z", clinicName: "TH", payload: { visitCode: null, visitDate: "2026-11-13", clinicName: "TH", nationalCodes: [], lines: [{ medicineName: "A", activeIngredient: null, strength: null, quantity: 4, unit: "Viên", usage: "", notes: "", days: 2, dosePerTime: 1, timesPerDay: 2 }] } };
const patient = { timeline: async (_: string, options: { type?: string }) => ({ items: options.type === "PRESCRIPTION" ? [rxItem] : [], next: null }) } as unknown as PatientApi;
const scheduler = (granted: boolean): Scheduler & { last: Notice[] | null; dropped: boolean } => {
  const state = { last: null as Notice[] | null, dropped: false };
  return Object.assign(state, { supported: true, hasPermission: async () => granted, replace: async (notices: Notice[], options?: { dropSnoozed?: boolean }) => { state.last = notices; state.dropped = options?.dropSnoozed === true; } });
};
const now = new Date(2026, 10, 12);

describe("syncReminders", () => {
  it("toa chưa chọn gì thì mặc định nhắc từ ngày kê toa", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    const result = await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now });
    expect(result.scheduled).toBe(4);
    expect(sched.last?.[0].at).toEqual(new Date(2026, 10, 13, 7));
  });
  it("toa đã tắt nhắc hoặc đã dừng dùng thì không lên lịch", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    await savePlan(store, "rx1", { enabled: false, startDate: "2026-11-13" });
    expect((await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now })).scheduled).toBe(0);
    const other = memoryStore();
    await setStopped(other, "rx1", true);
    expect((await syncReminders({ patient, profiles: [profile], store: other, scheduler: sched, now })).scheduled).toBe(0);
  });
  it("dùng giờ đã chỉnh trong cài đặt", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    await savePlan(store, "rx1", { enabled: true, startDate: "2026-11-13" });
    await saveSettings(store, { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, times: { ...DEFAULT_SETTINGS.medication.times, morning: "06:00" } } });
    await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now });
    expect(sched.last?.[0].at).toEqual(new Date(2026, 10, 13, 6));
  });
  it("chưa có quyền thông báo thì xóa lịch và báo thiếu quyền", async () => {
    const store = memoryStore(); const sched = scheduler(false);
    await savePlan(store, "rx1", { enabled: true, startDate: "2026-11-13" });
    expect(await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now })).toMatchObject({ scheduled: 0, permission: false });
    expect(sched.last).toEqual([]);
  });
  it("tắt công tắc thông báo thì xóa hết lịch và không lên lịch gì", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    await savePlan(store, "rx1", { enabled: true, startDate: "2026-11-13" });
    await saveSettings(store, { ...DEFAULT_SETTINGS, notifications: false });
    expect(await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now })).toMatchObject({ scheduled: 0 });
    expect(sched.last).toEqual([]);
  });
  it("đọc được cài đặt cũ (một cờ tái khám, giờ ở cấp ngoài) và đổi sang cấu trúc mới", async () => {
    const store = memoryStore();
    await store.set("thhealth.reminders", JSON.stringify({ times: { morning: "06:45" }, showMedicineNames: true, revisit: false }));
    const settings = await loadSettings(store);
    expect(settings.medication.enabled).toBe(true);
    expect(settings.medication.times.morning).toBe("06:45");
    expect(settings.medication.times.evening).toBe("20:00");
    expect(settings.revisit).toEqual({ enabled: false, daysBefore: 1, time: "08:00" });
    expect(settings.notifications).toBe(true);
  });
  it("số ngày nhắc trước tự nhập: nhận đến 90 ngày, ngoài khoảng thì về mặc định", async () => {
    const store = memoryStore();
    await store.set("thhealth.reminders", JSON.stringify({ revisit: { enabled: true, daysBefore: 45, time: "09:30" } }));
    expect((await loadSettings(store)).revisit).toEqual({ enabled: true, daysBefore: 45, time: "09:30" });
    await store.set("thhealth.reminders", JSON.stringify({ revisit: { enabled: true, daysBefore: 91, time: "09:30" } }));
    expect((await loadSettings(store)).revisit.daysBefore).toBe(1);
  });
  it("giá trị hỏng của tái khám rơi về mặc định", async () => {
    const store = memoryStore();
    await store.set("thhealth.reminders", JSON.stringify({ revisit: { enabled: true, daysBefore: -3, time: "xx" } }));
    expect((await loadSettings(store)).revisit).toEqual({ enabled: true, daysBefore: 1, time: "08:00" });
  });
  it("mất mạng thì giữ nguyên lịch đã có (không gọi replace)", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    const offline = { timeline: async () => { throw new Error("offline"); } } as unknown as PatientApi;
    await expect(syncReminders({ patient: offline, profiles: [profile], store, scheduler: sched, now })).rejects.toThrow("offline");
    expect(sched.last).toBeNull();
  });
  it("tắt thông báo hoặc mất quyền thì xóa cả các lần nhắc lại đang chờ; bình thường thì giữ", async () => {
    const store = memoryStore(); const sched = scheduler(true);
    await syncReminders({ patient, profiles: [profile], store, scheduler: sched, now });
    expect(sched.dropped).toBe(false);
    const noPermission = scheduler(false);
    await syncReminders({ patient, profiles: [profile], store, scheduler: noPermission, now });
    expect(noPermission.dropped).toBe(true);
    await saveSettings(store, { ...DEFAULT_SETTINGS, notifications: false });
    const off = scheduler(true);
    await syncReminders({ patient, profiles: [profile], store, scheduler: off, now });
    expect(off.dropped).toBe(true);
  });
});
