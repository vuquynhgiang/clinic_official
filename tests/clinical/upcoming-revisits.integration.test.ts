import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as upcomingRoute } from "@/app/api/reminders/revisits/upcoming/route";
import { GET as remindersRoute } from "@/app/api/reminders/revisits/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let sequence = 0;

const addDays = (date: string, days: number) => { const d = dateOnlyToDate(date); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const today = () => clinicToday();

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

async function patient(name: string, active = true) {
  sequence += 1;
  return prisma.patient.create({ data: { patientCode: `BN${String(sequence).padStart(3, "0")}`, fullName: name, active } });
}
async function visit(patientId: string, visitOffset: number, revisitOffset: number | null, status: "DRAFT" | "CONFIRMED" | "CANCELLED" = "DRAFT") {
  return prisma.visit.create({ data: { patientId, createdBy: doctorId, status, visitDate: dateOnlyToDate(addDays(today(), visitOffset)), revisitDate: revisitOffset === null ? null : dateOnlyToDate(addDays(today(), revisitOffset)) } });
}
const call = async (query = "") => { const response = await upcomingRoute(new Request(`http://localhost/api/reminders/revisits/upcoming${query}`)); return { status: response.status, body: await response.json() }; };

describe("lịch tái khám sắp tới", () => {
  it("trả lịch hẹn trong 30 ngày tới theo thứ tự ngày, bỏ quá khứ và ngoài khoảng, ngày hôm nay vẫn tính", async () => {
    const a = await patient("An"); const b = await patient("Bình"); const c = await patient("Chi"); const d = await patient("Dũng");
    await visit(b.id, -5, 5);
    await visit(a.id, -2, 0);
    await visit(c.id, -10, 40); // ngoài 30 ngày
    await visit(d.id, -10, -1); // đã qua: thuộc nhóm quá hạn, không phải "sắp tới"
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body.clinicDate).toBe(today());
    expect(body.items.map((item: { patientName: string; revisitDate: string }) => [item.patientName, item.revisitDate])).toEqual([["An", today()], ["Bình", addDays(today(), 5)]]);
    expect((await call("?days=60")).body.items.map((item: { patientName: string }) => item.patientName)).toEqual(["An", "Bình", "Chi"]);
  });

  it("bỏ phiếu đã hủy, bệnh nhân ngưng hoạt động, và bệnh nhân đã quay lại khám sau ngày hẹn", async () => {
    const cancelled = await patient("Đã hủy"); const inactive = await patient("Ngưng", false); const returned = await patient("Đã quay lại"); const ok = await patient("Còn hẹn");
    await visit(cancelled.id, -3, 4, "CANCELLED");
    await visit(inactive.id, -3, 4);
    await visit(returned.id, -3, 4);
    await visit(returned.id, 6, null); // khám lại sau ngày hẹn tái khám
    await visit(ok.id, -3, 4);
    expect((await call()).body.items.map((item: { patientName: string }) => item.patientName)).toEqual(["Còn hẹn"]);
  });

  it("đã có lịch hẹn (đã đặt hoặc đã đến) đúng ngày đó thì không hiện nữa; lịch hủy hoặc ngày khác thì vẫn hiện", async () => {
    const booked = await patient("Đã đặt"); const cancelled = await patient("Lịch đã hủy"); const otherDay = await patient("Lịch ngày khác");
    for (const p of [booked, cancelled, otherDay]) await visit(p.id, -3, 4);
    const at = (offset: number) => new Date(`${addDays(today(), offset)}T03:00:00Z`); // 10:00 giờ phòng khám
    await prisma.appointment.create({ data: { appointmentCode: "LH-1", patientId: booked.id, scheduledAt: at(4), createdBy: doctorId } });
    await prisma.appointment.create({ data: { appointmentCode: "LH-2", patientId: cancelled.id, scheduledAt: at(4), createdBy: doctorId, status: "CANCELLED" } });
    await prisma.appointment.create({ data: { appointmentCode: "LH-3", patientId: otherDay.id, scheduledAt: at(5), createdBy: doctorId } });
    expect((await call()).body.items.map((item: { patientName: string }) => item.patientName).sort()).toEqual(["Lịch ngày khác", "Lịch đã hủy"].sort());
  });

  it("một bệnh nhân nhiều phiếu cùng hẹn một ngày chỉ hiện một dòng", async () => {
    const p = await patient("Trùng");
    await visit(p.id, -9, 7);
    await visit(p.id, -3, 7);
    expect((await call()).body.items).toHaveLength(1);
  });

  it("từ chối số ngày không hợp lệ; chưa đăng nhập trả 401", async () => {
    for (const days of ["0", "91", "abc", "1.5"]) expect((await call(`?days=${days}`)).status).toBe(400);
    mockedDoctor.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });
});

describe("nhắc tái khám (cần nhắc hôm nay, quá hạn)", () => {
  const reminders = async () => { const response = await remindersRoute(new Request("http://localhost/api/reminders/revisits")); return response.json() as Promise<{ dueToday: Array<{ patientName: string }>; overdue: Array<{ patientName: string; overdueDays: number }> }>; };

  it("quay lại khám đúng ngày hẹn thì không còn quá hạn; bỏ bệnh nhân ngưng hoạt động; nhiều phiếu cùng ngày hẹn chỉ một dòng", async () => {
    const sameDay = await patient("Đúng ngày"); const inactive = await patient("Ngưng", false); const twice = await patient("Hai phiếu"); const late = await patient("Quá hạn"); const due = await patient("Sắp tới");
    await visit(sameDay.id, -10, -3);
    await visit(sameDay.id, -3, null); // quay lại đúng ngày hẹn
    await visit(inactive.id, -10, -3);
    await visit(twice.id, -12, -2);
    await visit(twice.id, -9, -2);
    await visit(late.id, -10, -4);
    await visit(due.id, -5, 2); // ngày nhắc = hẹn - 2 ngày = hôm nay
    const body = await reminders();
    expect(body.overdue.map((item) => [item.patientName, item.overdueDays])).toEqual([["Quá hạn", 4], ["Hai phiếu", 2]]);
    expect(body.dueToday.map((item) => item.patientName)).toEqual(["Sắp tới"]);
  });

  it("D64: cần nhắc từ hẹn trừ 2 tới hết ngày hẹn; đã đặt lịch hẹn mới thì không nhắc nữa", async () => {
    const d0 = await patient("Hẹn hôm nay"); const d1 = await patient("Hẹn mai"); const d3 = await patient("Hẹn ba ngày nữa"); const rebooked = await patient("Đã hẹn lại"); const lateRebooked = await patient("Quá hạn đã hẹn lại");
    await visit(d0.id, -7, 0); await visit(d1.id, -7, 1); await visit(d3.id, -7, 3); await visit(rebooked.id, -7, 1); await visit(lateRebooked.id, -10, -2);
    const at = (offset: number) => new Date(`${addDays(today(), offset)}T03:00:00Z`);
    await prisma.appointment.create({ data: { appointmentCode: "LH-R1", patientId: rebooked.id, scheduledAt: at(1), createdBy: doctorId } });
    await prisma.appointment.create({ data: { appointmentCode: "LH-R2", patientId: lateRebooked.id, scheduledAt: at(5), createdBy: doctorId } });
    const body = await reminders();
    expect(body.dueToday.map((item) => item.patientName).sort()).toEqual(["Hẹn hôm nay", "Hẹn mai"].sort());
    expect(body.overdue).toEqual([]);
  });
});
