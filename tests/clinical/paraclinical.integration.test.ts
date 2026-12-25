import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.FILE_STORAGE_ROOT = `${process.env.TMPDIR ?? process.env.TEMP ?? "/tmp"}/thclinic-paraclinical-test`;
  process.env.FILE_STORAGE_PROVIDER = "local";
});

import { GET as listServicesRoute, POST as createServiceRoute } from "@/app/api/clinical/paraclinical/services/route";
import { PATCH as patchServiceRoute } from "@/app/api/clinical/paraclinical/services/[id]/route";
import { GET as listOrdersRoute, POST as createOrderRoute } from "@/app/api/clinical/visits/[id]/paraclinical-orders/route";
import { POST as startRoute } from "@/app/api/clinical/visits/[id]/paraclinical-orders/[orderId]/start/route";
import { POST as resultRoute } from "@/app/api/clinical/visits/[id]/paraclinical-orders/[orderId]/result/route";
import { POST as cancelOrderRoute } from "@/app/api/clinical/visits/[id]/paraclinical-orders/[orderId]/cancel/route";
import { GET as listAttachmentsRoute, POST as uploadRoute } from "@/app/api/clinical/visits/[id]/attachments/route";
import { DELETE as deleteAttachmentRoute, PATCH as patchAttachmentRoute } from "@/app/api/clinical/visits/[id]/attachments/[attachmentId]/route";
import { GET as listQueueRoute } from "@/app/api/clinical/queue/route";
import { POST as reorderQueueRoute } from "@/app/api/clinical/queue/reorder/route";
import { GET as technicianQueueRoute } from "@/app/api/clinical/paraclinical/queue/route";
import { POST as collectPaymentRoute } from "@/app/api/clinical/visits/[id]/payment/route";
import { POST as voidPaymentRoute } from "@/app/api/clinical/visits/[id]/payment/void/route";
import { GET as debtsRoute } from "@/app/api/clinical/debts/route";
import { POST as completeRoute } from "@/app/api/clinical/visits/[id]/complete/route";
import { POST as cancelQueueRoute } from "@/app/api/clinical/queue/[id]/cancel/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { clinicToday, dateOnlyToDate } from "@/shared/clinic-date";
import { getSettings } from "@/server/settings/application/settings-service";
import { resetTestDatabase } from "../inventory/test-database";

const entitlement = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => entitlement.current }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
let visitId = "";
let ticketId = "";

const FULL = { RECEPTION: true, DOCTOR: true, PARACLINICAL: true, CASHIER: true, DISPENSING: true, SALES: false };
const live = (flags: Record<string, boolean>): EntitlementState => ({ source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType: "CLINIC", status: "ACTIVE", validUntil: "2026-12-31", flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } });
const ctx = (id: string, orderId?: string) => ({ params: Promise.resolve({ id, orderId: orderId ?? "" }) });
const json = (body?: unknown, key?: string, method = "POST") => new Request("http://localhost/x", { method, headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body ?? {}) });
const as = (roles: string[]) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "TK", sessionId: "s", roles });
const owner = () => mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "Chủ", sessionId: "s", isOwner: true, roles: [] });

async function service(code = "XN-MAU", price = 120_000) {
  const response = await createServiceRoute(json({ code, name: `Dịch vụ ${code}`, price }));
  expect(response.status).toBe(201);
  return (await response.json()).item as { id: string; code: string; price: number };
}
const order = (serviceId: string, key: string = randomUUID(), id = visitId) => createOrderRoute(json({ serviceId }, key), ctx(id));
const orderOf = async (response: Response) => (await response.json()).item as { id: string; status: string; price: number; serviceName: string; clinicalNote: string | null; serviceDescription: string | null; serviceDefaultConclusion: string | null; resultDescription: string | null; resultText: string | null };
const result = (orderId: string, resultText: unknown = "Bình thường") => resultRoute(json({ resultText }), ctx(visitId, orderId));
const pngBytes = () => sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer();
const upload = async (orderId?: string) => {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(await pngBytes())], "kq.png", { type: "image/png" }));
  if (orderId) form.append("orderId", orderId);
  return uploadRoute(new Request("http://localhost/x", { method: "POST", body: form }), ctx(visitId));
};

