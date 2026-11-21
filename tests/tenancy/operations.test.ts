import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyPassword } from "@/server/auth/domain/password";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { fingerprintLedgerCommand, parseLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { resetTenantRateLimits, takeTenantSlot, tenantRateLimit } from "@/server/tenancy/tenant-rate-limit";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
// @ts-expect-error script .mjs không có khai báo kiểu
import { auditTenancy } from "../../scripts/tenancy/audit.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { deleteTenant, exportTenant, provisionTenant, setTenantStatus } from "../../scripts/tenancy/tenant.mjs";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

process.env.TENANT_CONFIG_KEY = randomBytes(32).toString("base64");
const admin = new Client({ connectionString: adminUrl() });
const tenant = createTenantPrisma(appUrl(), 5);
const prisma = tenant.client;

beforeAll(async () => { await buildTenancyDatabase(); await admin.connect(); }, 180_000);
afterAll(async () => { await tenant.close(); await admin.end(); });

const errors = async () => (await auditTenancy(adminUrl())).findings.filter((f: { level: string }) => f.level === "error").map((f: { message: string }) => f.message);

describe("rà soát an toàn (audit)", () => {
  it("database dựng đúng quy trình thì đạt, không lỗi nào", async () => {
    const result = await auditTenancy(adminUrl());
    expect(result.findings.filter((f: { level: string }) => f.level === "error")).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary.tenantTables).toBeGreaterThanOrEqual(70);
  });

  it("phát hiện: tắt RLS, thêm TRUNCATE, cho ứng dụng gọi provision_tenant, bỏ policy, tồn kho lệch sổ cái", async () => {
    await admin.query("ALTER TABLE patients DISABLE ROW LEVEL SECURITY");
    expect(await errors()).toContain("Bảng patients: RLS TẮT, FORCE bật.");
    await admin.query("ALTER TABLE patients ENABLE ROW LEVEL SECURITY");

    await admin.query("GRANT TRUNCATE ON patients TO thclinic_app");
    expect(await errors()).toContain("thclinic_app có quyền TRUNCATE trên patients.");
    await admin.query("REVOKE TRUNCATE ON patients FROM thclinic_app");

    await admin.query("GRANT EXECUTE ON FUNCTION provision_tenant(uuid) TO thclinic_app");
    expect((await errors()).some((m: string) => m.includes("provision_tenant"))).toBe(true);
    await admin.query("REVOKE ALL ON FUNCTION provision_tenant(uuid) FROM thclinic_app");

    await admin.query("DROP POLICY tenant_isolation ON patients");
    expect(await errors()).toContain("Bảng patients: thiếu policy tenant_isolation.");
    await admin.query("CREATE POLICY tenant_isolation ON patients USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())");

    expect(await errors()).toEqual([]); // khôi phục xong thì sạch lại
  });
});

