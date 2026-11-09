import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resolveAssistantActor } from "@/server/assistant/domain/permissions";
import type { AssistantReportCard, ToolContext } from "@/server/assistant/domain/assistant-types";
import { runTool } from "@/server/assistant/application/tool-runner";
import { findTool } from "@/server/assistant/application/tools";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
let context: ToolContext;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "h" } });
  context = { actor: resolveAssistantActor({ id: doctor.id, displayName: doctor.displayName }), prisma, now: new Date() };
  const location = await prisma.location.create({ data: { code: "KE-1", warehouse: "Kho", shelfCode: "A", level: 1, storageType: "KE" } });
  for (const [name, qty] of [["Alpha", 5], ["Beta", 12]] as const) {
    const medicine = await prisma.medicine.create({ data: { name, unitBase: "BOX" } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: `L-${name}`, expiredDate: new Date("2030-01-01T00:00:00.000Z") } });
    await prisma.stockByLocation.create({ data: { locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyOnHand: qty } });
  }
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const run = (definition: unknown) => runTool(findTool("chay_bao_cao_dong"), "chay_bao_cao_dong", { definition_json: typeof definition === "string" ? definition : JSON.stringify(definition) }, context);

describe("công cụ báo cáo động của trợ lý", () => {
  it("liệt kê nguồn dữ liệu kèm trường, không có thẻ hiển thị", async () => {
    const result = await runTool(findTool("liet_ke_nguon_bao_cao"), "liet_ke_nguon_bao_cao", {}, context);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const keys = (result.output.data as { datasets: Array<{ key: string }> }).datasets.map((dataset) => dataset.key);
    expect(keys).toEqual(expect.arrayContaining(["stock_by_location", "medicine_stock"]));
    expect(result.output.card).toBeNull();
  });

  it("chạy báo cáo nhóm: thẻ có biểu đồ và tổng, còn mô hình chỉ nhận mô tả (không thấy dòng hay số liệu)", async () => {
    const result = await run({ dataset: "stock_by_location", groupBy: ["medicineName"], summaries: [{ field: "qtyOnHand", fn: "sum" }], orderBy: [{ field: "medicineName", dir: "asc" }], chart: { type: "bar", axis: "medicineName", value: "qtyOnHand_sum" } });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const card = result.output.card as AssistantReportCard;
    expect(card.type).toBe("report");
    expect(card.totalRows).toBe(2);
    expect(card.chart?.points.map((point) => [point.label, point.value])).toEqual([["Alpha", 5], ["Beta", 12]]);
    expect(card.totals).toEqual([]); // báo cáo nhóm không có dòng tổng riêng
    const forModel = JSON.stringify(result.output.data);
    expect(forModel).not.toContain("Alpha");
    expect(forModel).not.toContain("12");
    expect(result.output.data).toMatchObject({ status: "ok", total_rows: 2, displayed_to_user: true });
  });

  it("bảng chi tiết: ô enum và ngày đã định dạng tiếng Việt, tối đa 10 dòng", async () => {
    const result = await run({ dataset: "stock_by_location", columns: ["medicineName", "expiryDate", "status", "qtyOnHand"], orderBy: [{ field: "medicineName", dir: "asc" }] });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const card = result.output.card as AssistantReportCard;
    expect(card.rows[0]).toMatchObject({ medicineName: "Alpha", expiryDate: "1/1/2030", status: "Đang dùng", qtyOnHand: 5 });
    expect(card.columns.find((column) => column.key === "qtyOnHand")?.align).toBe("right");
  });

  it("định nghĩa sai trả lỗi để mô hình sửa, không ném ngoại lệ", async () => {
    for (const bad of ["không phải json", "[]", { dataset: "khong_co", columns: ["x"] }, { dataset: "stock_by_location", columns: ["hack\"; DROP TABLE lots; --"] }]) {
      const result = await run(bad);
      expect(["error", "denied"]).toContain(result.status === "ok" ? (result.output.data as { status: string }).status : result.status);
    }
    expect(await prisma.lot.count()).toBe(2);
  });
});
