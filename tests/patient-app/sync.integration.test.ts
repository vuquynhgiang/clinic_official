import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import type { PatientEvent } from "@/server/patient-app/event-builders";
import { createPatientApiClient, PatientApiError, type IndexItem, type PatientApiClient, type PatientLinkChange } from "@/server/patient-app/patient-api-client";
import { getPatientAppStatus, INDEX_BATCH, LEASE_MS, runPatientAppSync, setPatientAppEnabled } from "@/server/patient-app/sync-service";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();

type Fake = PatientApiClient & { indexCalls: Array<{ clinicName: string | null; items: IndexItem[] }>; linkCalls: number[]; eventCalls: PatientEvent[][] };
/** Patient-api giả: ghi lại các lần gọi; `links` là hàng đợi thay đổi theo thứ tự (con trỏ = số phần tử đã trả). */
function fakeClient(links: PatientLinkChange[] = [], failWith?: PatientApiError): Fake {
  const indexCalls: Fake["indexCalls"] = [];
  const linkCalls: number[] = [];
  const eventCalls: PatientEvent[][] = [];
  return {
    indexCalls, linkCalls, eventCalls,
    postEvents: async (events) => { if (failWith) throw failWith; eventCalls.push(events); return { accepted: events.length, stale: 0, unlinked: [] }; },
    putIndex: async (clinicName, items) => { if (failWith) throw failWith; indexCalls.push({ clinicName, items }); return { upserted: items.length, removed: 0 }; },
    getLinks: async (cursor, limit = 200) => { if (failWith) throw failWith; linkCalls.push(cursor); const page = links.slice(cursor, cursor + limit); return { items: page, nextCursor: cursor + page.length }; },
  };
}
const patient = (n: number, data: Record<string, unknown> = {}) => prisma.patient.create({ data: { patientCode: `BN${String(n).padStart(4, "0")}`, fullName: `Bệnh nhân ${n}`, phoneNormalized: `09000000${String(n).padStart(2, "0")}`, ...data } });

beforeEach(async () => { await resetTestDatabase(prisma); });
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("đồng bộ app bệnh nhân: chỉ mục khớp", () => {
  it("mặc định tắt: không gọi patient-api và không đổi con trỏ", async () => {
    await patient(1);
    const client = fakeClient();
    expect(await runPatientAppSync(prisma, client)).toEqual({ status: "DISABLED" });
    expect(client.indexCalls).toHaveLength(0);
    expect((await getPatientAppStatus(prisma)).enabled).toBe(false);
  });

  it("đẩy hồ sơ bệnh nhân kèm tên phòng khám; hồ sơ ngừng dùng hoặc không có số gửi số rỗng để gỡ; lấy năm sinh từ ngày sinh khi thiếu", async () => {
    await prisma.tenantSettings.create({ data: { id: 1, businessName: "Phòng khám Thử", stages: {} } });
    await patient(1, { birthYear: 1990 });
    await patient(2, { phoneNormalized: null });
    await patient(3, { active: false });
    await patient(4, { birthYear: null, birthDate: new Date("1985-07-20T00:00:00Z") });
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient();
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ status: "OK", pushed: 4 });
    const [call] = client.indexCalls;
    expect(call.clinicName).toBe("Phòng khám Thử");
    const byName = Object.fromEntries(call.items.map((item) => [item.fullName, item]));
    expect(byName["Bệnh nhân 1"]).toMatchObject({ phone: "0900000001", birthYear: 1990 });
    expect(byName["Bệnh nhân 2"].phone).toBeNull();
    expect(byName["Bệnh nhân 3"].phone).toBeNull();
    expect(byName["Bệnh nhân 4"].birthYear).toBe(1985);
    expect(call.items.every((item) => /^[0-9a-f-]{36}$/.test(item.externalPatientId))).toBe(true);
  });

  it("chạy lại không đẩy trùng; chỉ đẩy hồ sơ mới hoặc vừa sửa; thứ tự ổn định theo (updated_at, id)", async () => {
    const first = await patient(1);
    await patient(2);
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient();
    await runPatientAppSync(prisma, client);
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ status: "OK", pushed: 0 });
    expect(client.indexCalls).toHaveLength(1); // chưa có tên phòng khám: không gửi thêm gì
    await prisma.patient.update({ where: { id: first.id }, data: { phoneNormalized: "0911111111" } });
    await patient(3);
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ pushed: 2 });
    expect(client.indexCalls[1].items.map((item) => item.fullName).sort()).toEqual(["Bệnh nhân 1", "Bệnh nhân 3"]);
  });

  it("không hồ sơ nào đổi vẫn gửi tên phòng khám (danh sách rỗng), để đổi tên hay phòng khám mới chưa có tên lúc đầu đều cập nhật sang app", async () => {
    await patient(1);
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient();
    await runPatientAppSync(prisma, client); // lần đầu: chưa đặt tên doanh nghiệp
    expect(client.indexCalls[0].clinicName).toBeNull();
    await prisma.tenantSettings.create({ data: { id: 1, businessName: "Phòng khám Giang Vu", stages: {} } });
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ status: "OK", pushed: 0 });
    expect(client.indexCalls[1]).toEqual({ clinicName: "Phòng khám Giang Vu", items: [] });
  });

  it("nhiều hơn một lô thì đẩy lần lượt và con trỏ đi đến hồ sơ cuối", async () => {
    const total = INDEX_BATCH + 5;
    await prisma.patient.createMany({ data: Array.from({ length: total }, (_, i) => ({ patientCode: `X${i}`, fullName: `Người ${i}`, phoneNormalized: `09${String(10000000 + i)}`, updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 0, i)) })) });
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient();
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ status: "OK", pushed: total });
    expect(client.indexCalls.map((call) => call.items.length)).toEqual([INDEX_BATCH, 5]);
    expect(new Set(client.indexCalls.flatMap((call) => call.items.map((item) => item.externalPatientId))).size).toBe(total);
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ pushed: 0 });
  });
});

