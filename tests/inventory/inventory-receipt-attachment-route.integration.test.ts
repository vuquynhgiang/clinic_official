import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.FILE_STORAGE_ROOT = `${process.env.TMPDIR ?? "/tmp"}/thclinic-receipt-attachment-test`;
  process.env.FILE_STORAGE_PROVIDER = "local";
});

import { POST as parseOcr } from "@/app/api/inventory/receipts/ocr-parse/route";
import { GET as getAttachment } from "@/app/api/inventory/receipts/[id]/attachments/[attachmentId]/route";
import { POST as uploadAttachment } from "@/app/api/inventory/receipts/[id]/attachments/route";
import { GET as listReceipts } from "@/app/api/inventory/receipts/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { resetTestDatabase } from "./test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let receiptId = "";

async function png() {
  return sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).png().toBuffer();
}

function uploadRequest(file: File | null) {
  const form = new FormData();
  if (file) form.append("file", file);
  return new Request("http://localhost/upload", { method: "POST", body: form });
}

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `doctor-${randomUUID()}`, displayName: "Bác sĩ test", passwordHash: "hash" } });
  const location = await prisma.location.create({ data: { code: `LOC-${randomUUID()}`, warehouse: "Kho chính", storageType: "KE", level: 1 } });
  const receipt = await prisma.inventoryReceipt.create({ data: { receiptCode: `NK-${randomUUID()}`, locationId: location.id } });
  receiptId = receipt.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "test-session" });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const params = (attachmentId?: string) => ({ params: Promise.resolve({ id: receiptId, attachmentId: attachmentId ?? "" }) });

describe("Chứng từ phiếu nhập kho", () => {
  it("từ chối khi chưa đăng nhập", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await uploadAttachment(uploadRequest(null), params())).status).toBe(401);
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await getAttachment(new Request("http://localhost/x"), params(randomUUID()))).status).toBe(401);
  });

  it("lưu ảnh, phục vụ lại đúng nội dung và hiện trong danh sách phiếu", async () => {
    const bytes = await png();
    const response = await uploadAttachment(uploadRequest(new File([new Uint8Array(bytes)], "hoa-don.png", { type: "image/png" })), params());
    expect(response.status).toBe(201);
    const { item } = await response.json();
    const served = await getAttachment(new Request("http://localhost/x"), params(item.id));
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await served.arrayBuffer()).equals(bytes)).toBe(true);
    const list = await (await listReceipts(new Request("http://localhost/api/inventory/receipts"))).json();
    expect(list.items[0].attachments).toEqual([{ id: item.id, fileName: "hoa-don.png" }]);
  });

  it("từ chối tệp không phải ảnh, thiếu tệp và phiếu không tồn tại", async () => {
    expect((await uploadAttachment(uploadRequest(new File(["x"], "a.pdf", { type: "application/pdf" })), params())).status).toBe(400);
    expect((await uploadAttachment(uploadRequest(null), params())).status).toBe(400);
    expect((await uploadAttachment(uploadRequest(null), { params: Promise.resolve({ id: randomUUID() }) })).status).toBe(404);
    expect(await prisma.inventoryReceiptAttachment.count()).toBe(0);
  });

  it("xóa phiếu thì xóa luôn bản ghi chứng từ", async () => {
    await uploadAttachment(uploadRequest(new File([new Uint8Array(await png())], "a.png", { type: "image/png" })), params());
    await prisma.inventoryReceipt.delete({ where: { id: receiptId } });
    expect(await prisma.inventoryReceiptAttachment.count()).toBe(0);
  });
});

describe("OCR parse API", () => {
  const request = (file: File | null) => { const form = new FormData(); if (file) form.append("image", file); return new Request("http://localhost/ocr", { method: "POST", body: form }); };

  it("từ chối khi chưa đăng nhập, sai loại tệp, thiếu ảnh", async () => {
    mockedDoctor.mockResolvedValueOnce(null);
    expect((await parseOcr(request(null))).status).toBe(401);
    expect((await parseOcr(request(null))).status).toBe(400);
    expect((await parseOcr(request(new File(["x"], "a.gif", { type: "image/gif" })))).status).toBe(400);
  });

  it("trả 503 khi chưa cấu hình engine OCR nào", async () => {
    for (const name of ["GEMINI_API_KEY", "OPENAI_API_KEY", "OPEN_API_KEY", "OLLAMA_URL", "OCR_PROVIDER", "OCR_MODE"]) vi.stubEnv(name, "");
    const response = await parseOcr(request(new File([new Uint8Array(await png())], "a.png", { type: "image/png" })));
    vi.unstubAllEnvs();
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("OCR_NOT_CONFIGURED");
  });
});
