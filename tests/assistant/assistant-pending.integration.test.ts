import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

import { GET as detailRoute } from "@/app/api/assistant/pending-documents/[kind]/[id]/route";
import { POST as confirmRoute } from "@/app/api/assistant/pending-documents/[kind]/[id]/confirm/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resolveAssistantActor, type AssistantActor, type AssistantPermission } from "@/server/assistant/domain/permissions";
import type { ToolContext } from "@/server/assistant/domain/assistant-types";
import { appendMessages, ensureConversation, getConversation } from "@/server/assistant/application/conversation-service";
import { confirmPendingDocument, getPendingDocumentDetail, listPendingDocuments } from "@/server/assistant/application/pending-documents";
import { runTool } from "@/server/assistant/application/tool-runner";
import { findTool } from "@/server/assistant/application/tools";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctor: { id: string; displayName: string };
let ids: { location: string; location2: string; medicine: string; lot: string; receipt: string; dispatch: string; count: string; transfer: string };

const actorWithout = (...removed: AssistantPermission[]): AssistantActor => {
  const base = resolveAssistantActor(doctor);
  return { ...base, permissions: new Set([...base.permissions].filter((permission) => !removed.includes(permission))) };
};
const ctx = (actor: AssistantActor = resolveAssistantActor(doctor)): ToolContext => ({ actor, prisma, now: new Date() });
const stockQty = async () => (await prisma.stockByLocation.aggregate({ _sum: { qtyOnHand: true } }))._sum.qtyOnHand ?? 0;
const params = (kind: string, id: string) => ({ params: Promise.resolve({ kind, id }) });
const hash = "a".repeat(64);