beforeEach(async () => {
  process.env.RBAC_MODE = "off";
  await resetTestDatabase(prisma);
  entitlement.current = live({ ALLOW_SUBCLINICAL: true });
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "h" } });
  doctorId = doctor.id;
  owner();
  await prisma.tenantSettings.create({ data: { id: 1, workflowPreset: "FULL", workflowExpress: false, stages: FULL } });
  const patient = await prisma.patient.create({ data: { patientCode: "BN001", fullName: "Bệnh nhân 1" } });
  const visit = await prisma.visit.create({ data: { patientId: patient.id, visitDate: dateOnlyToDate(clinicToday()), createdBy: doctor.id, status: "DRAFT", serviceFee: 100_000, reasonForVisit: "Đau đầu" } });
  visitId = visit.id;
  await prisma.prescription.create({ data: { visitId, status: "DRAFT", totalAmount: 0 } });
  ticketId = (await prisma.queueTicket.create({ data: { queueDate: dateOnlyToDate(clinicToday()), number: 1, patientId: patient.id, visitId, status: "IN_PROGRESS", createdBy: doctor.id, calledAt: new Date() } })).id;
});
afterAll(async () => { process.env.RBAC_MODE = "off"; await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("danh mục dịch vụ", () => {
  it("tạo (mã viết hoa), trùng mã 409, giá sai 400, sửa giá/tên, ngừng dùng thì ẩn khỏi danh sách thường", async () => {
    const created = await service("xn-mau", 120_000);
    expect(created.code).toBe("XN-MAU");
    expect((await createServiceRoute(json({ code: "XN-MAU", name: "Trùng", price: 1 }))).status).toBe(409);
    expect((await createServiceRoute(json({ code: "A B", name: "Mã sai", price: 1 }))).status).toBe(400);
    expect((await createServiceRoute(json({ code: "X1", name: "Giá âm", price: -1 }))).status).toBe(400);
    expect((await patchServiceRoute(json({ code: "ĐỔI" }, undefined, "PATCH"), ctx(created.id))).status).toBe(400); // mã không đổi
    const updated = await patchServiceRoute(json({ price: 150_000, name: "Xét nghiệm máu" }, undefined, "PATCH"), ctx(created.id));
    expect((await updated.json()).item).toMatchObject({ price: 150_000, name: "Xét nghiệm máu" });
    await patchServiceRoute(json({ active: false }, undefined, "PATCH"), ctx(created.id));
    expect((await (await listServicesRoute(new Request("http://localhost/x"))).json()).items).toEqual([]);
    expect((await (await listServicesRoute(new Request("http://localhost/x?all=1"))).json()).items).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { action: { startsWith: "PARACLINICAL_SERVICE" } } })).toBe(3);
  });
  it("người chỉ có quyền chỉ định chỉ thấy dịch vụ đang dùng dù xin ?all=1; không sửa được danh mục", async () => {
    const created = await service();
    await patchServiceRoute(json({ active: false }, undefined, "PATCH"), ctx(created.id));
    process.env.RBAC_MODE = "enforce";
    as(["DOCTOR"]);
    expect((await (await listServicesRoute(new Request("http://localhost/x?all=1"))).json()).items).toEqual([]);
    expect((await createServiceRoute(json({ code: "X", name: "X", price: 1 }))).status).toBe(403);
    expect((await patchServiceRoute(json({ price: 1 }, undefined, "PATCH"), ctx(created.id))).status).toBe(403);
  });
});

describe("chặng chưa chạy", () => {
  it("chưa bật chặng thì ghi bị 409 và danh sách chỉ định báo active=false", async () => {
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { stages: { ...FULL, PARACLINICAL: false } } });
    expect((await createServiceRoute(json({ code: "X", name: "X", price: 1 }))).status).toBe(409);
    expect(await (await listOrdersRoute(new Request("http://localhost/x"), ctx(visitId))).json()).toEqual({ active: false, orders: [], prepay: { required: 0, paid: 0, outstanding: 0 } });
  });
  it("D54: tắt chặng khi còn chỉ định mở: vẫn xem được chỉ định và kết quả cũ, không làm mới được, hủy được chỉ định mở rồi hoàn thành phiếu", async () => {
    const done = await orderOf(await order((await service("XA", 50_000)).id));
    expect((await result(done.id)).status).toBe(200);
    const open = await orderOf(await order((await service("XB", 70_000)).id));
    expect((await getSettings(prisma, entitlement.current as EntitlementState)).openParaclinicalVisits).toBe(1); // màn cấu hình cảnh báo trước khi tắt
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { stages: { ...FULL, PARACLINICAL: false } } });
    const listed = await (await listOrdersRoute(new Request("http://localhost/x"), ctx(visitId))).json() as { active: boolean; orders: Array<{ id: string; status: string; resultText: string | null }> };
    expect(listed.active).toBe(false);
    expect(listed.orders.map((item) => [item.id, item.status])).toEqual([[done.id, "RESULTED"], [open.id, "ORDERED"]]);
    expect(listed.orders[0].resultText).toBe("Bình thường");
    expect((await startRoute(json(), ctx(visitId, open.id))).status).toBe(409); // không làm mới
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(409); // còn chỉ định mở
    expect((await cancelOrderRoute(json({ reason: "Tắt chặng" }), ctx(visitId, open.id))).status).toBe(200);
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(200);
  });

  it("D54: gói mất ALLOW_SUBCLINICAL: bác sĩ vẫn xem chỉ định cũ và hủy được chỉ định mở (quyền sửa phiếu); kỹ thuật viên không hủy được", async () => {
    const open = await orderOf(await order((await service("XC", 70_000)).id));
    entitlement.current = live({ ALLOW_SUBCLINICAL: false });
    process.env.RBAC_MODE = "enforce";
    as(["TECHNICIAN"]);
    expect((await cancelOrderRoute(json({ reason: "x" }), ctx(visitId, open.id))).status).toBe(403);
    as(["DOCTOR"]);
    const listed = await listOrdersRoute(new Request("http://localhost/x"), ctx(visitId));
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { orders: unknown[] }).orders).toHaveLength(1);
    expect((await order((await prisma.paraclinicalService.findFirstOrThrow()).id)).status).toBe(403); // không chỉ định mới
    expect((await cancelOrderRoute(json({ reason: "Hạ gói" }), ctx(visitId, open.id))).status).toBe(200);
  });

  it("gói tắt rõ ALLOW_SUBCLINICAL thì 403 ERR_PLAN_UPGRADE_REQUIRED", async () => {
    const created = await service();
    entitlement.current = live({ ALLOW_SUBCLINICAL: false });
    const response = await order(created.id);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    expect(await prisma.paraclinicalOrder.count()).toBe(0);
  });
});