describe("đồng bộ app bệnh nhân: liên kết nhận về", () => {
  it("lưu liên kết của hồ sơ có thật, bỏ qua hồ sơ lạ; thu hồi cập nhật trạng thái; con trỏ giữ qua các lần chạy", async () => {
    const a = await patient(1);
    const b = await patient(2);
    const link = (externalPatientId: string, status: "LINKED" | "REVOKED", linkId = randomUUID()): PatientLinkChange => ({ linkId, externalPatientId, status, changedAt: "2026-11-17T10:00:00.000Z" });
    const la = link(a.id, "LINKED");
    const changes = [la, link(randomUUID(), "LINKED"), link("khong-phai-uuid", "LINKED"), link(b.id, "LINKED")];
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient(changes);
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ status: "OK", linksPulled: 2 });
    expect((await getPatientAppStatus(prisma)).linkedPatients).toBe(2);
    changes.push({ ...la, status: "REVOKED", changedAt: "2026-11-17T11:00:00.000Z" });
    expect(await runPatientAppSync(prisma, client)).toMatchObject({ linksPulled: 1 });
    expect(client.linkCalls).toEqual([0, 4]); // mỗi lượt một trang vì trang chưa đầy; lượt sau bắt đầu từ con trỏ đã lưu
    expect((await prisma.patientAppLink.findUniqueOrThrow({ where: { linkId: la.linkId } })).status).toBe("REVOKED");
    expect((await getPatientAppStatus(prisma)).linkedPatients).toBe(1);
  });

  it("xóa hồ sơ bệnh nhân thì liên kết của hồ sơ đó cũng mất", async () => {
    const a = await patient(1);
    await prisma.patientAppLink.create({ data: { linkId: randomUUID(), patientId: a.id, status: "LINKED", changedAt: new Date() } });
    await prisma.patient.delete({ where: { id: a.id } });
    expect(await prisma.patientAppLink.count()).toBe(0);
  });
});

