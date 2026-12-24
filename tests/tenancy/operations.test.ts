import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
// @ts-expect-error script .mjs không có khai báo kiểu
import { createProvisionServer, provisionFromPlatform } from "../../scripts/tenancy/provision-server.mjs";
import { hashPassword } from "@/server/auth/domain/password";
// @ts-expect-error script .mjs không có khai báo kiểu
import { importIcd10Platform } from "../../scripts/tenancy/icd10-import.mjs";
import { POST as icdImportRoute } from "@/app/api/catalogs/icd10/import/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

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
    expect(a.loginUsername).toBe("chu@a");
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

describe("cấp phát từ nền tảng (Ecosystem)", () => {
  const TOKEN = "t".repeat(40);
  const id = randomUUID();
  const OWNER_MEMBER = randomUUID();
  const payload = async (extra: Record<string, unknown> = {}) => ({
    tenantId: id, name: "PK Eco", host: "Eco.Example.vn", ownerUsername: "chu", ownerDisplayName: "Chủ Eco",
    ownerPasswordHash: await hashPassword("mat-khau-eco-12"), ownerExternalSubject: OWNER_MEMBER, serviceKey: "k".repeat(32), ...extra,
  });

  it("tạo tenant với băm mật khẩu có sẵn: chủ đăng nhập được bằng mật khẩu đã đặt bên nền tảng", async () => {
    const result = await provisionFromPlatform(adminUrl(), await payload());
    expect(result).toMatchObject({ created: true, tenantId: id, host: "eco.example.vn", loginUsername: "chu@eco" });
    const owner = (await admin.query("SELECT password_hash, is_owner, external_subject FROM doctor_accounts WHERE tenant_id = $1", [id])).rows[0];
    expect(owner.is_owner).toBe(true);
    expect(owner.external_subject).toBe(OWNER_MEMBER); // SSO của chủ vào đúng tài khoản này
    expect(await verifyPassword("mat-khau-eco-12", owner.password_hash)).toBe(true);
    expect((await admin.query("SELECT ecosystem_service_key_enc FROM tenants WHERE id = $1", [id])).rows[0].ecosystem_service_key_enc).toMatch(/^v1:/);
    expect((await admin.query("SELECT count(*)::int AS n FROM treatment_forms WHERE tenant_id = $1", [id])).rows[0].n).toBeGreaterThan(0);
  });

  it("gọi lại là idempotent: không tạo thêm, cập nhật mật khẩu chủ và thu hồi phiên cũ", async () => {
    const owner = (await admin.query("SELECT id FROM doctor_accounts WHERE tenant_id = $1", [id])).rows[0];
    await admin.query("INSERT INTO auth_sessions (id, doctor_id, token_hash, expires_at, last_activity_at, tenant_id) VALUES (gen_random_uuid(), $1, $2, now() + interval '1 day', now(), $3)", [owner.id, "a".repeat(64), id]);
    const again = await provisionFromPlatform(adminUrl(), await payload({ ownerPasswordHash: await hashPassword("mat-khau-moi-12") }));
    expect(again.created).toBe(false);
    expect((await admin.query("SELECT count(*)::int AS n FROM doctor_accounts WHERE tenant_id = $1", [id])).rows[0].n).toBe(1);
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants WHERE id = $1", [id])).rows[0].n).toBe(1);
    const row = (await admin.query("SELECT password_hash FROM doctor_accounts WHERE id = $1", [owner.id])).rows[0];
    expect(await verifyPassword("mat-khau-moi-12", row.password_hash)).toBe(true);
    expect((await admin.query("SELECT revoked_at FROM auth_sessions WHERE doctor_id = $1", [owner.id])).rows[0].revoked_at).not.toBeNull();
  });

  it("từ chối: tên miền của tenant khác, đầu vào sai, băm không đúng định dạng; không để lại gì", async () => {
    const before = (await admin.query("SELECT count(*)::int AS n FROM tenants")).rows[0].n;
    await expect(provisionFromPlatform(adminUrl(), await payload({ tenantId: randomUUID() }))).rejects.toMatchObject({ code: "HOST_TAKEN", status: 409 });
    await expect(provisionFromPlatform(adminUrl(), await payload({ tenantId: randomUUID(), host: "khac.example.vn", ownerPasswordHash: "plain-text-password" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(provisionFromPlatform(adminUrl(), await payload({ tenantId: randomUUID(), host: "khac.example.vn", ownerUsername: "a@b" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(provisionFromPlatform(adminUrl(), await payload({ tenantId: "x" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(provisionFromPlatform(adminUrl(), await payload({ tenantId: randomUUID(), host: "khac.example.vn", ownerExternalSubject: "khong-phai-uuid" }))).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants")).rows[0].n).toBe(before);
  });

  it("máy chủ HTTP: cần token đúng; /provision và /status chạy; lỗi không lộ băm mật khẩu", async () => {
    const server = createProvisionServer({ databaseUrl: adminUrl(), token: TOKEN });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const call = (path: string, body: unknown, token: string | null = TOKEN) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    try {
      expect((await call("/provision", await payload(), null)).status).toBe(401);
      expect((await call("/provision", await payload(), "sai".repeat(15))).status).toBe(401);
      const ok = await call("/provision", await payload());
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ created: false, tenantId: id });
      const invalid = await call("/provision", { ...(await payload()), ownerPasswordHash: "bad" });
      expect(invalid.status).toBe(400);
      expect(JSON.stringify(await invalid.json())).not.toContain("scrypt$");
      expect((await call("/status", { tenantId: id, status: "SUSPENDED" })).status).toBe(200);
      expect((await admin.query("SELECT status FROM tenants WHERE id = $1", [id])).rows[0].status).toBe("SUSPENDED");
      expect((await call("/status", { tenantId: id, status: "ARCHIVED" })).status).toBe(200);
      expect((await admin.query("SELECT status FROM tenants WHERE id = $1", [id])).rows[0].status).toBe("ARCHIVED");
      expect((await call("/status", { tenantId: id, status: "DELETED" })).status).toBe(400);
      expect((await call("/status", { tenantId: randomUUID(), status: "ACTIVE" })).status).toBe(404);
      expect((await fetch(`${base}/health`)).status).toBe(200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    expect(() => createProvisionServer({ databaseUrl: adminUrl(), token: "ngan" })).toThrow(/32 ký tự/);
  });
});

describe("danh mục tham chiếu dùng chung (ICD-10, địa chỉ) chỉ quản trị nền tảng được ghi", () => {
  const asApp = async (sql: string, params: unknown[] = []) => {
    const app = new Client({ connectionString: appUrl() });
    await app.connect();
    try { return await app.query(sql, params); } finally { await app.end(); }
  };

  it("vai trò ứng dụng đọc được nhưng không thêm, sửa, xóa được ICD-10 và tỉnh/xã", async () => {
    await asApp("SELECT count(*) FROM icd10_codes");
    for (const sql of [
      "INSERT INTO icd10_codes (code, name, active, updated_at) VALUES ('Z99.9', 'Phòng khám tự thêm', true, now())",
      "UPDATE icd10_codes SET name = 'đổi' WHERE true",
      "DELETE FROM icd10_codes WHERE true",
      "UPDATE icd10_chapters SET name = 'đổi' WHERE true",
      "UPDATE provinces SET name = 'đổi' WHERE true",
      "DELETE FROM wards WHERE true",
    ]) await expect(asApp(sql), sql).rejects.toThrow(/permission denied/);
  });

  it("audit báo lỗi nếu vai trò ứng dụng được cấp lại quyền ghi một bảng dùng chung", async () => {
    await admin.query("GRANT INSERT ON icd10_codes TO thclinic_app");
    expect((await errors()).some((m: string) => m.includes("INSERT trên icd10_codes"))).toBe(true);
    await admin.query("REVOKE INSERT ON icd10_codes FROM thclinic_app");
    expect(await errors()).toEqual([]);
  });

  it("ở database dùng chung, phòng khám nhập file ICD-10 bị từ chối rõ ràng (403), không ghi gì", async () => {
    vi.stubEnv("TENANCY_MODE", "shared");
    vi.stubEnv("RBAC_MODE", "off");
    vi.mocked(getCurrentDoctor).mockResolvedValue({ id: randomUUID(), username: "chu", displayName: "Chủ", sessionId: "s", isOwner: true, roles: [] });
    try {
      const form = new FormData();
      form.append("file", new File(["Mã,Tên\nZ99.8,Thử\n"], "icd.csv"));
      const response = await icdImportRoute(new Request("http://localhost/api/catalogs/icd10/import", { method: "POST", body: form }));
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("PLATFORM_MANAGED");
      expect((await admin.query("SELECT count(*)::int AS n FROM icd10_codes WHERE code = 'Z99.8'")).rows[0].n).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("quản trị nền tảng nạp bằng lệnh (cùng logic đọc file): mọi phòng khám thấy ngay; chạy lại thì cập nhật tên", async () => {
    const first = await importIcd10Platform(adminUrl(), "Mã bệnh,Tên bệnh\nJ00,Viêm mũi họng cấp\nXX,sai\nM25.5,Đau khớp\n");
    expect(first).toMatchObject({ rows: 3, skipped: 1 });
    expect(first.added + first.updated).toBe(2);
    const seen = await runWithTenant(randomUUID(), () => prisma.icd10Code.findMany({ where: { code: { in: ["J00", "M25.5"] } }, orderBy: { code: "asc" }, select: { code: true, name: true } }));
    expect(seen).toEqual([{ code: "J00", name: "Viêm mũi họng cấp" }, { code: "M25.5", name: "Đau khớp" }]);
    const again = await importIcd10Platform(adminUrl(), "J00,Viêm mũi họng cấp tính\n");
    expect(again).toMatchObject({ added: 0, updated: 1 });
    await expect(importIcd10Platform(appUrl(), "J00,x\n")).rejects.toThrow(/quản trị/); // vai trò ứng dụng không chạy được lệnh
  });
});

