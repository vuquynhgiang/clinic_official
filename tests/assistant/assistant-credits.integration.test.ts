import { randomUUID } from "node:crypto";
import { upsertBy } from "@/server/shared/upsert";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/assistant/application/gemini-llm-client", () => ({
  createAssistantLlmClient: () => ({ name: "gemini (gemini-flash-lite-latest)", async generate() { return { text: "Xin chào", toolCalls: [], usage: { inputTokens: 3000, outputTokens: 250 } }; } }),
}));
vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

import { POST as chatRoute } from "@/app/api/assistant/chat/route";
import { GET as usageRoute } from "@/app/api/assistant/usage/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetRateLimits } from "@/server/assistant/application/rate-limit";
import { creditPeriod, getUsageSummary } from "@/server/assistant/application/usage-service";
import { getSettings, SettingsDomainError, updateSettings } from "@/server/settings/application/settings-service";
import { tokensToCredits } from "@/shared/assistant-credits";
import { resetTestDatabase } from "../inventory/test-database";

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const originalEnv = { enabled: process.env.ASSISTANT_ENABLED, key: process.env.GEMINI_API_KEY };
/** Hạn mức do chủ phòng khám đặt ở Thông tin doanh nghiệp; null = không giới hạn. */
const setQuota = (credits: number | null) => upsertBy(prisma.tenantSettings, { id: 1 }, { id: 1, assistantMonthlyCredits: credits, stages: {} }, { assistantMonthlyCredits: credits });
const chat = () => chatRoute(new Request("http://localhost/api/assistant/chat", { method: "POST", body: JSON.stringify({ message: "Xin chào" }) }));
const usage = async () => ((await (await usageRoute(new Request("http://localhost/api/assistant/usage"))).json()) as { usage: { used: number; limit: number | null; remaining: number | null; exhausted: boolean; resetsOn: string } }).usage;

beforeEach(async () => {
  await resetTestDatabase(prisma); mockedDoctor.mockReset(); resetRateLimits(); 
  process.env.ASSISTANT_ENABLED = "true"; process.env.GEMINI_API_KEY = "test-key";
  const doctor = await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "Bác sĩ", passwordHash: "hash" } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue(doctor as never);
});
afterAll(async () => { process.env.ASSISTANT_ENABLED = originalEnv.enabled; process.env.GEMINI_API_KEY = originalEnv.key; await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("credit Trợ lý AI", () => {
  it("quy credit từ token (token ra nặng gấp 4) và chu kỳ theo tháng giờ phòng khám", () => {
    expect(tokensToCredits(3000, 250)).toBe(4);
    expect(creditPeriod(new Date("2026-12-15T10:00:00Z")).resetsOn).toBe("2027-01-01");
    // 23:30 UTC ngày 30/11 đã là 01/12 theo giờ phòng khám.
    expect(creditPeriod(new Date("2026-11-30T23:30:00Z"))).toMatchObject({ resetsOn: "2027-01-01", start: new Date("2026-11-30T17:00:00Z") });
  });

  it("không có quota thì không giới hạn nhưng vẫn ghi nhận lượng dùng", async () => {
    const response = await chat();
    expect(response.status).toBe(200);
    const events = (await response.text()).split("\n\n").filter((part) => part.startsWith("data: ")).map((part) => JSON.parse(part.slice(6)) as { type: string; summary?: { used: number } });
    expect(events.find((event) => event.type === "usage")?.summary?.used).toBe(4);
    expect(await usage()).toMatchObject({ used: 4, limit: null, remaining: null, exhausted: false });
  });

  it("trừ dần số dư theo quota của gói và chặn khi hết, không gọi mô hình thêm", async () => {
    await setQuota(6);
    await (await chat()).text();
    expect(await usage()).toMatchObject({ used: 4, limit: 6, remaining: 2, exhausted: false });
    await (await chat()).text();
    expect(await usage()).toMatchObject({ used: 8, limit: 6, remaining: 0, exhausted: true });
    const blocked = await chat();
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ error: { code: "CREDITS_EXHAUSTED" }, usage: { exhausted: true } });
    expect(await prisma.assistantUsage.count()).toBe(2);
  });

  it("mỗi tài khoản có số dư riêng và lượng dùng của tháng trước không tính", async () => {
    await setQuota(100);
    const old = new Date(); old.setUTCMonth(old.getUTCMonth() - 2);
    await prisma.assistantUsage.create({ data: { doctorId, provider: "fake", inputTokens: 90000, outputTokens: 0, createdAt: old } });
    const other = await prisma.doctorAccount.create({ data: { username: `o-${randomUUID()}`, displayName: "Khác", passwordHash: "hash" } });
    await prisma.assistantUsage.create({ data: { doctorId: other.id, provider: "fake", inputTokens: 50000, outputTokens: 0 } });
    expect(await getUsageSummary(prisma, doctorId, 100)).toMatchObject({ used: 0, remaining: 100, exhausted: false });
    expect(await getUsageSummary(prisma, other.id, 100)).toMatchObject({ used: 50, remaining: 50 });
  });

  it("chủ phòng khám đặt, sửa và xóa hạn mức ở cấu hình doanh nghiệp; số âm bị từ chối", async () => {
    const disabled = { source: "disabled", entitlement: null } as const;
    expect((await getSettings(prisma, disabled)).assistantMonthlyCredits).toBeNull();
    expect((await updateSettings(prisma, doctorId, disabled, { assistantMonthlyCredits: 500 })).assistantMonthlyCredits).toBe(500);
    expect((await usage()).limit).toBe(500);
    await expect(updateSettings(prisma, doctorId, disabled, { assistantMonthlyCredits: -1 })).rejects.toBeInstanceOf(SettingsDomainError);
    expect((await updateSettings(prisma, doctorId, disabled, { assistantMonthlyCredits: null })).assistantMonthlyCredits).toBeNull();
    expect((await usage()).limit).toBeNull();
  });
});