describe("đồng bộ app bệnh nhân: lỗi và đồng thời", () => {
  it("patient-api lỗi thì ghi lỗi vào trạng thái, không đẩy con trỏ, nhả khóa chạy; sau khi hết lỗi đẩy lại đủ", async () => {
    await patient(1);
    await setPatientAppEnabled(prisma, true);
    const outcome = await runPatientAppSync(prisma, fakeClient([], new PatientApiError("PLAN_DISABLED", "Gói hiện tại chưa bật app bệnh nhân.")));
    expect(outcome).toEqual({ status: "ERROR", code: "PLAN_DISABLED", message: "Gói hiện tại chưa bật app bệnh nhân." });
    const state = await prisma.patientAppSyncState.findUniqueOrThrow({ where: { id: 1 } });
    expect(state).toMatchObject({ indexCursorAt: null, runningSince: null, lastError: "Gói hiện tại chưa bật app bệnh nhân." });
    expect((await getPatientAppStatus(prisma)).lastError).toContain("chưa bật");
    expect(await runPatientAppSync(prisma, fakeClient())).toMatchObject({ status: "OK", pushed: 1 });
    expect((await getPatientAppStatus(prisma)).lastError).toBeNull();
  });

  it("lỗi không xác định cũng không làm hỏng và không lộ chi tiết", async () => {
    await setPatientAppEnabled(prisma, true);
    const client = fakeClient();
    client.getLinks = async () => { throw new Error("secret detail"); };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const outcome = await runPatientAppSync(prisma, client);
    spy.mockRestore();
    expect(outcome).toMatchObject({ status: "ERROR", code: "UNKNOWN" });
    expect(JSON.stringify(outcome)).not.toContain("secret detail");
  });

  it("đang có lượt chạy khác thì BUSY; lượt bị bỏ dở quá hạn thì chạy lại được", async () => {
    await patient(1);
    await setPatientAppEnabled(prisma, true);
    const now = new Date("2026-11-17T10:00:00Z");
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { runningSince: new Date(now.getTime() - 1000) } });
    const client = fakeClient();
    expect(await runPatientAppSync(prisma, client, () => now)).toEqual({ status: "BUSY" });
    expect(client.indexCalls).toHaveLength(0);
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { runningSince: new Date(now.getTime() - LEASE_MS - 1000) } });
    expect(await runPatientAppSync(prisma, client, () => now)).toMatchObject({ status: "OK", pushed: 1 });
  });
});

describe("client patient-api", () => {
  const make = (fetchFn: typeof fetch) => createPatientApiClient({ baseUrl: "http://patient.test", serviceKey: "thc_key_0123456789abcdef", fetchFn });
  const reply = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("gửi khóa dịch vụ và đúng đường dẫn, đọc kết quả theo hợp đồng", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = (async (url: URL, init: RequestInit) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify(init.method === "PUT" ? { upserted: 1, removed: 0 } : { items: [], nextCursor: 7 }), { status: 200 }); }) as unknown as typeof fetch;
    const client = make(fetchFn);
    expect(await client.putIndex("PK", [{ externalPatientId: "p1", phone: "0901234567", fullName: "A", birthYear: null }])).toEqual({ upserted: 1, removed: 0 });
    expect(await client.getLinks(3, 50)).toEqual({ items: [], nextCursor: 7 });
    expect(calls[0].url).toBe("http://patient.test/service/patient-index");
    expect(calls[1].url).toBe("http://patient.test/service/patient-links?cursor=3&limit=50");
    expect((calls[0].init.headers as Record<string, string>)["x-service-key"]).toBe("thc_key_0123456789abcdef");
  });

  it("phân loại lỗi: 401, 403 (gói), 5xx, mất kết nối, dữ liệu sai hợp đồng", async () => {
    const code = async (fetchFn: typeof fetch) => (await make(fetchFn).getLinks(0).catch((error: PatientApiError) => error)) as PatientApiError;
    expect((await code(reply(401))).code).toBe("UNAUTHORIZED");
    expect((await code(reply(403))).code).toBe("PLAN_DISABLED");
    expect((await code(reply(500))).code).toBe("BAD_RESPONSE");
    expect((await code(reply(200, { items: "x" }))).code).toBe("BAD_RESPONSE");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await code((async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch)).code).toBe("UNREACHABLE");
    spy.mockRestore();
  });
});
