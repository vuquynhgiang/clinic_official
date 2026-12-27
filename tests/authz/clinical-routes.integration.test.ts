import { randomUUID } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";
const as = (roles: string[], isOwner = false) => mockedDoctor.mockResolvedValue({ id: doctorId, username: "u", displayName: "U", sessionId: "s", roles, isOwner });

const API_ROOT = join(process.cwd(), "src/app/api");
const GROUPS = ["clinical", "reminders", "addresses", "inventory", "medicines"];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
// Route cố ý không bọc quyền: đường ghi ledger cũ chỉ để phát triển và kiểm thử, tự chặn khi NODE_ENV=production (fail closed) và không có người dùng đăng nhập.
const UNGUARDED = new Set(["inventory/ledger/route.ts"]);
/** Đường dẫn tương đối dùng dấu "/" trên mọi hệ điều hành (Windows trả "\\"), để so được với UNGUARDED. */
const routePath = (file: string) => relative(API_ROOT, file).split(sep).join("/");
function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => { const full = join(dir, name); return statSync(full).isDirectory() ? routeFiles(full) : name === "route.ts" ? [full] : []; });
}

type Handler = ((request: Request, ...rest: unknown[]) => Promise<Response>) & { guardedBy?: string[] };
const load = async (file: string) => (await import(/* @vite-ignore */ file)) as Record<string, Handler | undefined>;