describe("cấp, tạm ngưng, xuất và xóa tenant", () => {
  const dirs: string[] = [];
  const outDir = () => { const d = mkdtempSync(path.join(tmpdir(), "thc-export-")); dirs.push(d); return d; };
  let A = "";
  let B = "";

  async function seed(tenantId: string, code: string) {
    await runWithTenant(tenantId, async () => {
      await prisma.patient.create({ data: { patientCode: code, fullName: `BN ${code}` } });
      const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE" } });
      const location = await prisma.location.create({ data: { code: "KHO-1", warehouse: "Kho", storageType: "THUONG" } });
      const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "L1" } });
      const command = parseLedgerCommand({ type: "NHAP", locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyDelta: 10, idempotencyKey: "K1", performedBy: "t" });
      await new PrismaInventoryRepository(prisma).postLedgerEntry(command, fingerprintLedgerCommand(command));
    });
  }

  it("cấp tenant: tenant, tên miền, dữ liệu nạp sẵn, tài khoản chủ đăng nhập được; trùng tên miền bị chặn và không để lại gì", async () => {
    const a = await provisionTenant({ url: adminUrl(), name: "PK A", hosts: ["A.example.vn"], ownerUsername: "chu", ownerDisplayName: "Chủ A", ownerPassword: "mat-khau-dai-12" });
    A = a.tenantId;
    expect(a.loginUsername).toBe("chu@a.example.vn");
    expect(a.generatedPassword).toBeUndefined();
    const b = await provisionTenant({ url: adminUrl(), name: "PK B", hosts: ["b.example.vn"], ownerUsername: "chu" });
    B = b.tenantId;
    expect(b.generatedPassword).toMatch(/^[\w-]{16}$/);

    const owner = (await admin.query("SELECT password_hash, is_owner FROM doctor_accounts WHERE tenant_id = $1 AND username = 'chu'", [A])).rows[0];
    expect(owner.is_owner).toBe(true);
    expect(await verifyPassword("mat-khau-dai-12", owner.password_hash)).toBe(true);
    expect((await admin.query("SELECT count(*)::int AS n FROM treatment_forms WHERE tenant_id = $1", [A])).rows[0].n).toBeGreaterThan(0);

    const before = (await admin.query("SELECT count(*)::int AS n FROM tenants")).rows[0].n;
    await expect(provisionTenant({ url: adminUrl(), name: "Trùng", hosts: ["a.example.vn"], ownerUsername: "x", ownerPassword: "mat-khau-dai-12" })).rejects.toThrow(/duplicate key/);
    await expect(provisionTenant({ url: adminUrl(), name: "Yếu", hosts: ["c.example.vn"], ownerUsername: "x", ownerPassword: "ngan" })).rejects.toThrow(/12 ký tự/);
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants")).rows[0].n).toBe(before);
    await seed(A, "BN-A");
    await seed(B, "BN-B");
  });

  it("xuất: NDJSON từng bảng + manifest số dòng/SHA-256, chỉ dữ liệu của tenant, không bí mật; thư mục phải trống", async () => {
    const dir = outDir();
    const manifest = await exportTenant({ url: adminUrl(), tenantId: A, outDir: dir });
    expect(manifest.tables.patients.rows).toBe(1);
    expect(manifest.tables.inventory_ledger.rows).toBe(1);
    expect(manifest.tables.auth_sessions).toBeUndefined();
    expect(manifest.tables.patients.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(manifest)).not.toContain("ecosystem_service_key");
    expect(manifest.domains).toEqual(["a.example.vn"]);
    await expect(exportTenant({ url: adminUrl(), tenantId: A, outDir: dir })).rejects.toThrow(/trống/);
  });

  it("xóa: từ chối khi chưa tạm ngưng, sai xác nhận, export cũ lệch dữ liệu hoặc export của tenant khác", async () => {
    const dir = outDir();
    await exportTenant({ url: adminUrl(), tenantId: A, outDir: dir });
    await expect(deleteTenant({ url: adminUrl(), tenantId: A, confirm: A, exportDir: dir })).rejects.toThrow(/tạm ngưng/);
    await setTenantStatus({ url: adminUrl(), tenantId: A, status: "SUSPENDED" });
    await expect(deleteTenant({ url: adminUrl(), tenantId: A, confirm: B, exportDir: dir })).rejects.toThrow(/nhắc lại/);
    const otherDir = outDir();
    await exportTenant({ url: adminUrl(), tenantId: B, outDir: otherDir });
    await expect(deleteTenant({ url: adminUrl(), tenantId: A, confirm: A, exportDir: otherDir })).rejects.toThrow(/tenant khác/);
    await runWithTenant(A, () => prisma.patient.create({ data: { patientCode: "BN-A2", fullName: "Thêm sau export" } }));
    await expect(deleteTenant({ url: adminUrl(), tenantId: A, confirm: A, exportDir: dir })).rejects.toThrow(/không còn khớp/);
    expect((await admin.query("SELECT count(*)::int AS n FROM patients WHERE tenant_id = $1", [A])).rows[0].n).toBe(2);
  });

  it("xóa thật: sạch mọi dòng của tenant (kể cả sổ cái), không đụng tenant khác, trigger sổ cái vẫn còn, audit vẫn đạt", async () => {
    const dir = outDir();
    await exportTenant({ url: adminUrl(), tenantId: A, outDir: dir });
    const result = await deleteTenant({ url: adminUrl(), tenantId: A, confirm: A, exportDir: dir });
    expect(result.deleted.inventory_ledger).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants WHERE id = $1", [A])).rows[0].n).toBe(0);
    expect((await admin.query("SELECT count(*)::int AS n FROM tenant_domains WHERE host = 'a.example.vn'")).rows[0].n).toBe(0);
    expect((await admin.query("SELECT count(*)::int AS n FROM patients WHERE tenant_id = $1", [A])).rows[0].n).toBe(0);
    expect((await admin.query("SELECT count(*)::int AS n FROM inventory_ledger WHERE tenant_id = $1", [B])).rows[0].n).toBe(1);
    await expect(admin.query("DELETE FROM inventory_ledger WHERE tenant_id = $1", [B])).rejects.toThrow();
    expect(await errors()).toEqual([]);
  });
});

describe("giới hạn tốc độ theo tenant", () => {
  it("mỗi tenant có cửa sổ riêng; vượt thì từ chối kèm Retry-After; sang cửa sổ mới thì cho lại; 0 là tắt", () => {
    resetTenantRateLimits();
    const [x, y] = [randomUUID(), randomUUID()];
    expect([1, 2, 3].map(() => takeTenantSlot(x, 3, 1_000).allowed)).toEqual([true, true, true]);
    const blocked = takeTenantSlot(x, 3, 1_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(takeTenantSlot(y, 3, 1_000).allowed).toBe(true); // tenant khác không bị ảnh hưởng
    expect(takeTenantSlot(x, 3, 1_000 + 60_000).allowed).toBe(true);
    expect(takeTenantSlot(x, 0, 1_000).allowed).toBe(true);
  });
  it("đọc cấu hình: mặc định 3000, số nguyên không âm, giá trị rác về mặc định", () => {
    expect(tenantRateLimit({})).toBe(3000);
    expect(tenantRateLimit({ TENANT_RATE_LIMIT_PER_MINUTE: "50" })).toBe(50);
    expect(tenantRateLimit({ TENANT_RATE_LIMIT_PER_MINUTE: "0" })).toBe(0);
    expect(tenantRateLimit({ TENANT_RATE_LIMIT_PER_MINUTE: "-1" })).toBe(3000);
    expect(tenantRateLimit({ TENANT_RATE_LIMIT_PER_MINUTE: "abc" })).toBe(3000);
  });
});