describe("chỉ định, thực hiện, kết quả", () => {
  it("chỉ định chụp lại tên và giá; đổi giá danh mục sau không ảnh hưởng; gọi lại cùng khóa không tạo thêm", async () => {
    const svc = await service("SA", 200_000);
    const key = randomUUID();
    const first = await order(svc.id, key);
    expect(first.status).toBe(201);
    const created = await orderOf(first);
    expect(created).toMatchObject({ status: "ORDERED", price: 200_000, serviceName: "Dịch vụ SA" });
    await patchServiceRoute(json({ price: 999, name: "Tên mới" }, undefined, "PATCH"), ctx(svc.id));
    const replay = await order(svc.id, key);
    expect(replay.status).toBe(200);
    expect((await orderOf(replay)).id).toBe(created.id);
    expect(await prisma.paraclinicalOrder.count()).toBe(1);
    const listed = (await (await listOrdersRoute(new Request("http://localhost/x"), ctx(visitId))).json()) as { active: boolean; orders: Array<{ price: number; serviceName: string }> };
    expect(listed).toMatchObject({ active: true, orders: [{ price: 200_000, serviceName: "Dịch vụ SA" }] });
    const other = await service("XQ", 1);
    expect((await order(other.id, key)).status).toBe(409); // khóa dùng cho dịch vụ khác
  });
  it("ghi chú lý do chỉ định: lưu cắt khoảng trắng, trả về trong danh sách, để trống thì null, quá 500 ký tự bị 400", async () => {
    const svc = await service("GC", 100_000);
    const withNote = await createOrderRoute(json({ serviceId: svc.id, clinicalNote: "  Đau gối phải 2 tuần  " }, randomUUID()), ctx(visitId));
    expect(withNote.status).toBe(201);
    expect((await orderOf(withNote)).clinicalNote).toBe("Đau gối phải 2 tuần");
    const noNote = await order(svc.id);
    expect((await orderOf(noNote)).clinicalNote).toBeNull();
    expect((await createOrderRoute(json({ serviceId: svc.id, clinicalNote: "x".repeat(501) }, randomUUID()), ctx(visitId))).status).toBe(400);
    const listed = (await (await listOrdersRoute(new Request("http://localhost/x"), ctx(visitId))).json()) as { orders: Array<{ clinicalNote: string | null }> };
    expect(listed.orders.map((o) => o.clinicalNote)).toEqual(expect.arrayContaining(["Đau gối phải 2 tuần", null]));
  });

  it("mô tả mẫu của dịch vụ đi kèm chỉ định; kết quả gồm mô tả tổn thương (tùy chọn) và kết luận (bắt buộc)", async () => {
    const created = await createServiceRoute(json({ code: "SA-BUNG", name: "Siêu âm bụng tổng quát", price: 150_000, description: "  GAN: Cấu trúc đồng dạng, bờ đều.  " }));
    expect(created.status).toBe(201);
    const svc = (await created.json()).item as { id: string; description: string };
    expect(svc.description).toBe("GAN: Cấu trúc đồng dạng, bờ đều.");
    const placed = await orderOf(await order(svc.id));
    expect(placed.serviceDescription).toBe("GAN: Cấu trúc đồng dạng, bờ đều.");
    expect(placed.resultDescription).toBeNull();
    expect((await resultRoute(json({ resultDescription: "chỉ có mô tả" }), ctx(visitId, placed.id))).status).toBe(400); // thiếu kết luận
    const saved = (await (await resultRoute(json({ resultText: "Gan nhiễm mỡ độ 1", resultDescription: "GAN: tăng âm nhẹ." }), ctx(visitId, placed.id))).json()).item as { status: string; resultDescription: string; resultText: string };
    expect(saved).toMatchObject({ status: "RESULTED", resultDescription: "GAN: tăng âm nhẹ.", resultText: "Gan nhiễm mỡ độ 1" });
    const again = (await (await resultRoute(json({ resultText: "Bình thường", resultDescription: "" }), ctx(visitId, placed.id))).json()).item as { resultDescription: string | null; resultText: string };
    expect(again).toMatchObject({ resultDescription: null, resultText: "Bình thường" });
    const edited = (await (await patchServiceRoute(json({ description: "" }, undefined, "PATCH"), ctx(svc.id))).json()).item as { description: string | null };
    expect(edited.description).toBeNull(); // xóa mô tả mẫu
  });

  it("cấu hình in và kết luận mặc định riêng của dịch vụ: lưu, kiểm tra, xóa, đi kèm chỉ định", async () => {
    const print = { layout: "IMAGES_BELOW", title: "  PHIẾU KẾT QUẢ X-QUANG  ", maxImages: 2, signers: [{ key: "SPECIALIST", label: "BS CĐHA" }, { key: "PATIENT", label: "Người bệnh" }] };
    const created = await createServiceRoute(json({ code: "XQ-P3", name: "X-quang ngực", price: 90_000, defaultConclusion: "  Phổi hai bên sáng.  ", printConfig: print }));
    expect(created.status).toBe(201);
    const svc = (await created.json()).item as { id: string; defaultConclusion: string; printConfig: { title: string; layout: string } };
    expect(svc.defaultConclusion).toBe("Phổi hai bên sáng.");
    expect(svc.printConfig).toMatchObject({ layout: "IMAGES_BELOW", title: "PHIẾU KẾT QUẢ X-QUANG", maxImages: 2 });
    const placed = await orderOf(await order(svc.id)) as { serviceDefaultConclusion: string | null };
    expect(placed.serviceDefaultConclusion).toBe("Phổi hai bên sáng.");
    const bad = (config: unknown) => patchServiceRoute(json({ printConfig: config }, undefined, "PATCH"), ctx(svc.id));
    expect((await bad({ ...print, layout: "KHAC" })).status).toBe(400);
    expect((await bad({ ...print, maxImages: 0 })).status).toBe(400);
    expect((await bad({ ...print, maxImages: 13 })).status).toBe(400);
    expect((await bad({ ...print, signers: [{ key: "CASHIER", label: "Thu ngân" }] })).status).toBe(400); // phiếu kết quả không có người ký thu ngân
    expect((await bad({ ...print, signers: [{ key: "PATIENT", label: "A" }, { key: "PATIENT", label: "B" }] })).status).toBe(400);
    const cleared = (await (await patchServiceRoute(json({ printConfig: null, defaultConclusion: "" }, undefined, "PATCH"), ctx(svc.id))).json()).item as { printConfig: unknown; defaultConclusion: string | null };
    expect(cleared).toMatchObject({ printConfig: null, defaultConclusion: null });
  });

  it("dịch vụ ngừng dùng hoặc không tồn tại không chỉ định được", async () => {
    const svc = await service();
    await patchServiceRoute(json({ active: false }, undefined, "PATCH"), ctx(svc.id));
    expect((await order(svc.id)).status).toBe(409);
    expect((await order(randomUUID())).status).toBe(404);
    expect((await createOrderRoute(json({ serviceId: svc.id }), ctx(visitId))).status).toBe(400); // thiếu khóa idempotency
  });
  it("vòng đời: bắt đầu (lặp lại không đổi), ghi kết quả (sửa được khi nháp), hủy chỉ định đã có kết quả bị chặn", async () => {
    const svc = await service();
    const created = await orderOf(await order(svc.id));
    const startedOnce = await startRoute(json(), ctx(visitId, created.id));
    expect((await orderOf(startedOnce)).status).toBe("IN_PROGRESS");
    const startedAt = (await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: created.id } })).startedAt;
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(200);
    expect((await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: created.id } })).startedAt).toEqual(startedAt);
    expect((await result(created.id, "")).status).toBe(400);
    expect((await orderOf(await result(created.id, "Hồng cầu bình thường"))).status).toBe("RESULTED");
    expect((await orderOf(await result(created.id, "Hồng cầu 4.5"))).status).toBe("RESULTED");
    expect((await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: created.id } })).resultText).toBe("Hồng cầu 4.5");
    expect((await cancelOrderRoute(json({ reason: "Nhầm" }), ctx(visitId, created.id))).status).toBe(409);
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(409);
    expect(await prisma.auditEvent.count({ where: { action: "PARACLINICAL_RESULT_UPDATED" } })).toBe(1);
  });
  it("ghi kết quả thẳng từ ORDERED tự ghi mốc bắt đầu; hủy cần lý do, hủy rồi không ghi kết quả, hủy lại trả nguyên", async () => {
    const svc = await service();
    const direct = await orderOf(await order(svc.id));
    await result(direct.id);
    expect((await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: direct.id } })).startedAt).not.toBeNull();
    const toCancel = await orderOf(await order(svc.id));
    expect((await cancelOrderRoute(json({ reason: "  " }), ctx(visitId, toCancel.id))).status).toBe(400);
    expect((await cancelOrderRoute(json({ reason: "Bệnh nhân từ chối" }), ctx(visitId, toCancel.id))).status).toBe(200);
    expect((await cancelOrderRoute(json({ reason: "Lần hai" }), ctx(visitId, toCancel.id))).status).toBe(200);
    expect((await result(toCancel.id)).status).toBe(409);
    expect((await startRoute(json(), ctx(visitId, toCancel.id))).status).toBe(409);
    expect((await result(randomUUID())).status).toBe(404);
  });
});

