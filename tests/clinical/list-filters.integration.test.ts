import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as patientsRoute } from "@/app/api/clinical/patients/route";
import { GET as visitsRoute } from "@/app/api/clinical/visits/route";
import { GET as appointmentsRoute } from "@/app/api/clinical/appointments/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { hashPassword } from "@/server/auth/domain/password";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "doctor", displayName: "Bác sĩ", passwordHash: await hashPassword("your-password-12+") } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const get = async (route: (request: Request) => Promise<Response>, query: string) => { const response = await route(new Request(`http://localhost/x?${query}`)); return { status: response.status, body: await response.json() }; };
const addDays = (days: number) => { const d = dateOnlyToDate(clinicToday()); d.setUTCDate(d.getUTCDate() + days); return d; };

describe("bộ lọc danh sách bệnh nhân", () => {
  beforeEach(async () => {
    await prisma.patient.create({ data: { patientCode: "BN001", fullName: "An", gender: "MALE", phoneRaw: "0901000001", phoneNormalized: "0901000001" } });
    await prisma.patient.create({ data: { patientCode: "BN002", fullName: "Bình", gender: "FEMALE" } });
    await prisma.patient.create({ data: { patientCode: "BN003", fullName: "Chi", gender: "FEMALE", phoneRaw: "0901000003", phoneNormalized: "0901000003" } });
    await prisma.patient.create({ data: { patientCode: "BN004", fullName: "Dũng", gender: "OTHER" } });
  });
  const names = (body: { items: { fullName: string }[] }) => body.items.map((item) => item.fullName).sort();

  it("sắp xếp theo cột, SĐT trống xếp cuối, sort sai bị từ chối", async () => {
    const order = (body: { items: { fullName: string }[] }) => body.items.map((item) => item.fullName);
    expect(order((await get(patientsRoute, "sort=fullName&dir=desc")).body)).toEqual(["Dũng", "Chi", "Bình", "An"]);
    expect(order((await get(patientsRoute, "sort=patientCode&dir=asc")).body)).toEqual(["An", "Bình", "Chi", "Dũng"]);
    const phone = order((await get(patientsRoute, "sort=phoneRaw&dir=desc")).body);
    expect(phone.slice(0, 2)).toEqual(["Chi", "An"]);
    expect((await get(patientsRoute, "sort=password")).status).toBe(400);
  });

  it("lọc giới tính: cùng nhóm là HOẶC", async () => {
    expect(names((await get(patientsRoute, "gender=Nữ")).body)).toEqual(["Bình", "Chi"]);
    expect(names((await get(patientsRoute, `gender=${encodeURIComponent("Nam,Khác")}`)).body)).toEqual(["An", "Dũng"]);
  });
  it("lọc có/chưa có SĐT; chọn cả hai thì không lọc", async () => {
    expect(names((await get(patientsRoute, "phone=has")).body)).toEqual(["An", "Chi"]);
    expect(names((await get(patientsRoute, "phone=none")).body)).toEqual(["Bình", "Dũng"]);
    expect(names((await get(patientsRoute, "phone=has,none")).body)).toHaveLength(4);
  });
  it("khác nhóm là VÀ, kết hợp được với từ khóa; tổng số và phân trang tính trên kết quả đã lọc", async () => {
    const { body } = await get(patientsRoute, "gender=Nữ&phone=has");
    expect(names(body)).toEqual(["Chi"]);
    expect(body.total).toBe(1);
    expect(names((await get(patientsRoute, "gender=Nữ&search=bình")).body)).toEqual(["Bình"]);
  });
  it("giá trị lọc lạ bị từ chối", async () => {
    expect((await get(patientsRoute, "gender=Robot")).status).toBe(400);
    expect((await get(patientsRoute, "phone=maybe")).status).toBe(400);
  });
});

