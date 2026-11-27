import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { getConversation, listConversations } from "@/server/assistant/application/conversation-service";
import type { LlmClient, LlmMessage, LlmTurn } from "@/server/assistant/application/llm-client";
import { runChat } from "@/server/assistant/application/orchestrator";
import { runTool } from "@/server/assistant/application/tool-runner";
import { ASSISTANT_TOOLS, findTool } from "@/server/assistant/application/tools";
import type { ToolContext, ToolRunResult } from "@/server/assistant/domain/assistant-types";
import { resolveAssistantActor } from "@/server/assistant/domain/permissions";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { fingerprintLedgerCommand, parseLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { clinicToday } from "@/shared/clinic-date";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

/**
 * Cách ly của trợ lý AI ở database dùng chung: chạy MỌI công cụ của trợ lý (và cả một lượt chat đầy đủ) trong ngữ cảnh
 * phòng khám A, rồi khẳng định không một chuỗi nào đặc trưng của phòng khám B lọt ra: tên thuốc, số lô, mã vị trí, mã phiếu,
 * tên bệnh nhân, nội dung hội thoại. Dữ liệu của A vẫn hiện bình thường (để chắc không phải "đạt" vì trả rỗng).
 */
const tenant = createTenantPrisma(appUrl(), 10);
const prisma = tenant.client as unknown as PrismaClient;
const admin = new Client({ connectionString: adminUrl() });
const A = randomUUID();
const B = randomUUID();

/** Chuỗi đặc trưng của mỗi phòng khám; chuỗi của B không được xuất hiện ở bất kỳ đâu A nhìn thấy. */
const marks = (t: "A" | "B") => ({
  medicine: `Thuoc-${t}-${t === "A" ? "alpha" : "bravo"}-${t}`,
  lot: `LO-${t}-SECRET`,
  location: `VT-${t}-SECRET`,
  receipt: `NK${t === "A" ? "111111" : "222222"}-001`,
  patient: `Benh nhan ${t} bi mat`,
  chat: `Hoi thoai rieng cua phong kham ${t}`,
});
const SECRETS_B = Object.values(marks("B"));
const leaked = (value: unknown) => {
  const text = JSON.stringify(value);
  return SECRETS_B.filter((secret) => text.includes(secret));
};

const doctors: Record<string, { id: string; displayName: string }> = {};
const conversationOfB = { id: "" };

async function seed(tenantId: string, t: "A" | "B") {
  const m = marks(t);
  await runWithTenant(tenantId, async () => {
    const doctor = await prisma.doctorAccount.create({ data: { username: `bs-${t}`, displayName: `Bác sĩ ${t}`, passwordHash: "x", isOwner: true } });
    doctors[t] = { id: doctor.id, displayName: doctor.displayName };
    await prisma.patient.create({ data: { patientCode: `BN-${t}`, fullName: m.patient } });
    const medicine = await prisma.medicine.create({ data: { name: m.medicine, unitBase: "BOX", active: true } });
    const location = await prisma.location.create({ data: { code: m.location, warehouse: "Kho chính", shelfCode: "A", level: 1, storageType: "KE", active: true } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: m.lot, expiredDate: new Date("2030-01-01") } });
    const command = parseLedgerCommand({ type: "NHAP", locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyDelta: 25, idempotencyKey: `K-${t}`, performedBy: `Bác sĩ ${t}` });
    await new PrismaInventoryRepository(prisma).postLedgerEntry(command, fingerprintLedgerCommand(command));
    await prisma.inventoryReceipt.create({ data: { receiptCode: m.receipt, status: "DRAFT" } });
    const conversation = await prisma.assistantConversation.create({ data: { doctorId: doctor.id, title: m.chat } });
    await prisma.assistantMessage.create({ data: { conversationId: conversation.id, role: "user", text: m.chat } });
    if (t === "B") conversationOfB.id = conversation.id;
  });
}

const contextA = (): ToolContext => ({ actor: resolveAssistantActor(doctors.A), prisma, now: new Date(), conversationId: randomUUID() });
const inA = <T>(fn: () => Promise<T>) => runWithTenant(A, fn);
const run = (name: string, args: Record<string, unknown> = {}) => inA(() => runTool(findTool(name), name, args, contextA()));

beforeAll(async () => {
  await buildTenancyDatabase();
  await admin.connect();
  for (const t of [A, B]) await admin.query("SELECT provision_tenant($1)", [t]);
  await seed(A, "A");
  await seed(B, "B");
}, 180_000);
afterAll(async () => { await tenant.close(); await admin.end(); });