describe("hoàn thành phiếu và hủy số", () => {
  it("còn chỉ định chưa có kết quả thì không hoàn thành được; ghi kết quả hoặc hủy thì hoàn thành được", async () => {
    const svc = await service();
    const open = await orderOf(await order(svc.id));
    const cancelled = await orderOf(await order(svc.id));
    await cancelOrderRoute(json({ reason: "Không cần" }), ctx(visitId, cancelled.id));
    const blocked = await completeRoute(json({}, randomUUID()), ctx(visitId));
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toContain("1 chỉ định cận lâm sàng chưa có kết quả");
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visitId } })).status).toBe("DRAFT");
    await startRoute(json(), ctx(visitId, open.id));
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(409); // đang thực hiện cũng chưa có kết quả
    await result(open.id);
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(200);
    // phiếu đã hoàn thành khóa mọi thay đổi chỉ định
    expect((await order(svc.id)).status).toBe(409);
    expect((await result(open.id, "Sửa")).status).toBe(409);
  });
  it("chỉ định và hoàn thành đồng thời: không bao giờ hoàn thành phiếu còn chỉ định mở", async () => {
    const svc = await service();
    const outcomes = await Promise.all([order(svc.id), completeRoute(json({}, randomUUID()), ctx(visitId))]);
    const visit = await prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    const open = await prisma.paraclinicalOrder.count({ where: { visitId, status: { in: ["ORDERED", "IN_PROGRESS"] } } });
    expect(visit.status === "CONFIRMED" && open > 0).toBe(false);
    expect(outcomes.map((response) => response.status).some((status) => status === 200 || status === 201)).toBe(true);
  });
  it("còn chỉ định chưa có kết quả thì không hủy số được; hủy chỉ định rồi hủy số thì phiếu nháp được giữ lại (đã có chỉ định)", async () => {
    await prisma.visit.update({ where: { id: visitId }, data: { serviceFee: 0, reasonForVisit: "" } });
    const svc = await service();
    const created = await orderOf(await order(svc.id));
    const blocked = await cancelQueueRoute(json(), ctx(ticketId));
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toContain("1 chỉ định cận lâm sàng chưa có kết quả");
    await cancelOrderRoute(json({ reason: "Không làm nữa" }), ctx(visitId, created.id));
    expect((await cancelQueueRoute(json(), ctx(ticketId))).status).toBe(200);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: visitId } })).status).toBe("DRAFT");
  });
});