describe("bộ lọc danh sách phiếu khám", () => {
  beforeEach(async () => {
    const patient = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "An" } });
    const make = (code: string, daysAgo: number, status: "DRAFT" | "CONFIRMED" | "CANCELLED", revisit: number | null) => prisma.visit.create({ data: { visitCode: code, patientId: patient.id, createdBy: doctorId, status, visitDate: addDays(-daysAgo), revisitDate: revisit === null ? null : addDays(revisit), prescription: { create: { status: "DRAFT", totalAmount: 0 } } } });
    await make("PK-A", 0, "DRAFT", null);
    await make("PK-B", 3, "CONFIRMED", 10);
    await make("PK-C", 20, "CONFIRMED", null);
    await make("PK-D", 60, "CANCELLED", null);
    await make("PK-E", 2, "CANCELLED", 5); // đã hủy nhưng còn ngày hẹn: không phải lịch tái khám hợp lệ
    await make("PK-F", -3, "DRAFT", null); // ngày khám ở tương lai: không thuộc "hôm nay" hay "N ngày qua"
  });
  const codes = (body: { items: { visitCode: string }[] }) => body.items.map((item) => item.visitCode).sort();

  it("lọc trạng thái (HOẶC trong nhóm)", async () => {
    expect(codes((await get(visitsRoute, "status=CONFIRMED")).body)).toEqual(["PK-B", "PK-C"]);
    expect(codes((await get(visitsRoute, "status=DRAFT,CANCELLED")).body)).toEqual(["PK-A", "PK-D", "PK-E", "PK-F"]);
  });
  it("lọc khoảng thời gian theo ngày khám tính từ hôm nay giờ phòng khám", async () => {
    expect(codes((await get(visitsRoute, "period=today")).body)).toEqual(["PK-A"]);
    expect(codes((await get(visitsRoute, "period=7d")).body)).toEqual(["PK-A", "PK-B", "PK-E"]);
    expect(codes((await get(visitsRoute, "period=30d")).body)).toEqual(["PK-A", "PK-B", "PK-C", "PK-E"]);
  });
  it("lọc có hẹn tái khám, kết hợp nhóm theo VÀ", async () => {
    expect(codes((await get(visitsRoute, "revisit=has")).body)).toEqual(["PK-B"]);
    expect(codes((await get(visitsRoute, "revisit=has&status=CANCELLED")).body)).toEqual([]);
    expect(codes((await get(visitsRoute, "status=CONFIRMED&period=7d")).body)).toEqual(["PK-B"]);
    expect((await get(visitsRoute, "status=CONFIRMED&period=7d")).body.total).toBe(1);
  });
  it("giá trị lọc lạ bị từ chối", async () => {
    expect((await get(visitsRoute, "status=DONE")).status).toBe(400);
    expect((await get(visitsRoute, "period=1y")).status).toBe(400);
  });
});

describe("tìm kiếm và lọc lịch hẹn", () => {
  it("tìm theo tên, mã hồ sơ, SĐT, mã lịch hẹn; lọc nhiều trạng thái", async () => {
    const a = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "Nguyễn An", phoneRaw: "0901234567" } });
    const b = await prisma.patient.create({ data: { patientCode: "BN002", fullName: "Trần Bình" } });
    const at = new Date("2030-01-10T03:00:00Z");
    await prisma.appointment.create({ data: { appointmentCode: "LH-1", patientId: a.id, scheduledAt: at, createdBy: doctorId } });
    await prisma.appointment.create({ data: { appointmentCode: "LH-2", patientId: b.id, scheduledAt: at, createdBy: doctorId, status: "CANCELLED" } });
    const range = `from=${encodeURIComponent("2030-01-01T00:00:00Z")}&to=${encodeURIComponent("2030-02-01T00:00:00Z")}`;
    const codes = (body: { items: { appointmentCode: string }[] }) => body.items.map((item) => item.appointmentCode);
    expect(codes((await get(appointmentsRoute, `${range}&search=nguyễn`)).body)).toEqual(["LH-1"]);
    expect(codes((await get(appointmentsRoute, `${range}&search=BN002`)).body)).toEqual(["LH-2"]);
    expect(codes((await get(appointmentsRoute, `${range}&search=0901234`)).body)).toEqual(["LH-1"]);
    expect(codes((await get(appointmentsRoute, `${range}&search=LH-2`)).body)).toEqual(["LH-2"]);
    expect(codes((await get(appointmentsRoute, `${range}&status=BOOKED,CANCELLED`)).body).sort()).toEqual(["LH-1", "LH-2"]);
    expect(codes((await get(appointmentsRoute, `${range}&status=CANCELLED`)).body)).toEqual(["LH-2"]);
    expect((await get(appointmentsRoute, `${range}&status=GONE`)).status).toBe(400);
  });
});