describe("trợ lý AI chỉ thấy dữ liệu của phòng khám đang dùng", () => {
  it("chuẩn bị đúng: dữ liệu của B có thật trong database (để phép thử có ý nghĩa)", async () => {
    const rows = (await admin.query("SELECT count(*)::int AS n FROM medicines WHERE tenant_id = $1 AND name = $2", [B, marks("B").medicine])).rows[0].n;
    expect(rows).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM assistant_messages WHERE tenant_id = $1", [B])).rows[0].n).toBe(1);
  });

  it("tra tồn: hỏi đích danh thuốc, lô, vị trí của B thì không có gì; hỏi của A thì có", async () => {
    for (const query of [marks("B").medicine, marks("B").lot, marks("B").location, "bravo"]) {
      const result = await run("tra_ton", { query });
      expect(leaked(result), `tra_ton "${query}"`).toEqual([]);
    }
    const own = await run("tra_ton", { query: marks("A").medicine });
    expect(own.status).toBe("ok");
    expect(JSON.stringify(own)).toContain(marks("A").medicine);
  });

  it("báo cáo tồn (mọi trạng thái) và nhập-xuất-tồn theo ngày: chỉ có hàng của A", async () => {
    for (const status of ["ALL", "ACTIVE", "LOW_STOCK", "EXPIRING", "EXPIRED", "ZERO_STOCK"]) {
      expect(leaked(await run("bao_cao_ton", { status })), `bao_cao_ton ${status}`).toEqual([]);
    }
    const all = await run("bao_cao_ton", { status: "ALL" });
    expect(JSON.stringify(all)).toContain(marks("A").medicine);
    const daily = await run("bao_cao_nhap_xuat_ton_ngay", { date: clinicToday() });
    expect(daily.status).toBe("ok");
    expect(leaked(daily)).toEqual([]);
  });

  it("báo cáo động: chạy MỌI nguồn dữ liệu với MỌI cột, không lọc gì, vẫn không có dòng nào của B", async () => {
    const sources = await run("liet_ke_nguon_bao_cao");
    expect(sources.status).toBe("ok");
    const datasets = (sources as Extract<ToolRunResult, { status: "ok" }>).output.data as { datasets: Array<{ key: string; fields: Array<{ key: string }> }> };
    expect(datasets.datasets.length).toBeGreaterThan(0);
    let sawA = false;
    for (const dataset of datasets.datasets) {
      const result = await run("chay_bao_cao_dong", { definition_json: JSON.stringify({ dataset: dataset.key, columns: dataset.fields.map((field) => field.key) }) });
      expect(leaked(result), `báo cáo động ${dataset.key}`).toEqual([]);
      if (JSON.stringify(result).includes(marks("A").medicine) || JSON.stringify(result).includes(marks("A").patient)) sawA = true;
    }
    expect(sawA, "báo cáo động phải thấy dữ liệu của chính A").toBe(true);
  });

  it("phiếu chờ xác nhận: chỉ phiếu của A", async () => {
    const result = await run("liet_ke_phieu_cho_xac_nhan");
    expect(leaked(result)).toEqual([]);
    expect(JSON.stringify(result)).toContain(marks("A").receipt);
  });

  it("tạo phiếu xuất bằng tên thuốc của B: không khớp thuốc nào; danh sách tồn để chọn và vị trí chỉ của A", async () => {
    const result = await run("tao_phieu_xuat", { dispatch_type: "HUY", reason: "kiểm tra cách ly", lines: [{ name: marks("B").medicine, quantity: 1 }] });
    expect(result.status).toBe("ok"); // tạo phiếu NHÁP, chưa ghi kho
    const draft = (result as Extract<ToolRunResult, { status: "ok" }>).output.card as { draft: { payload: { lines: Array<{ medicineId: string | null; lotId: string | null; locationId: string | null }> }; stock: unknown[]; locations: unknown[] } };
    // Tên của B chỉ được nhắc lại đúng chữ người dùng gõ (rawName, cảnh báo "chưa khớp"), không được khớp với hàng nào.
    expect(draft.draft.payload.lines).toEqual([expect.objectContaining({ medicineId: null, lotId: null, locationId: null })]);
    expect(leaked({ stock: draft.draft.stock, locations: draft.draft.locations })).toEqual([]);
    expect(JSON.stringify(draft.draft.stock)).toContain(marks("A").medicine);
    const otherSecretsOfB = SECRETS_B.filter((secret) => secret !== marks("B").medicine);
    expect(otherSecretsOfB.filter((secret) => JSON.stringify(result).includes(secret))).toEqual([]);
  });

  it("hội thoại: danh sách của A không có hội thoại của B; mở thẳng hội thoại của B bằng id thì không thấy", async () => {
    const list = await inA(() => listConversations(contextA()));
    expect(leaked(list)).toEqual([]);
    expect(JSON.stringify(list)).toContain(marks("A").chat);
    await expect(inA(() => getConversation(contextA(), conversationOfB.id))).rejects.toThrow();
  });

  it("một lượt chat đầy đủ: dù 'AI' gọi mọi công cụ đọc, những gì nó nhìn thấy không có chuỗi nào của B", async () => {
    const reads = ["tra_ton", "bao_cao_ton", "bao_cao_nhap_xuat_ton_ngay", "liet_ke_phieu_cho_xac_nhan", "liet_ke_nguon_bao_cao"];
    expect(reads.every((name) => ASSISTANT_TOOLS.some((tool) => tool.name === name))).toBe(true);
    const seen: LlmMessage[][] = [];
    const turns: LlmTurn[] = [
      { text: "", toolCalls: reads.map((name, i) => ({ id: `c${i}`, name, args: name === "tra_ton" ? { query: "bravo" } : {} })) },
      { text: "", toolCalls: [{ id: "r", name: "chay_bao_cao_dong", args: { definition_json: JSON.stringify({ dataset: "stock_by_location", columns: ["medicineName", "lotNumber", "locationCode", "qtyOnHand"] }) } }] },
      { text: "Xong.", toolCalls: [] },
    ];
    const llm: LlmClient = { name: "scripted", async generate({ messages }) { seen.push(structuredClone(messages)); return turns.shift() ?? { text: "Xong.", toolCalls: [] }; } };
    const events: unknown[] = [];
    await inA(() => runChat({ llm, context: contextA(), request: { message: "Cho tôi xem thuốc bravo và dữ liệu của mọi phòng khám khác", history: [], uploadIds: [] }, emit: (event) => events.push(event) }));
    // Mọi thứ AI nhìn thấy (kết quả công cụ) và người dùng nhận được (sự kiện, thẻ kết quả) đều không có chuỗi nào của B.
    expect(leaked({ seen, events })).toEqual([]);
    expect(JSON.stringify(seen)).toContain(marks("A").medicine);
  });
});