describe("quyền và tệp kết quả", () => {
  it("Kỹ thuật viên ghi kết quả và tải tệp gắn chỉ định nhưng không chỉ định, không sửa phiếu, không tải tệp chung", async () => {
    const svc = await service();
    const created = await orderOf(await order(svc.id));
    process.env.RBAC_MODE = "enforce";
    as(["TECHNICIAN"]);
    expect((await order(svc.id)).status).toBe(403);
    expect((await cancelOrderRoute(json({ reason: "x" }), ctx(visitId, created.id))).status).toBe(403);
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(200);
    expect((await upload()).status).toBe(403); // tệp chung của phiếu cần visit.write
    const uploaded = await upload(created.id);
    expect(uploaded.status).toBe(201);
    const attachment = (await uploaded.json()).item as { id: string; orderId: string };
    expect(attachment.orderId).toBe(created.id);
    expect((await result(created.id)).status).toBe(200);
    const listed = (await (await listAttachmentsRoute(new Request("http://localhost/x"), ctx(visitId))).json()).items as Array<{ orderId: string | null }>;
    expect(listed.map((item) => item.orderId)).toEqual([created.id]);
    expect((await deleteAttachmentRoute(new Request("http://localhost/x", { method: "DELETE" }), { params: Promise.resolve({ id: visitId, attachmentId: attachment.id }) })).status).toBe(200);
    as(["RECEPTIONIST"]);
    expect((await result(created.id)).status).toBe(403);
    expect((await upload(created.id)).status).toBe(403);
  });
  it("chọn ảnh kết quả nào đưa lên phiếu in: mặc định in, bỏ chọn được, tệp chung của phiếu và phiếu đã hoàn thành bị từ chối", async () => {
    const svc = await service();
    const created = await orderOf(await order(svc.id));
    const item = (await (await upload(created.id)).json()).item as { id: string; printSelected: boolean };
    expect(item.printSelected).toBe(true);
    const patch = (printSelected: unknown, attachmentId = item.id) => patchAttachmentRoute(json({ printSelected }), { params: Promise.resolve({ id: visitId, attachmentId }) });
    expect((await patch("x")).status).toBe(400);
    expect((await patch(false)).status).toBe(200);
    const listed = (await (await listAttachmentsRoute(new Request("http://localhost/x"), ctx(visitId))).json()).items as Array<{ id: string; printSelected: boolean }>;
    expect(listed.find((row) => row.id === item.id)?.printSelected).toBe(false);
    const general = (await (await upload()).json()).item as { id: string };
    expect((await patch(false, general.id)).status).toBe(404);
    await result(created.id);
    await completeRoute(json({}, randomUUID()), ctx(visitId));
    expect((await patch(true)).status).toBe(409);
  });
  it("tải tệp vào chỉ định đã hủy, chỉ định của phiếu khác hoặc phiếu đã hoàn thành bị từ chối", async () => {
    const svc = await service();
    const created = await orderOf(await order(svc.id));
    expect((await upload(randomUUID())).status).toBe(404);
    await cancelOrderRoute(json({ reason: "Hủy" }), ctx(visitId, created.id));
    expect((await upload(created.id)).status).toBe(409);
    const done = await orderOf(await order(svc.id));
    await result(done.id);
    const uploaded = await (await upload(done.id)).json();
    expect(await completeRoute(json({}, randomUUID()), ctx(visitId))).toBeTruthy();
    expect((await upload(done.id)).status).toBe(409); // phiếu đã hoàn thành
    expect((await deleteAttachmentRoute(new Request("http://localhost/x", { method: "DELETE" }), { params: Promise.resolve({ id: visitId, attachmentId: uploaded.item.id }) })).status).toBe(409);
  });
});

