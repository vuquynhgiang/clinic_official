import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute } from "@/app/api/clinical/appointments/route";
import { GET as getRoute, PATCH as patchRoute } from "@/app/api/clinical/appointments/[id]/route";
import { POST as cancelRoute } from "@/app/api/clinical/appointments/[id]/cancel/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let patientId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
  const patient = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "Nguyễn Văn A" } });
  patientId = patient.id;
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (url: string, method: string, body: unknown, key?: string) => new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body) });
const create = (body: Record<string, unknown>, key = crypto.randomUUID()) => createRoute(json("/api/clinical/appointments", "POST", { patientId, ...body }, key));
const inDays = (days: number, hour = 9) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };

describe("lịch hẹn", () => {
  it("tạo lịch hẹn: mã LH theo ngày giờ phòng khám, mặc định 30 phút, trạng thái BOOKED, có audit", async () => {
    const response = await create({ scheduledAt: "2027-06-15T18:30:00Z", reason: "Tái khám" }); // 01:30 ngày 16/06 giờ Việt Nam
    expect(response.status).toBe(201);
    const { item, overlaps } = await response.json();
    expect(item).toMatchObject({ status: "BOOKED", durationMinutes: 30, reason: "Tái khám", scheduledAt: "2027-06-15T18:30:00.000Z", patient: { patientCode: "BN001" } });
    expect(item.appointmentCode).toBe("LH160627-001"); // ngày 16/06/2027 theo giờ phòng khám, không phải ngày UTC 15/06
    expect(overlaps).toEqual([]);
    expect(await prisma.auditEvent.count({ where: { action: "APPOINTMENT_CREATED", objectId: item.id } })).toBe(1);
  });

  it("retry cùng khóa và cùng dữ liệu không tạo trùng; khác dữ liệu thì 409", async () => {
    const body = { scheduledAt: inDays(3) };
    const first = await create(body, "key-1");
    const second = await create(body, "key-1");
    expect(second.status).toBe(201);
    expect((await second.json()).item.id).toBe((await first.json()).item.id);
    expect(await prisma.appointment.count()).toBe(1);
    expect((await create({ scheduledAt: inDays(4) }, "key-1")).status).toBe(409);
  });

  it("từ chối: thiếu khóa idempotency, giờ không có múi giờ, thời lượng sai, bệnh nhân không tồn tại, quá xa", async () => {
    expect((await createRoute(json("/api/clinical/appointments", "POST", { patientId, scheduledAt: inDays(1) }))).status).toBe(400);
    expect((await create({ scheduledAt: "2027-06-15T09:00:00" })).status).toBe(400);
    expect((await create({ scheduledAt: inDays(1), durationMinutes: 2 })).status).toBe(400);
    expect((await create({ scheduledAt: inDays(1), durationMinutes: 30.5 })).status).toBe(400);
    expect((await create({ patientId: crypto.randomUUID(), scheduledAt: inDays(1) })).status).toBe(404);
    expect((await create({ scheduledAt: inDays(900) })).status).toBe(400);
  });

  it("hai lịch BOOKED của cùng bệnh nhân chồng giờ: vẫn tạo nhưng có cảnh báo overlaps", async () => {
    const first = await (await create({ scheduledAt: inDays(2, 9), durationMinutes: 60 })).json();
    const second = await create({ scheduledAt: inDays(2, 9) });
    expect(second.status).toBe(201);
    expect((await second.json()).overlaps.map((o: { id: string }) => o.id)).toEqual([first.item.id]);
    const apart = await (await create({ scheduledAt: inDays(2, 11) })).json();
    expect(apart.overlaps).toEqual([]);
  });

  it("đổi giờ lịch BOOKED giữ nguyên các field không gửi; lịch đã hủy không sửa được", async () => {
    const { item } = await (await create({ scheduledAt: inDays(2), reason: "Đau đầu", durationMinutes: 45 })).json();
    const patched = await patchRoute(json(`/api/clinical/appointments/${item.id}`, "PATCH", { scheduledAt: inDays(5) }), ctx(item.id));
    expect(patched.status).toBe(200);
    expect((await patched.json()).item).toMatchObject({ scheduledAt: inDays(5), reason: "Đau đầu", durationMinutes: 45 });
    expect((await patchRoute(json(`/api/clinical/appointments/${item.id}`, "PATCH", {}), ctx(item.id))).status).toBe(400);
    await cancelRoute(json("x", "POST", { reason: "Bệnh nhân bận" }), ctx(item.id));
    expect((await patchRoute(json(`/api/clinical/appointments/${item.id}`, "PATCH", { reason: "Mới" }), ctx(item.id))).status).toBe(409);
  });

  it("hủy cần lý do, ghi audit, hủy lần hai trả 409 và lịch giữ nguyên lịch sử", async () => {
    const { item } = await (await create({ scheduledAt: inDays(2) })).json();
    expect((await cancelRoute(json("x", "POST", {}), ctx(item.id))).status).toBe(400);
    const cancelled = await cancelRoute(json("x", "POST", { reason: "Bệnh nhân bận" }), ctx(item.id));
    expect(cancelled.status).toBe(200);
    expect((await cancelled.json()).item).toMatchObject({ status: "CANCELLED", cancelReason: "Bệnh nhân bận" });
    expect((await cancelRoute(json("x", "POST", { reason: "Lần hai" }), ctx(item.id))).status).toBe(409);
    expect(await prisma.auditEvent.count({ where: { action: "APPOINTMENT_CANCELLED", objectId: item.id } })).toBe(1);
    expect((await (await getRoute(new Request("http://localhost/x"), ctx(item.id))).json()).item.status).toBe("CANCELLED");
  });

  it("hai người hủy cùng lúc: đúng một bên thành công", async () => {
    const { item } = await (await create({ scheduledAt: inDays(2) })).json();
    const results = await Promise.all([1, 2].map(() => cancelRoute(json("x", "POST", { reason: "Cùng lúc" }), ctx(item.id))));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.auditEvent.count({ where: { action: "APPOINTMENT_CANCELLED" } })).toBe(1);
  });

  it("danh sách lọc theo khoảng thời gian và trạng thái, sắp theo giờ; khoảng quá 100 ngày bị từ chối", async () => {
    const a = await (await create({ scheduledAt: inDays(3, 14) })).json();
    const b = await (await create({ scheduledAt: inDays(3, 8) })).json();
    await (await create({ scheduledAt: inDays(30) })).json();
    await cancelRoute(json("x", "POST", { reason: "Hủy thử" }), ctx(a.item.id));
    const list = async (query: string) => (await (await listRoute(new Request(`http://localhost/api/clinical/appointments?${query}`))).json()).items;
    const range = `from=${encodeURIComponent(inDays(0))}&to=${encodeURIComponent(inDays(10))}`;
    expect((await list(range)).map((i: { id: string }) => i.id)).toEqual([b.item.id, a.item.id]);
    expect((await list(`${range}&status=BOOKED`)).map((i: { id: string }) => i.id)).toEqual([b.item.id]);
    const wide = await listRoute(new Request(`http://localhost/api/clinical/appointments?from=${encodeURIComponent(inDays(0))}&to=${encodeURIComponent(inDays(200))}`));
    expect(wide.status).toBe(400);
  });

  it("chưa đăng nhập trả 401 và không tạo gì", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await create({ scheduledAt: inDays(1) })).status).toBe(401);
    expect(await prisma.appointment.count()).toBe(0);
  });
});
