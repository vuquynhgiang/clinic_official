import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getRoute, PUT as putRoute } from "@/app/api/settings/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

const entitlementState = vi.hoisted(() => ({ current: { source: "disabled", entitlement: null } as unknown }));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
vi.mock("@/server/entitlement/entitlement-client", () => ({ getEntitlementState: async () => entitlementState.current }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

type View = { businessName: string | null; businessType: string; paraclinicalAvailable: boolean; paraclinicalPayTiming: string; subscription: { status: string | null } | null; updatedAt: string | null;
  workflow: { preset: string; express: boolean; stages: Record<string, boolean>; effectiveStages: Record<string, boolean>; presets: Record<string, unknown> } | null; error?: { code: string; message: string } };
const get = async () => (await getRoute()).json() as Promise<View>;
const put = async (body: unknown) => { const response = await putRoute(new Request("http://localhost/api/settings", { method: "PUT", body: JSON.stringify(body) })); return { status: response.status, body: await response.json() as View }; };
const live = (businessType: "CLINIC" | "PHARMACY", flags: Record<string, boolean> = {}) => {
  entitlementState.current = { source: "live", fetchedAt: new Date(), entitlement: { tenantId: randomUUID(), businessType, status: "ACTIVE", validUntil: "2026-12-31", flags, quotas: {}, issuedAt: "x", ttlSeconds: 300 } } satisfies EntitlementState;
};

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Chủ phòng khám", passwordHash: "h" } })).id;
  mockedDoctor.mockResolvedValue({ id: doctorId, username: "d", displayName: "Chủ", sessionId: "s" });
  entitlementState.current = { source: "disabled", entitlement: null };
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("cấu hình hệ thống", () => {
  it("chưa có dòng nào: mặc định phòng khám với quy trình Express, chưa ghi gì vào DB", async () => {
    const view = await get();
    expect(view).toMatchObject({ businessName: null, businessType: "CLINIC", paraclinicalAvailable: true, subscription: null, updatedAt: null });
    expect(view.workflow).toMatchObject({ preset: "EXPRESS", express: true, stages: { DOCTOR: true, CASHIER: true, DISPENSING: true, RECEPTION: false } });
    expect(Object.keys(view.workflow!.presets)).toEqual(["FULL", "LEAN", "EXPRESS"]);
    expect(await prisma.tenantSettings.count()).toBe(0);
  });

  it("đọc loại hình, thuê bao và cờ cận lâm sàng từ entitlement", async () => {
    live("CLINIC", { ALLOW_SUBCLINICAL: true });
    const view = await get();
    expect(view).toMatchObject({ businessType: "CLINIC", paraclinicalAvailable: true, subscription: { status: "ACTIVE", validUntil: "2026-12-31" } });
  });

  it("đổi tên và chọn mẫu: ghi một dòng duy nhất, audit before/after, gọi lại cùng nội dung không thêm audit", async () => {
    const first = await put({ businessName: "  Phòng khám TH  ", workflow: { preset: "LEAN" } });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ businessName: "Phòng khám TH", workflow: { preset: "LEAN", express: false, stages: { RECEPTION: true, DOCTOR: true, CASHIER: true, DISPENSING: false } } });
    expect(await prisma.tenantSettings.count()).toBe(1);
    const audits = await prisma.auditEvent.findMany({ where: { action: "settings.update" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: doctorId, objectType: "tenant_settings" });
    expect(audits[0].metadata).toMatchObject({ businessName: { from: null, to: "Phòng khám TH" }, workflow: { from: { preset: "EXPRESS" }, to: { preset: "LEAN" } }, initial: true });
    expect((await put({ businessName: "Phòng khám TH", workflow: { preset: "LEAN" } })).status).toBe(200);
    expect(await prisma.auditEvent.count({ where: { action: "settings.update" } })).toBe(1);
    expect((await get()).workflow?.preset).toBe("LEAN");
    expect((await put({ businessName: "" })).body.businessName).toBeNull();
  });

  it("đặt từng chặng thành Tùy chỉnh; bắt buộc Khám, cấm Bán hàng; không cả mẫu lẫn chặng", async () => {
    const stages = { RECEPTION: true, DOCTOR: true, PARACLINICAL: false, CASHIER: false, DISPENSING: true, SALES: false };
    const ok = await put({ workflow: { stages, express: false } });
    expect(ok.body.workflow).toMatchObject({ preset: "CUSTOM", express: false, stages });
    expect((await put({ workflow: { stages: { ...stages, DOCTOR: false } } })).status).toBe(400);
    expect((await put({ workflow: { stages: { ...stages, SALES: true } } })).status).toBe(400);
    expect((await put({ workflow: { preset: "FULL", stages } })).status).toBe(400);
    expect((await put({ workflow: {} })).status).toBe(400);
    expect((await put({ workflow: { preset: "KHAC" } })).status).toBe(400);
    expect((await put({ businessName: "x".repeat(201) })).status).toBe(400);
    expect((await put({ lạ: 1 })).status).toBe(400);
    expect((await get()).workflow?.preset).toBe("CUSTOM");
  });

  it("Cận lâm sàng cần cờ gói: thiếu cờ trả 403 ERR_PLAN_UPGRADE_REQUIRED, có cờ thì bật được; mẫu Đầy đủ theo gói", async () => {
    const stages = { RECEPTION: true, DOCTOR: true, PARACLINICAL: true, CASHIER: true, DISPENSING: true, SALES: false };
    live("CLINIC", {});
    const denied = await put({ workflow: { stages } });
    expect(denied.status).toBe(403);
    expect(denied.body.error?.code).toBe("ERR_PLAN_UPGRADE_REQUIRED");
    expect((await put({ workflow: { preset: "FULL" } })).body.workflow?.stages.PARACLINICAL).toBe(false);
    live("CLINIC", { ALLOW_SUBCLINICAL: true });
    expect((await put({ workflow: { stages } })).body.workflow).toMatchObject({ preset: "CUSTOM", stages: { PARACLINICAL: true }, effectiveStages: { PARACLINICAL: true } });
    live("CLINIC", { ALLOW_SUBCLINICAL: false }); // gói mất tính năng sau khi đã bật: còn lưu nhưng không hiệu lực
    expect((await get()).workflow).toMatchObject({ stages: { PARACLINICAL: true }, effectiveStages: { PARACLINICAL: false } });
  });

  it("phòng khám chưa nối Ecosystem (không có gói) bật được chặng Cận lâm sàng", async () => {
    const stages = { RECEPTION: true, DOCTOR: true, PARACLINICAL: true, CASHIER: true, DISPENSING: true, SALES: false };
    entitlementState.current = { source: "disabled", entitlement: null };
    expect((await put({ workflow: { stages } })).body.workflow).toMatchObject({ preset: "CUSTOM", stages: { PARACLINICAL: true }, effectiveStages: { PARACLINICAL: true } });
    expect((await put({ workflow: { preset: "FULL" } })).body.workflow?.stages.PARACLINICAL).toBe(true);
  });

  it("thời điểm thu tiền cận lâm sàng: mặc định thu ở cuối, đổi được và ghi audit, giá trị lạ bị từ chối, gọi lại cùng giá trị không thêm audit", async () => {
    expect((await get()).paraclinicalPayTiming).toBe("AT_END");
    const changed = await put({ paraclinicalPayTiming: "BEFORE_PERFORMING" });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ paraclinicalPayTiming: "BEFORE_PERFORMING" });
    expect((await put({ paraclinicalPayTiming: "BEFORE_PERFORMING" })).status).toBe(200);
    expect(await prisma.auditEvent.count({ where: { action: "settings.update" } })).toBe(1);
    expect((await prisma.auditEvent.findFirstOrThrow({ where: { action: "settings.update" } })).metadata).toMatchObject({ paraclinicalPayTiming: { from: "AT_END", to: "BEFORE_PERFORMING" } });
    expect((await put({ paraclinicalPayTiming: "SAU_KHI_LAM" })).status).toBe(400);
    expect((await get()).paraclinicalPayTiming).toBe("BEFORE_PERFORMING");
  });

  it("nhà thuốc không có cấu hình quy trình, vẫn đổi được tên", async () => {
    live("PHARMACY");
    expect((await get()).workflow).toBeNull();
    expect((await put({ workflow: { preset: "LEAN" } })).status).toBe(400);
    expect((await put({ businessName: "Nhà thuốc A" })).body).toMatchObject({ businessName: "Nhà thuốc A", businessType: "PHARMACY", workflow: null });
  });

  it("chưa đăng nhập thì 401", async () => {
    mockedDoctor.mockResolvedValue(null);
    expect((await getRoute()).status).toBe(401);
    expect((await put({ businessName: "x" })).status).toBe(401);
    expect(await prisma.tenantSettings.count()).toBe(0);
  });
});