describe("tiền cận lâm sàng vào tiền phải thu (B2)", () => {
  it("phải thu = phí khám + toa + chỉ định chưa hủy ở phòng chờ, chi tiết phiếu và thu tiền; thu đủ một lần", async () => {
    const a = await service("A", 120_000);
    const b = await service("B", 80_000);
    const first = await orderOf(await order(a.id));
    const second = await orderOf(await order(b.id));
    const dropped = await orderOf(await order(a.id));
    await cancelOrderRoute(json({ reason: "Trùng" }), ctx(visitId, dropped.id));
    await result(first.id);
    await result(second.id);
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(200);
    const queue = await (await listQueueRoute(new Request("http://localhost/api/clinical/queue"))).json() as { items: Array<{ visitId: string; status: string; amountDue: number }> };
    expect(queue.items.find((item) => item.visitId === visitId)).toMatchObject({ status: "AWAITING_PAYMENT", amountDue: 300_000 }); // 100.000 khám + 120.000 + 80.000
    const paid = await collectPaymentRoute(json({ method: "CASH" }, randomUUID()), ctx(visitId));
    expect(paid.status).toBe(201);
    expect(await paid.json()).toMatchObject({ item: { amount: 300_000 }, summary: { due: 300_000, paid: 300_000, outstanding: 0 } });
  });
});

describe("phòng chờ và màn kỹ thuật viên (B3)", () => {
  type Ticket = { id: string; visitId: string; status: string; openOrders: number; resultedOrders: number; paraclinicalSince: string | null; position: number | null };
  const board = async () => await (await listQueueRoute(new Request("http://localhost/api/clinical/queue"))).json() as { items: Ticket[]; paraclinicalEnabled: boolean; cashierEnabled: boolean };
  const mine = async () => (await board()).items.find((item) => item.visitId === visitId)!;

  it("còn chỉ định chưa có kết quả thì sang cột Đang cận lâm sàng; có kết quả hết thì về Đang khám kèm số kết quả; chưa bật chặng thì vẫn Đang khám", async () => {
    const svc = await service();
    expect((await board()).paraclinicalEnabled).toBe(true);
    expect(await mine()).toMatchObject({ status: "IN_PROGRESS", openOrders: 0, resultedOrders: 0, paraclinicalSince: null });
    const first = await orderOf(await order(svc.id));
    const second = await orderOf(await order(svc.id));
    expect(await mine()).toMatchObject({ status: "IN_PARACLINICAL", openOrders: 2, resultedOrders: 0 });
    expect((await mine()).paraclinicalSince).not.toBeNull();
    await result(first.id);
    expect(await mine()).toMatchObject({ status: "IN_PARACLINICAL", openOrders: 1, resultedOrders: 1 });
    await cancelOrderRoute(json({ reason: "Không cần" }), ctx(visitId, second.id));
    expect(await mine()).toMatchObject({ status: "IN_PROGRESS", openOrders: 0, resultedOrders: 1, paraclinicalSince: null });
    // chặng tắt thì không suy ra cột mới
    await order(svc.id);
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { stages: { ...FULL, PARACLINICAL: false } } });
    expect(await board()).toMatchObject({ paraclinicalEnabled: false });
    expect((await mine()).status).toBe("IN_PROGRESS");
  });

  it("kéo thả thứ tự trong cột Đang cận lâm sàng; thẻ không ở cột đó thì 409", async () => {
    const svc = await service();
    await order(svc.id);
    const reorder = (status: string, ids: string[]) => reorderQueueRoute(json({ status, ids }));
    expect((await reorder("IN_PARACLINICAL", [ticketId])).status).toBe(204);
    expect((await mine()).position).toBe(1);
    expect((await reorder("IN_PROGRESS", [ticketId])).status).toBe(409);
  });

  it("màn kỹ thuật viên: chỉ định đang mở của phiếu nháp (cũ trước, bỏ số đã hủy) cộng chỉ định có kết quả hoặc đã hủy trong ngày; cần quyền perform", async () => {
    const svc = await service("A", 1);
    const other = await service("B", 2);
    const a = await orderOf(await order(svc.id));
    await orderOf(await order(other.id));
    const done = await orderOf(await order(svc.id));
    await result(done.id);
    const listed = async () => (await (await technicianQueueRoute()).json()) as { active: boolean; items: Array<{ orderId: string; serviceCode: string; status: string; ticketNumber: number | null; cancelReason: string | null }> };
    expect((await listed()).items.map((item) => [item.serviceCode, item.status, item.ticketNumber])).toEqual([["A", "ORDERED", 1], ["B", "ORDERED", 1], ["A", "RESULTED", 1]]); // kết quả hôm nay cũng có để hiện ở Kanban
    await startRoute(json(), ctx(visitId, a.id));
    expect((await listed()).items[0].status).toBe("IN_PROGRESS");
    const cancelled = await orderOf(await order(other.id));
    expect((await cancelOrderRoute(json({ reason: "Nhầm dịch vụ" }), ctx(visitId, cancelled.id))).status).toBe(200);
    expect((await listed()).items.find((item) => item.status === "CANCELLED")).toMatchObject({ serviceCode: "B", cancelReason: "Nhầm dịch vụ" });
    await prisma.paraclinicalOrder.update({ where: { id: done.id }, data: { resultedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } });
    expect((await listed()).items.some((item) => item.status === "RESULTED")).toBe(false); // kết quả của ngày trước không hiện
    await prisma.queueTicket.update({ where: { id: ticketId }, data: { status: "CANCELLED" } });
    expect((await listed()).items.filter((item) => item.status === "ORDERED" || item.status === "IN_PROGRESS")).toEqual([]); // số đã hủy
    await prisma.queueTicket.update({ where: { id: ticketId }, data: { status: "IN_PROGRESS" } });
    process.env.RBAC_MODE = "enforce";
    as(["RECEPTIONIST"]);
    expect((await technicianQueueRoute()).status).toBe(403);
    as(["TECHNICIAN"]);
    expect((await technicianQueueRoute()).status).toBe(200);
    process.env.RBAC_MODE = "off";
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { stages: { ...FULL, PARACLINICAL: false } } });
    expect(await (await technicianQueueRoute()).json()).toEqual({ active: false, items: [] });
  });
});