beforeEach(async () => {
  await resetTestDatabase(prisma); mockedDoctor.mockReset();
  const created = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ test", passwordHash: "hash" } });
  doctor = { id: created.id, displayName: created.displayName };
  mockedDoctor.mockResolvedValue({ id: created.id, username: created.username, displayName: created.displayName, sessionId: "s" });
  const [location, location2] = await Promise.all([1, 2].map((level) => prisma.location.create({ data: { code: `KHO-01-KE-A-T0${level}`, warehouse: "Kho chính", shelfCode: "A", level, storageType: "KE", active: true } })));
  const medicine = await prisma.medicine.create({ data: { name: "Paracetamol 500mg", unitBase: "BOX", active: true, price: 5000, barcode: "8934567890123" } });
  const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-A", expiredDate: new Date("2030-01-01") } });
  await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: 20 } });
  const receipt = await prisma.inventoryReceipt.create({
    data: { receiptCode: "NK081126-001", status: "DRAFT", notes: "Giao buổi sáng", lines: { create: [
      { medicineId: medicine.id, lotNumber: "L1", expiredDate: new Date("2031-01-01"), quantity: 10, purchasePrice: 1000, allocations: { create: [{ locationId: location.id, quantity: 10 }] } },
      { medicineId: medicine.id, lotNumber: "L2", expiredDate: new Date("2031-06-01"), quantity: 5, purchasePrice: 2000, allocations: { create: [{ locationId: location.id, quantity: 5 }] } },
    ] } },
  });
  const dispatch = await prisma.inventoryDispatchDocument.create({
    data: { dispatchCode: "XK081126-001", dispatchType: "HUY", reason: "Thuốc hỏng", createIdempotencyKey: randomUUID(), createRequestHash: hash, lines: { create: [{ locationId: location.id, medicineId: medicine.id, lotId: lot.id, quantity: 4 }] } },
  });
  const count = await prisma.inventoryCountDocument.create({
    data: { countCode: "KK081126-001", reason: "Kiểm cuối tháng", createIdempotencyKey: randomUUID(), createRequestHash: hash, lines: { create: [{ locationId: location.id, medicineId: medicine.id, lotId: lot.id, expectedQty: 20, actualQty: 18 }] } },
  });
  const transfer = await prisma.inventoryTransferDocument.create({
    data: { transferCode: "CK081126-001", reason: "Dồn hàng lên tầng 2", createIdempotencyKey: randomUUID(), createRequestHash: hash, lines: { create: [{ sourceLocationId: location.id, destinationLocationId: location2.id, medicineId: medicine.id, lotId: lot.id, quantity: 3 }] } },
  });
  ids = { location: location.id, location2: location2.id, medicine: medicine.id, lot: lot.id, receipt: receipt.id, dispatch: dispatch.id, count: count.id, transfer: transfer.id };
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("Danh sách và chi tiết phiếu chờ", () => {
  it("liệt kê đủ 4 loại kèm số dòng; phiếu nhập có tổng tiền = Σ số lượng × giá mua", async () => {
    const { total, items } = await listPendingDocuments(ctx());
    expect(total).toBe(4);
    expect(items.find((item) => item.kind === "RECEIPT")).toMatchObject({ code: "NK081126-001", lineCount: 2, totalAmount: 20000, status: "DRAFT" });
    expect(items.find((item) => item.kind === "DISPATCH")).toMatchObject({ code: "XK081126-001", lineCount: 1, totalAmount: null });
  });

  it("thiếu quyền xem giá vốn thì không có tổng tiền, cả ở danh sách lẫn chi tiết", async () => {
    const limited = ctx(actorWithout("stock.cost.read"));
    const { items } = await listPendingDocuments(limited);
    expect(items.every((item) => item.totalAmount === null)).toBe(true);
    const detail = await getPendingDocumentDetail(limited, "receipt", ids.receipt);
    expect(detail.totalAmount).toBeNull();
    expect(detail.columns.map((column) => column.key)).not.toContain("amount");
    expect(JSON.stringify(detail.rows)).not.toContain("2000");
  });

  it("chi tiết từng loại phiếu: thông tin chung, dòng hàng, mã sản phẩm và tổng tiền", async () => {
    const receipt = await getPendingDocumentDetail(ctx(), "RECEIPT", ids.receipt);
    expect(receipt).toMatchObject({ code: "NK081126-001", totalAmount: 20000 });
    expect(receipt.meta).toEqual([{ label: "Ghi chú", value: "Giao buổi sáng" }]);
    expect(receipt.rows.map((row) => row.location).sort()).toEqual(["Kệ A · Tầng 1 (KHO-01-KE-A-T01) × 10", "Kệ A · Tầng 1 (KHO-01-KE-A-T01) × 5"]);
    expect(receipt.rows).toHaveLength(2);
    expect(receipt.rows[0]).toMatchObject({ code: "8934567890123", medicine: "Paracetamol 500mg", amount: expect.any(Number) });
    const dispatch = await getPendingDocumentDetail(ctx(), "dispatch", ids.dispatch);
    expect(dispatch.meta).toEqual(expect.arrayContaining([{ label: "Loại xuất", value: "Hủy thuốc" }, { label: "Lý do", value: "Thuốc hỏng" }]));
    expect(dispatch.rows[0]).toMatchObject({ quantity: 4, lot: expect.stringContaining("LOT-A") });
    const count = await getPendingDocumentDetail(ctx(), "count", ids.count);
    expect(count.rows[0]).toMatchObject({ expected: 20, actual: 18, diff: -2 });
    const transfer = await getPendingDocumentDetail(ctx(), "transfer", ids.transfer);
    expect(transfer.rows[0]).toMatchObject({ from: expect.stringContaining("Tầng 1"), to: expect.stringContaining("Tầng 2"), quantity: 3 });
  });

  it("loại phiếu hoặc mã phiếu sai đều bị từ chối", async () => {
    await expect(getPendingDocumentDetail(ctx(), "bogus", ids.receipt)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(getPendingDocumentDetail(ctx(), "receipt", "not-a-uuid")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(getPendingDocumentDetail(ctx(), "receipt", randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("tool liet_ke_phieu_cho_xac_nhan trả thẻ pending, dữ liệu cho LLM không có id và không có công cụ duyệt", async () => {
    const outcome = await runTool(findTool("liet_ke_phieu_cho_xac_nhan"), "liet_ke_phieu_cho_xac_nhan", {}, ctx());
    expect(outcome.status).toBe("ok");
    const output = (outcome as { output: { card: { type: string; items: unknown[] }; data: { items: Record<string, unknown>[] } } }).output;
    expect(output.card.type).toBe("pending");
    expect(output.card.items).toHaveLength(4);
    expect(Object.keys(output.data.items[0])).not.toContain("id");
    expect(findTool("duyet_phieu")).toBeUndefined();
  });
});

describe("Duyệt phiếu trong khung chat", () => {
  it("duyệt phiếu nhập: cộng tồn qua service hiện có, phiếu thành CONFIRMED, có audit; duyệt lại bị từ chối", async () => {
    const before = await stockQty();
    const result = await confirmPendingDocument(ctx(), "receipt", ids.receipt, "k1");
    expect(result).toMatchObject({ kind: "RECEIPT", code: "NK081126-001", status: "CONFIRMED", replayed: false });
    expect(await stockQty()).toBe(before + 15);
    expect((await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: ids.receipt } })).status).toBe("CONFIRMED");
    expect(await prisma.inventoryLedger.count({ where: { type: "NHAP" } })).toBe(2);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: "assistant.document.confirm" } });
    expect(audit).toMatchObject({ actorId: doctor.id, objectId: ids.receipt });
    await expect(confirmPendingDocument(ctx(), "receipt", ids.receipt, "k2")).rejects.toThrow("không còn ở trạng thái nháp");
    expect(await stockQty()).toBe(before + 15);
  });

  it("duyệt phiếu xuất trừ tồn đúng một lần kể cả bấm lặp cùng khóa; đổi khóa thì bị chặn", async () => {
    const before = await stockQty();
    const first = await confirmPendingDocument(ctx(), "dispatch", ids.dispatch, "same");
    const again = await confirmPendingDocument(ctx(), "dispatch", ids.dispatch, "same");
    expect(first).toMatchObject({ code: "XK081126-001", replayed: false });
    expect(again.replayed).toBe(true);
    expect(await stockQty()).toBe(before - 4);
    await expect(confirmPendingDocument(ctx(), "dispatch", ids.dispatch, "other-key")).rejects.toBeDefined();
    expect(await stockQty()).toBe(before - 4);
  });

  it("duyệt phiếu kiểm kê điều chỉnh theo số đếm, phiếu chuyển kho giữ nguyên tổng tồn", async () => {
    const before = await stockQty();
    await confirmPendingDocument(ctx(), "count", ids.count, "c1"); // 20 -> 18 theo số đếm
    expect(await stockQty()).toBe(before - 2);
    await confirmPendingDocument(ctx(), "transfer", ids.transfer, "t1"); // chuyển 3 lên tầng 2
    expect(await stockQty()).toBe(before - 2);
    expect(await prisma.stockByLocation.findFirstOrThrow({ where: { locationId: ids.location2 } })).toMatchObject({ qtyOnHand: 3 });
  });

  it("thiếu quyền document.confirm thì từ chối và không ghi gì", async () => {
    const before = await stockQty();
    await expect(confirmPendingDocument(ctx(actorWithout("document.confirm")), "receipt", ids.receipt, "k")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await stockQty()).toBe(before);
    expect((await prisma.inventoryReceipt.findUniqueOrThrow({ where: { id: ids.receipt } })).status).toBe("DRAFT");
  });

  it("API: cần đăng nhập, bắt buộc Idempotency-Key; duyệt thành công trả 201 rồi 200 khi gửi lặp", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await confirmRoute(new Request("http://localhost/x", { method: "POST", headers: { "Idempotency-Key": "k" } }), params("dispatch", ids.dispatch))).status).toBe(401);
    expect((await confirmRoute(new Request("http://localhost/x", { method: "POST" }), params("dispatch", ids.dispatch))).status).toBe(400);
    const post = () => confirmRoute(new Request("http://localhost/x", { method: "POST", headers: { "Idempotency-Key": "api-key" } }), params("dispatch", ids.dispatch));
    const first = await post();
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ code: "XK081126-001", status: "CONFIRMED" });
    expect((await post()).status).toBe(200);
    expect((await detailRoute(new Request("http://localhost/x"), params("dispatch", ids.dispatch))).status).toBe(200);
    expect((await detailRoute(new Request("http://localhost/x"), params("dispatch", randomUUID()))).status).toBe(404);
  });

  it("mở lại hội thoại cũ: phiếu đã duyệt ở nơi khác không còn nút Duyệt", async () => {
    const outcome = await runTool(findTool("liet_ke_phieu_cho_xac_nhan"), "liet_ke_phieu_cho_xac_nhan", {}, ctx());
    const card = (outcome as { output: { card: Parameters<typeof appendMessages>[2][number]["cards"] extends (infer C)[] | undefined ? C : never } }).output.card;
    const conversation = await ensureConversation(ctx(), undefined, "phiếu chờ");
    await appendMessages(ctx(), conversation.id, [{ role: "user", text: "phiếu chờ" }, { role: "assistant", cards: [card] }]);
    await confirmPendingDocument(ctx(), "receipt", ids.receipt, "k");
    const view = await getConversation(ctx(), conversation.id);
    const stored = view.messages[1].cards[0];
    if (stored.type !== "pending") throw new Error("kỳ vọng thẻ pending");
    expect(stored.items.find((item) => item.kind === "RECEIPT")?.status).toBe("CONFIRMED");
    expect(stored.items.filter((item) => item.status === "DRAFT")).toHaveLength(3);
  });
});