beforeEach(async () => {
  await resetTestDatabase(prisma);
  doctorId = (await prisma.doctorAccount.create({ data: { username: `d-${randomUUID()}`, displayName: "D", passwordHash: "h" } })).id;
  vi.stubEnv("RBAC_MODE", "enforce");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("phủ quyền cho route lâm sàng (RBAC R3)", () => {
  it("mọi handler HTTP trong clinical, reminders, addresses, inventory và medicines đều đã khai báo quyền", async () => {
    const files = GROUPS.flatMap((group) => routeFiles(join(API_ROOT, group)));
    expect(files.length).toBeGreaterThan(55);
    const missing: string[] = [];
    for (const file of files) {
      if (UNGUARDED.has(routePath(file))) continue;
      const routeModule = await load(file);
      for (const method of METHODS) {
        const handler = routeModule[method];
        if (handler && (!Array.isArray(handler.guardedBy) || handler.guardedBy.length === 0)) missing.push(`${method} ${routePath(file)}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

type Case = { route: string; method: (typeof METHODS)[number]; allow: string[]; needs: string[] };
const ID = randomUUID();
// vai trò nào được gọi: dựa trên ma trận đã duyệt (rbac-spec mục 5). allow = vai trò gán được có đủ quyền; chủ luôn được.
const CASES: Case[] = [
  { route: "clinical/patients", method: "GET", needs: ["patient.view"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER"] },
  { route: "clinical/patients", method: "POST", needs: ["patient.manage"], allow: ["MANAGER", "RECEPTIONIST"] },
  { route: "clinical/patients/suggest", method: "GET", needs: ["patient.manage"], allow: ["MANAGER", "RECEPTIONIST"] },
  { route: `clinical/patients/${ID}/status`, method: "POST", needs: ["patient.manage"], allow: ["MANAGER", "RECEPTIONIST"] }, // D65
  { route: "clinical/appointments", method: "GET", needs: ["appointment.view"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR"] },
  { route: "clinical/appointments", method: "POST", needs: ["appointment.manage"], allow: ["MANAGER", "RECEPTIONIST"] },
  { route: `clinical/appointments/${ID}/arrive`, method: "POST", needs: ["appointment.manage"], allow: ["MANAGER", "RECEPTIONIST"] }, // phiếu nháp sinh ra là hệ quả của việc tiếp đón, lễ tân không cần quyền ghi phiếu
  { route: "clinical/queue", method: "GET", needs: ["queue.view"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR", "CASHIER"] },
  { route: "clinical/queue", method: "POST", needs: ["queue.manage"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR"] },
  { route: `clinical/queue/${ID}/call`, method: "POST", needs: ["queue.manage"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR"] },
  { route: "clinical/visits", method: "GET", needs: ["visit.view"], allow: ["MANAGER", "DOCTOR", "TECHNICIAN", "CASHIER", "PHARMACIST"] },
  { route: "clinical/visits", method: "POST", needs: ["visit.write"], allow: ["MANAGER", "DOCTOR"] },
  { route: `clinical/visits/${ID}/complete`, method: "POST", needs: ["visit.complete"], allow: ["MANAGER", "DOCTOR"] },
  { route: `clinical/visits/${ID}/reopen`, method: "POST", needs: ["visit.reopen"], allow: ["MANAGER"] },
  { route: `clinical/visits/${ID}/cancel`, method: "POST", needs: ["visit.reopen"], allow: ["MANAGER"] },
  { route: `clinical/visits/${ID}/stock-deductions`, method: "GET", needs: ["prescription.view"], allow: ["MANAGER", "DOCTOR", "PHARMACIST"] }, // thuộc nhóm Toa thuốc của phiếu khám
  { route: "pharmacy/queue", method: "GET", needs: ["pharmacy.dispense"], allow: ["MANAGER", "PHARMACIST"] },
  { route: `pharmacy/visits/${ID}`, method: "GET", needs: ["pharmacy.dispense"], allow: ["MANAGER", "PHARMACIST"] },
  { route: "pharmacy/preview", method: "POST", needs: ["pharmacy.dispense"], allow: ["MANAGER", "PHARMACIST"] },
  { route: "pharmacy/sales", method: "GET", needs: ["pharmacy.dispense", "pharmacy.void"], allow: ["MANAGER", "PHARMACIST"] },
  { route: "pharmacy/sales", method: "POST", needs: ["pharmacy.dispense"], allow: ["MANAGER", "PHARMACIST"] },
  { route: `pharmacy/sales/${ID}/void`, method: "POST", needs: ["pharmacy.void"], allow: ["MANAGER"] },
  { route: `clinical/visits/${ID}/prescription`, method: "GET", needs: ["prescription.view"], allow: ["MANAGER", "DOCTOR", "PHARMACIST"] },
  { route: `clinical/visits/${ID}/national-prescription`, method: "GET", needs: ["prescription.view"], allow: ["MANAGER", "DOCTOR", "PHARMACIST"] },
  { route: `clinical/visits/${ID}/paraclinical-orders`, method: "GET", needs: ["paraclinical.view"], allow: ["MANAGER", "DOCTOR", "TECHNICIAN"] },
  { route: `clinical/patients/${ID}/body-sites`, method: "GET", needs: ["visit.clinical.view"], allow: ["MANAGER", "DOCTOR"] },
  { route: "reminders/revisits", method: "GET", needs: ["visit.view", "appointment.manage"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER", "PHARMACIST"] }, // D63
  { route: "reminders/revisits/upcoming", method: "GET", needs: ["visit.view", "appointment.manage"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER", "PHARMACIST"] }, // D63
  { route: "inventory/stock", method: "GET", needs: ["stock.view", "visit.write"], allow: ["MANAGER", "DOCTOR", "PHARMACIST", "STOREKEEPER"] }, // bác sĩ cần xem tồn khi kê toa (any-of)
  { route: "inventory/stock/card", method: "GET", needs: ["stock.view"], allow: ["MANAGER", "PHARMACIST", "STOREKEEPER"] },
  { route: "inventory/receipts", method: "GET", needs: ["stock.view"], allow: ["MANAGER", "PHARMACIST", "STOREKEEPER"] },
  { route: "inventory/receipts", method: "POST", needs: ["stock.receive"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: "inventory/receipts/ocr-parse", method: "POST", needs: ["stock.receive"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: "inventory/count", method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: `inventory/count/${ID}/confirm`, method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: "inventory/transfers", method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: "inventory/dispatch", method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: `inventory/receipts/${ID}/void`, method: "POST", needs: ["stock.receive"], allow: ["MANAGER", "STOREKEEPER"] }, // D59
  { route: `inventory/transfers/${ID}/void`, method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] }, // D59
  { route: `inventory/dispatch/${ID}/void`, method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] }, // D59
  { route: "inventory/locations", method: "POST", needs: ["stock.adjust"], allow: ["MANAGER", "STOREKEEPER"] },
  { route: "inventory/alerts", method: "GET", needs: ["stock.view"], allow: ["MANAGER", "PHARMACIST", "STOREKEEPER"] },
  { route: "inventory/reports/stock", method: "GET", needs: ["stock.view"], allow: ["MANAGER", "PHARMACIST", "STOREKEEPER"] },
  { route: "medicines", method: "GET", needs: ["catalog.view"], allow: ["MANAGER", "DOCTOR", "PHARMACIST", "STOREKEEPER"] },
  { route: "medicines", method: "POST", needs: ["catalog.manage", "stock.cost.view"], allow: ["MANAGER", "STOREKEEPER"] }, // thêm thuốc phải nhập giá nhập nên cần cả quyền xem giá vốn
  { route: "medicines", method: "PATCH", needs: ["catalog.manage"], allow: ["MANAGER", "PHARMACIST", "STOREKEEPER"] },
  { route: "medicines/lookup", method: "GET", needs: ["catalog.view"], allow: ["MANAGER", "DOCTOR", "PHARMACIST", "STOREKEEPER"] },
  { route: "addresses/provinces", method: "GET", needs: ["patient.view"], allow: ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER"] },
];
const ALL_ROLES = ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER", "PHARMACIST", "STOREKEEPER"];

describe("ma trận vai trò × route lâm sàng (enforce)", () => {
  for (const testCase of CASES) {
    it(`${testCase.method} /api/${testCase.route.replace(ID, ":id")} cần ${testCase.needs.join(" + ")}`, async () => {
      const routeModule = await load(join(API_ROOT, testCase.route.replace(ID, "[id]"), "route.ts"));
      const handler = routeModule[testCase.method]!;
      const call = () => handler(new Request(`http://localhost/api/${testCase.route}`, { method: testCase.method, body: testCase.method === "GET" ? undefined : "{}" }), { params: Promise.resolve({ id: ID }) });
      expect(handler.guardedBy).toEqual(testCase.needs);
      for (const role of ALL_ROLES) {
        as([role]);
        const response = await call();
        if (testCase.allow.includes(role)) expect(response.status, `${role} được gọi`).not.toBe(403);
        else expect(response.status, `${role} bị chặn`).toBe(403);
      }
      as([], true);
      expect((await call()).status, "chủ luôn được gọi").not.toBe(403);
      as([]);
      expect((await call()).status, "chưa gán vai trò bị chặn").toBe(403);
      mockedDoctor.mockResolvedValue(null);
      expect((await call()).status).toBe(401);
    });
  }

  it("chế độ off không đổi hành vi: vai trò thiếu quyền vẫn gọi được", async () => {
    vi.stubEnv("RBAC_MODE", "off");
    as(["STOREKEEPER"]);
    const routeModule = await load(join(API_ROOT, "clinical/patients/route.ts"));
    expect((await routeModule.POST!(new Request("http://localhost/api/clinical/patients", { method: "POST", body: "{}" }))).status).not.toBe(403);
  });
});
