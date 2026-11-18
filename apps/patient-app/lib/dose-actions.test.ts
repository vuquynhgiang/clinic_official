import { describe, expect, it } from "vitest";
import { ACTION_SNOOZE, ACTION_TAKEN, applyDoseAction, loadTaken, markTaken, setTaken, type DoseData } from "./dose-actions";
import { memoryStore } from "./kv";
import { loadSettings, saveSettings } from "./reminder-store";
import { DEFAULT_SETTINGS } from "./reminders";

const data: DoseData = { noticeId: "rx:1:100", title: "Đến giờ uống thuốc buổi tối", body: "A: 1 viên" };
const now = new Date(2026, 10, 18, 20, 0);
const deps = () => {
  const log = { scheduled: [] as Array<{ id: string; at: Date; title: string }>, cancelled: [] as string[] };
  const store = memoryStore();
  return { log, store, deps: { store, now, schedule: async (args: { id: string; at: Date; title: string }) => { log.scheduled.push(args); }, cancel: async (id: string) => { log.cancelled.push(id); } } };
};

describe("cài đặt nhắc lại", () => {
  it("mặc định 10 phút; giá trị ngoài danh sách rơi về mặc định", async () => {
    const store = memoryStore();
    expect((await loadSettings(store)).medication.snoozeMinutes).toBe(10);
    await saveSettings(store, { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, snoozeMinutes: 30 } });
    expect((await loadSettings(store)).medication.snoozeMinutes).toBe(30);
    await saveSettings(store, { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, snoozeMinutes: 7 } });
    expect((await loadSettings(store)).medication.snoozeMinutes).toBe(10);
  });
});

describe("applyDoseAction", () => {
  it("Đã uống: ghi nhận liều một lần và hủy lần nhắc lại đang chờ", async () => {
    const t = deps();
    expect(await applyDoseAction(ACTION_TAKEN, data, t.deps)).toBe("taken");
    await applyDoseAction(ACTION_TAKEN, data, t.deps);
    expect((await loadTaken(t.store)).map((item) => item.id)).toEqual(["rx:1:100"]);
    expect(t.log.cancelled).toEqual(["snooze:rx:1:100", "snooze:rx:1:100"]);
    expect(t.log.scheduled).toEqual([]);
  });
  it("Nhắc lại: hẹn sau đúng số phút đã cấu hình, cùng nội dung", async () => {
    const t = deps();
    await saveSettings(t.store, { ...DEFAULT_SETTINGS, medication: { ...DEFAULT_SETTINGS.medication, snoozeMinutes: 15 } });
    expect(await applyDoseAction(ACTION_SNOOZE, data, t.deps)).toBe("snoozed");
    expect(t.log.scheduled).toEqual([expect.objectContaining({ id: "snooze:rx:1:100", title: data.title, at: new Date(2026, 10, 18, 20, 15) })]);
    expect(await loadTaken(t.store)).toEqual([]);
  });
  it("bấm thân thông báo (không phải nút của mình) thì không làm gì", async () => {
    const t = deps();
    expect(await applyDoseAction("expo.modules.notifications.actions.DEFAULT", data, t.deps)).toBeNull();
    expect(t.log).toEqual({ scheduled: [], cancelled: [] });
  });
  it("chỉ giữ 200 liều gần nhất", async () => {
    const store = memoryStore();
    for (let i = 0; i < 205; i += 1) await markTaken(store, `d${i}`, now);
    const taken = await loadTaken(store);
    expect(taken).toHaveLength(200);
    expect(taken[0].id).toBe("d5");
  });
});

describe("setTaken (tick tay)", () => {
  it("tick rồi bỏ tick thì liều không còn trong danh sách đã uống", async () => {
    const store = memoryStore();
    await setTaken(store, "dose:a", true, now);
    await setTaken(store, "dose:b", true, now);
    await setTaken(store, "dose:a", false, now);
    expect((await loadTaken(store)).map((item) => item.id)).toEqual(["dose:b"]);
  });
});
