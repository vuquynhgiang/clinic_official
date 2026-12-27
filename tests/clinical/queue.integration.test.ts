import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as walkInRoute } from "@/app/api/clinical/queue/route";
import { POST as reorderRoute } from "@/app/api/clinical/queue/reorder/route";
import { POST as callRoute } from "@/app/api/clinical/queue/[id]/call/route";
import { POST as uncallRoute } from "@/app/api/clinical/queue/[id]/uncall/route";
import { POST as cancelRoute } from "@/app/api/clinical/queue/[id]/cancel/route";
import { POST as arriveRoute } from "@/app/api/clinical/appointments/[id]/arrive/route";
import { POST as noShowRoute } from "@/app/api/clinical/appointments/[id]/no-show/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { PrismaQueueRepository } from "@/server/clinical/adapters/prisma-queue-repository";
import { clinicToday } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let patientIds: string[] = [];

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
  patientIds = [];
  for (const n of [1, 2, 3]) patientIds.push((await prisma.patient.create({ data: { patientCode: `BN00${n}`, fullName: `Bệnh nhân ${n}` } })).id);
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body?: unknown, key?: string) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body ?? {}) });
let sequence = 0;
async function appointment(patientIndex: number, scheduledAt = new Date(), status: "BOOKED" | "CANCELLED" = "BOOKED") {
  sequence += 1;
  return prisma.appointment.create({ data: { appointmentCode: `LH-T${sequence}`, patientId: patientIds[patientIndex], scheduledAt, createdBy: doctorId, status, reason: "Tái khám" } });
}
const walkIn = (patientIndex: number, key = crypto.randomUUID()) => walkInRoute(post({ patientId: patientIds[patientIndex] }, key));
const list = async () => (await (await listRoute(new Request("http://localhost/api/clinical/queue"))).json()).items as Array<{ id: string; number: number; status: string; visitId: string; patient: { fullName: string } }>;

describe("đến theo lịch hẹn", () => {
  it("lịch hôm nay → ARRIVED, cấp số 1, sinh lượt khám DRAFT có toa rỗng và lý do hẹn", async () => {
    const appt = await appointment(0);
    const response = await arriveRoute(post(), ctx(appt.id));
    expect(response.status).toBe(201);
    const { item } = await response.json();
    expect(item).toMatchObject({ number: 1, status: "WAITING", appointmentCode: appt.appointmentCode, queueDate: clinicToday() });
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe("ARRIVED");
    const visit = await prisma.visit.findUniqueOrThrow({ where: { id: item.visitId }, include: { prescription: true } });
    expect(visit).toMatchObject({ status: "DRAFT", patientId: patientIds[0], reasonForVisit: "Tái khám" });
    expect(visit.visitCode).toMatch(/^PK\d{6}-001$/);
    expect(visit.prescription).toMatchObject({ status: "DRAFT", totalAmount: 0 });
    expect(await prisma.auditEvent.count({ where: { action: "QUEUE_TICKET_ISSUED" } })).toBe(1);
  });

  it("bấm hai lần hoặc đồng thời: đúng một số, một lượt khám, lần sau trả lại đúng ticket", async () => {
    const appt = await appointment(0);
    const results = await Promise.all([1, 2, 3].map(() => arriveRoute(post(), ctx(appt.id))));
    const bodies = await Promise.all(results.map((r) => r.json()));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(bodies.map((b) => b.item.id)).size).toBe(1);
    expect(await prisma.queueTicket.count()).toBe(1);
    expect(await prisma.visit.count()).toBe(1);
    expect((await arriveRoute(post(), ctx(appt.id))).status).toBe(200);
  });

  it("từ chối: lịch không phải hôm nay (400), lịch đã hủy (409), không tồn tại (404), bệnh nhân đã có số (409)", async () => {
    const tomorrow = await appointment(0, new Date(Date.now() + 36 * 3_600_000));
    expect((await arriveRoute(post(), ctx(tomorrow.id))).status).toBe(400);
    const cancelled = await appointment(1, new Date(), "CANCELLED");
    expect((await arriveRoute(post(), ctx(cancelled.id))).status).toBe(409);
    expect((await arriveRoute(post(), ctx(crypto.randomUUID()))).status).toBe(404);
    await walkIn(2);
    const dup = await appointment(2);
    const conflict = await arriveRoute(post(), ctx(dup.id));
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error.number).toBe(1);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: dup.id } })).status).toBe("BOOKED"); // không bị đổi khi từ chối
  });

  it("số thứ tự bắt đầu lại từ 1 mỗi ngày", async () => {
    const repository = new PrismaQueueRepository(prisma);
    const day1 = new Date("2027-03-10T03:00:00Z");
    const day2 = new Date("2027-03-11T03:00:00Z");
    const a1 = await appointment(0, day1);
    const a2 = await appointment(1, day1);
    const b1 = await appointment(2, day2);
    expect((await repository.arrive(a1.id, doctorId, day1)).ticket.number).toBe(1);
    expect((await repository.arrive(a2.id, doctorId, day1)).ticket.number).toBe(2);
    expect((await repository.arrive(b1.id, doctorId, day2)).ticket.number).toBe(1);
  });
});