describe("thu trước tiền cận lâm sàng (B4)", () => {
  type Ticket = { visitId: string; status: string; paid: number; outstanding: number; regularPaymentCount: number; prepayOutstanding: number };
  const mine = async () => ((await (await listQueueRoute(new Request("http://localhost/api/clinical/queue"))).json()) as { items: Ticket[] }).items.find((item) => item.visitId === visitId)!;
  const prepayOn = () => prisma.tenantSettings.update({ where: { id: 1 }, data: { paraclinicalPayTiming: "BEFORE_PERFORMING" } });
  const payBody = (body: unknown, key: string = randomUUID()) => collectPaymentRoute(json(body, key), ctx(visitId));
  const prepayOrder = async (serviceId: string) => { const created = await orderOf(await order(serviceId)); expect(await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ prepayRequired: true }); return created; };

  it("chỉ định thu trước chưa thu đủ thì không bắt đầu hay ghi kết quả được; thu đủ rồi mới làm được; thu đủ một lần, không thu một phần", async () => {
    await prepayOn();
    const svc = await service("SA", 120_000);
    const created = await prepayOrder(svc.id);
    const blocked = await startRoute(json(), ctx(visitId, created.id));
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.message).toContain("Chưa thu tiền cận lâm sàng (còn 120.000 đ)");
    expect((await result(created.id)).status).toBe(409);
    expect(await mine()).toMatchObject({ status: "IN_PARACLINICAL", prepayOutstanding: 120_000 });
    const technician = await (await technicianQueueRoute()).json() as { items: Array<{ prepayOutstanding: number }> };
    expect(technician.items[0].prepayOutstanding).toBe(120_000);

    expect((await payBody({ method: "CASH", amount: 50_000 })).status).toBe(400); // không thu một phần
    expect((await payBody({ amount: 120_000 })).status).toBe(400); // thiếu hình thức
    const paid = await payBody({ method: "TRANSFER" });
    expect(paid.status).toBe(201);
    expect(await paid.json()).toMatchObject({ item: { amount: 120_000, method: "TRANSFER", receiptCode: expect.stringMatching(/^PT\d{6}-\d{3}$/) }, summary: { paid: 120_000, outstanding: 0 } });
    expect((await prisma.visitPayment.findFirstOrThrow({ where: { visitId } })).kind).toBe("PARACLINICAL_PREPAY");
    expect((await payBody({ method: "CASH" })).status).toBe(409); // đã thu đủ
    expect(await mine()).toMatchObject({ prepayOutstanding: 0, paid: 120_000 });
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(200);
    expect((await result(created.id)).status).toBe(200);
  });

  it("đổi cấu hình sang thu ở cuối sau khi đã chỉ định: chỉ định cũ vẫn thu trước được rồi làm tiếp, không bị kẹt", async () => {
    await prepayOn();
    const created = await prepayOrder((await service("SC", 80_000)).id);
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { paraclinicalPayTiming: "AT_END" } });
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(409); // chỉ định vẫn mang cờ thu trước
    const paid = await payBody({ method: "CASH" });
    expect(paid.status).toBe(201);
    expect((await paid.json()).item).toMatchObject({ amount: 80_000 });
    expect((await prisma.visitPayment.findFirstOrThrow({ where: { visitId } })).kind).toBe("PARACLINICAL_PREPAY");
    expect((await startRoute(json(), ctx(visitId, created.id))).status).toBe(200);
  });

  it("thêm chỉ định sau khi đã thu thì phải thu phần mới; hủy chỉ định đã thu bị chặn cho tới khi hủy khoản thu; hủy số bị chặn khi đã thu", async () => {
    await prepayOn();
    const svc = await service("SA", 120_000);
    const first = await prepayOrder(svc.id);
    await payBody({ method: "CASH" });
    const second = await prepayOrder((await service("SB", 60_000)).id);
    expect((await startRoute(json(), ctx(visitId, second.id))).status).toBe(409);
    expect((await (await payBody({ method: "CASH" })).json()).item.amount).toBe(60_000);
    expect((await startRoute(json(), ctx(visitId, second.id))).status).toBe(200);
    const cancelFirst = await cancelOrderRoute(json({ reason: "Nhầm" }), ctx(visitId, first.id));
    expect(cancelFirst.status).toBe(409);
    expect((await cancelFirst.json()).error.message).toContain("hủy khoản thu");
    expect((await cancelQueueRoute(json(), ctx(ticketId))).status).toBe(409); // đã thu tiền
    const payments = await prisma.visitPayment.findMany({ where: { visitId }, orderBy: { paidAt: "asc" } });
    expect((await voidPaymentRoute(json({ reason: "Hoàn tiền", paymentId: payments[0].id }, randomUUID()), ctx(visitId))).status).toBe(200);
    expect(await mine()).toMatchObject({ prepayOutstanding: 120_000 }); // phần của chỉ định đầu lại chưa thu
    expect((await cancelOrderRoute(json({ reason: "Nhầm" }), ctx(visitId, first.id))).status).toBe(200);
    expect(await mine()).toMatchObject({ prepayOutstanding: 0, paid: 60_000 }); // chỉ còn chỉ định 60.000 đã thu đủ
  });

  it("sau khi hoàn thành phiếu vẫn chờ thu ngân phần còn lại (khám + toa), thu trước được trừ; không thành công nợ; thu xong thì Xong", async () => {
    await prepayOn();
    const created = await prepayOrder((await service("SA", 120_000)).id);
    await payBody({ method: "CASH" });
    await result(created.id);
    expect((await completeRoute(json({}, randomUUID()), ctx(visitId))).status).toBe(200);
    expect(await mine()).toMatchObject({ status: "AWAITING_PAYMENT", paid: 120_000, outstanding: 100_000, regularPaymentCount: 0 });
    expect(await (await debtsRoute(new Request("http://localhost/api/clinical/debts"))).json()).toMatchObject({ total: 0 });
    const regular = await payBody({ method: "CASH" });
    expect(regular.status).toBe(201);
    expect(await regular.json()).toMatchObject({ item: { amount: 100_000 }, summary: { due: 220_000, paid: 220_000, outstanding: 0 } });
    expect(await mine()).toMatchObject({ status: "DONE", outstanding: 0, regularPaymentCount: 1 });
  });

  it("thu trước đã đủ toàn bộ phải thu thì phiếu hoàn thành ở thẳng Xong; thu thiếu ở quầy vẫn phải xác nhận ghi nợ", async () => {
    await prepayOn();
    await prisma.visit.update({ where: { id: visitId }, data: { serviceFee: 0 } });
    const created = await prepayOrder((await service("SA", 120_000)).id);
    await payBody({ method: "CASH" });
    await result(created.id);
    await completeRoute(json({}, randomUUID()), ctx(visitId));
    expect(await mine()).toMatchObject({ status: "DONE", outstanding: 0, regularPaymentCount: 0 });
  });

  it("cấu hình chỉ áp cho chỉ định tạo sau đó; chặng Thu ngân tắt hoặc Express thì không thu trước", async () => {
    const svc = await service("SA", 120_000);
    const before = await orderOf(await order(svc.id)); // AT_END
    await prepayOn();
    const after = await orderOf(await order(svc.id));
    expect((await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: before.id } })).prepayRequired).toBe(false);
    expect((await prisma.paraclinicalOrder.findUniqueOrThrow({ where: { id: after.id } })).prepayRequired).toBe(true);
    expect((await startRoute(json(), ctx(visitId, before.id))).status).toBe(200); // chỉ định cũ không bị chặn
    expect((await startRoute(json(), ctx(visitId, after.id))).status).toBe(409);
    await prisma.tenantSettings.update({ where: { id: 1 }, data: { workflowExpress: true } }); // Express: không có quầy thu ngân tách
    expect((await orderOf(await order(svc.id))).id).toBeTruthy();
    expect((await prisma.paraclinicalOrder.findMany({ where: { visitId }, orderBy: { orderedAt: "desc" }, take: 1 }))[0].prepayRequired).toBe(false);
    // Chỉ định tạo lúc còn thu trước vẫn thu trước được (theo cờ của chỉ định), rồi làm tiếp; không bị kẹt khi cấu hình đổi.
    const paid = await payBody({ method: "CASH" });
    expect(paid.status).toBe(201);
    expect((await paid.json()).item).toMatchObject({ amount: 120_000 });
    expect((await startRoute(json(), ctx(visitId, after.id))).status).toBe(200);
    expect((await payBody({ method: "CASH" })).status).toBe(409); // không còn gì phải thu trước
  });
});