describe("vãng lai và hàng đợi", () => {
  it("lấy số vãng lai: số tăng dần, retry cùng khóa trả lại đúng số, khác dữ liệu thì 409", async () => {
    const first = await walkInRoute(post({ patientId: patientIds[0] }, "k1"));
    expect(first.status).toBe(201);
    const replay = await walkInRoute(post({ patientId: patientIds[0] }, "k1"));
    expect(replay.status).toBe(200);
    expect((await replay.json()).item.number).toBe(1);
    expect((await walkInRoute(post({ patientId: patientIds[1] }, "k1"))).status).toBe(409);
    expect((await (await walkIn(1)).json()).item.number).toBe(2);
    expect(await prisma.visit.count()).toBe(2);
    expect((await walkInRoute(post({ patientId: patientIds[0] }))).status).toBe(400); // thiếu khóa
    expect((await walkInRoute(post({ patientId: crypto.randomUUID() }, "k9"))).status).toBe(404);
  });

  it("D62: lấy số vãng lai cho bệnh nhân có lịch Đã đặt hôm nay thì gắn lịch đó (Đã đến); lịch ngày khác không gắn", async () => {
    const today = await appointment(0);
    const later = await appointment(1, new Date(Date.now() + 3 * 86_400_000));
    const linked = await (await walkIn(0)).json();
    expect(linked.item).toMatchObject({ appointmentCode: today.appointmentCode });
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: today.id } })).status).toBe("ARRIVED");
    expect(await prisma.visit.findUniqueOrThrow({ where: { id: linked.item.visitId } })).toMatchObject({ reasonForVisit: "Tái khám" });
    const replay = await arriveRoute(post(), ctx(today.id));
    expect(replay.status).toBe(200);
    expect((await replay.json()).item.id).toBe(linked.item.id);
    const plain = await (await walkIn(1)).json();
    expect(plain.item.appointmentCode).toBeNull();
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("BOOKED");
  });

  it("nhiều người lấy số cùng lúc: số khác nhau, không trùng, không hụt", async () => {
    const responses = await Promise.all([0, 1, 2].map((i) => walkIn(i)));
    const numbers = (await Promise.all(responses.map((r) => r.json()))).map((b) => b.item.number).sort();
    expect(numbers).toEqual([1, 2, 3]);
  });

  it("gọi số → đang khám; gọi lần hai, hủy rồi gọi đều 409; hủy hai lần 409", async () => {
    const { item } = await (await walkIn(0)).json();
    const called = await callRoute(post(), ctx(item.id));
    expect((await called.json()).item.status).toBe("IN_PROGRESS");
    expect((await callRoute(post(), ctx(item.id))).status).toBe(409);
    const cancelled = await cancelRoute(post(), ctx(item.id));
    expect((await cancelled.json()).item.status).toBe("CANCELLED");
    expect((await cancelRoute(post(), ctx(item.id))).status).toBe(409);
    expect((await callRoute(post(), ctx(item.id))).status).toBe(409);
    expect((await callRoute(post(), ctx(crypto.randomUUID()))).status).toBe(404);
  });

  it("bệnh nhân đã hủy số có thể lấy số mới trong ngày", async () => {
    const { item } = await (await walkIn(0)).json();
    await cancelRoute(post(), ctx(item.id));
    const again = await walkIn(0);
    expect(again.status).toBe(201);
    expect((await again.json()).item.number).toBe(2);
  });

  it("hủy số khi chưa khám: lượt khám nháp rỗng bị hủy theo (không để phiếu rác); đã có nội dung hoặc toa thì giữ nguyên", async () => {
    const empty = await (await walkIn(0)).json();
    await cancelRoute(post(), ctx(empty.item.id));
    const emptyVisit = await prisma.visit.findUniqueOrThrow({ where: { id: empty.item.visitId }, include: { prescription: true } });
    expect(emptyVisit).toMatchObject({ status: "CANCELLED", cancelReason: "Hủy số thứ tự khi chưa khám.", cancelledBy: doctorId });
    expect(emptyVisit.prescription?.status).toBe("CANCELLED");

    const typed = await (await walkIn(1)).json();
    await prisma.visit.update({ where: { id: typed.item.visitId }, data: { symptoms: "Ho 3 ngày" } });
    await cancelRoute(post(), ctx(typed.item.id));
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: typed.item.visitId } })).status).toBe("DRAFT");

    const withFee = await (await walkIn(2)).json();
    await prisma.visit.update({ where: { id: withFee.item.visitId }, data: { serviceFee: 50000 } });
    await cancelRoute(post(), ctx(withFee.item.id));
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: withFee.item.visitId } })).status).toBe("DRAFT");

    const audit = await prisma.auditEvent.findMany({ where: { action: "QUEUE_TICKET_CANCELLED" }, orderBy: { createdAt: "asc" } });
    expect(audit.map((event) => (event.metadata as { emptyDraftVisitCancelled: boolean }).emptyDraftVisitCancelled)).toEqual([true, false, false]);
  });

  it("lý do khám sao chép từ lịch hẹn vẫn được coi là chưa nhập gì; sửa lý do khác thì giữ phiếu", async () => {
    const a1 = await appointment(0);
    const t1 = await (await arriveRoute(post(), ctx(a1.id))).json();
    await cancelRoute(post(), ctx(t1.item.id));
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: t1.item.visitId } })).status).toBe("CANCELLED");
    const a2 = await appointment(1);
    const t2 = await (await arriveRoute(post(), ctx(a2.id))).json();
    await prisma.visit.update({ where: { id: t2.item.visitId }, data: { reasonForVisit: "Đau bụng" } });
    await cancelRoute(post(), ctx(t2.item.id));
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: t2.item.visitId } })).status).toBe("DRAFT");
  });

  it("'Xong' suy ra từ lượt khám hoàn thành, mở lại thì quay về đang khám; số đã xong không gọi/hủy được", async () => {
    const { item } = await (await walkIn(0)).json();
    await callRoute(post(), ctx(item.id));
    await prisma.visit.update({ where: { id: item.visitId }, data: { status: "CONFIRMED" } });
    expect((await list())[0].status).toBe("DONE");
    expect((await cancelRoute(post(), ctx(item.id))).status).toBe(409);
    await prisma.visit.update({ where: { id: item.visitId }, data: { status: "DRAFT" } }); // như thao tác mở lại
    expect((await list())[0].status).toBe("IN_PROGRESS");
    await prisma.visit.update({ where: { id: item.visitId }, data: { status: "CANCELLED" } });
    expect((await list())[0].status).toBe("CANCELLED");
  });

  it("trả mốc thời gian: createdAt khi lấy số, calledAt khi gọi, completedAt chỉ khi phiếu hoàn thành (theo updatedAt của phiếu) và mất khi mở lại", async () => {
    const { item } = await (await walkIn(0)).json();
    type Timed = { createdAt: string; calledAt: string | null; completedAt: string | null };
    const first = (await list())[0] as unknown as Timed;
    expect(first.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/);
    expect(first.calledAt).toBeNull();
    expect(first.completedAt).toBeNull();
    await callRoute(post(), ctx(item.id));
    expect(((await list())[0] as unknown as Timed).calledAt).not.toBeNull();
    const done = await prisma.visit.update({ where: { id: item.visitId }, data: { status: "CONFIRMED" } });
    expect(((await list())[0] as unknown as Timed).completedAt).toBe(done.updatedAt.toISOString());
    await prisma.visit.update({ where: { id: item.visitId }, data: { status: "DRAFT" } });
    expect(((await list())[0] as unknown as Timed).completedAt).toBeNull();
  });

  it("hoàn gọi số: đang khám về chờ khám (xóa mốc gọi và thứ tự cũ), gọi lại được; chỉ khi đang khám, phiếu nháp, chưa có chỉ định cận lâm sàng", async () => {
    const { item } = await (await walkIn(0)).json();
    expect((await uncallRoute(post(), ctx(item.id))).status).toBe(409); // chưa gọi
    await callRoute(post(), ctx(item.id));
    const undone = await uncallRoute(post(), ctx(item.id));
    expect(undone.status).toBe(200);
    expect((await undone.json()).item).toMatchObject({ status: "WAITING", calledAt: null });
    expect((await list())[0].status).toBe("WAITING");
    expect((await callRoute(post(), ctx(item.id))).status).toBe(200);
    expect(await prisma.auditEvent.count({ where: { action: "QUEUE_TICKET_UNCALLED" } })).toBe(1);
    await prisma.visit.update({ where: { id: item.visitId }, data: { status: "CONFIRMED" } });
    expect((await uncallRoute(post(), ctx(item.id))).status).toBe(409); // phiếu đã hoàn thành
    expect((await uncallRoute(post(), ctx(crypto.randomUUID()))).status).toBe(404);
  });

  it("kéo thả sắp xếp một cột: lưu thứ tự, người mới vào xuống cuối, sang chặng khác thì bỏ thứ tự cũ, cột sai hoặc đã đổi thì 409", async () => {
    const [a, b, c] = [(await (await walkIn(0)).json()).item, (await (await walkIn(1)).json()).item, (await (await walkIn(2)).json()).item];
    const reorder = (status: string, ids: string[]) => reorderRoute(post({ status, ids }));
    type Pos = Array<{ id: string; position: number | null; status: string }>;
    const positions = async () => Object.fromEntries(((await list()) as unknown as Pos).map((item) => [item.id, item.position]));
    expect((await positions())[a.id]).toBeNull();
    expect((await reorder("WAITING", [c.id, a.id])).status).toBe(204);
    expect(await positions()).toEqual({ [a.id]: 2, [b.id]: null, [c.id]: 1 });
    expect((await reorder("WAITING", [c.id, a.id])).status).toBe(204); // gọi lại cùng nội dung: không đổi gì
    expect(await positions()).toEqual({ [a.id]: 2, [b.id]: null, [c.id]: 1 });
    await callRoute(post(), ctx(c.id)); // sang Đang khám: thứ tự cũ của cột Chờ khám không còn hiệu lực
    expect((await positions())[c.id]).toBeNull();
    expect((await reorder("WAITING", [c.id, a.id])).status).toBe(409); // c không còn ở cột Chờ khám
    expect((await reorder("IN_PROGRESS", [a.id])).status).toBe(409);
    expect((await reorder("DONE", [a.id])).status).toBe(400);
    expect((await reorder("WAITING", [a.id, a.id])).status).toBe(400);
    expect((await reorder("WAITING", [crypto.randomUUID()])).status).toBe(409);
  });

  it("danh sách mặc định là hôm nay, sắp theo số, lọc được theo ngày; ngày sai bị từ chối", async () => {
    await walkIn(1);
    await walkIn(0);
    expect((await list()).map((t) => t.patient.fullName)).toEqual(["Bệnh nhân 2", "Bệnh nhân 1"]);
    const other = await listRoute(new Request("http://localhost/api/clinical/queue?date=2020-01-01"));
    expect((await other.json()).items).toEqual([]);
    expect((await listRoute(new Request("http://localhost/api/clinical/queue?date=hôm-qua"))).status).toBe(400);
  });
});

describe("vắng mặt và đăng nhập", () => {
  it("đánh dấu vắng cho lịch BOOKED; sau đó không thể ghi nhận đến, đánh dấu lần hai 409", async () => {
    const appt = await appointment(0);
    expect((await noShowRoute(post(), ctx(appt.id))).status).toBe(200);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe("NO_SHOW");
    expect((await noShowRoute(post(), ctx(appt.id))).status).toBe(409);
    expect((await arriveRoute(post(), ctx(appt.id))).status).toBe(409);
    expect(await prisma.queueTicket.count()).toBe(0);
  });

  it("chưa đăng nhập trả 401 và không tạo gì", async () => {
    mockedDoctor.mockResolvedValue(null);
    const appt = await appointment(0);
    expect((await arriveRoute(post(), ctx(appt.id))).status).toBe(401);
    expect((await walkIn(0)).status).toBe(401);
    expect(await prisma.queueTicket.count()).toBe(0);
  });
});
