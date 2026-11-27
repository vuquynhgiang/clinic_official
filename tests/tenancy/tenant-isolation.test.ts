import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

const tenant = createTenantPrisma(appUrl(), 10);
const prisma = tenant.client;
const admin = new Client({ connectionString: adminUrl() });
const A = randomUUID();
const B = randomUUID();

beforeAll(async () => {
  await buildTenancyDatabase();
  await admin.connect();
  for (const t of [A, B]) await admin.query("SELECT provision_tenant($1)", [t]);
}, 180_000);
afterAll(async () => { await tenant.close(); await admin.end(); });

describe("nền tảng nhiều tenant (RLS)", () => {
  it("mỗi tenant chỉ thấy dữ liệu của mình; cùng mã ở hai tenant được, trùng trong cùng tenant bị chặn", async () => {
    await runWithTenant(A, () => prisma.patient.create({ data: { patientCode: "BN-001", fullName: "An A" } }));
    await runWithTenant(B, () => prisma.patient.create({ data: { patientCode: "BN-001", fullName: "An B" } }));
    expect((await runWithTenant(A, () => prisma.patient.findMany())).map((p) => p.fullName)).toEqual(["An A"]);
    expect((await runWithTenant(B, () => prisma.patient.findMany())).map((p) => p.fullName)).toEqual(["An B"]);
    await expect(runWithTenant(A, () => prisma.patient.create({ data: { patientCode: "BN-001", fullName: "Trùng" } }))).rejects.toThrow();
  });

  it("$transaction dạng callback chạy trong tenant của người gọi; SQL thô cũng bị RLS ràng buộc", async () => {
    const count = await runWithTenant(A, () => prisma.$transaction(async (tx) => tx.patient.count()));
    expect(count).toBe(1);
    const [row] = await runWithTenant(B, () => prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM patients`);
    expect(row.n).toBe(1);
  });

  it("ghi hộ tenant khác bị RLS chặn", async () => {
    await expect(runWithTenant(A, () => prisma.$executeRaw`INSERT INTO patients (id, patient_code, full_name, tenant_id, updated_at) VALUES (gen_random_uuid(), 'LAU', 'x', ${B}::uuid, now())`)).rejects.toThrow(/row-level security/);
  });

  it("ngoài ngữ cảnh tenant thì lỗi to; không đặt tenant ở mức DB thì đóng cửa", async () => {
    expect(() => prisma.patient).toThrow("ngoài ngữ cảnh tenant");
    const raw = new Client({ connectionString: appUrl() });
    await raw.connect();
    expect((await raw.query("SELECT count(*)::int AS n FROM patients")).rows[0].n).toBe(0);
    await raw.end();
  });

  it("cấu hình phiên gài bằng SET bị xóa ở transaction kế (không rò qua pool)", async () => {
    await runWithTenant(A, () => prisma.$executeRawUnsafe("SET row_security = off"));
    for (let i = 0; i < 25; i += 1) expect((await runWithTenant(A, () => prisma.patient.findMany())).length).toBe(1);
  });

  it("dữ liệu nạp sẵn được sao cho từng tenant", async () => {
    const [a, b] = await Promise.all([A, B].map((t) => runWithTenant(t, () => prisma.treatmentForm.count())));
    expect(a).toBeGreaterThan(0);
    expect(b).toBe(a);
  });

  it("lược đồ: mọi bảng đều có tenant_id + RLS bật và FORCE, trừ đúng các bảng dùng chung (4 danh mục + tenants); không còn chỉ mục duy nhất nào chỉ gồm cột nghiệp vụ", async () => {
    const tables = (await admin.query(`
      SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
             EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped) AS has_tenant
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'`)).rows;
    const shared = tables.filter((t) => !t.has_tenant).map((t) => t.relname).sort();
    expect(shared).toEqual(["icd10_chapters", "icd10_codes", "national_drug_sync_state", "national_drugs", "provinces", "tenant_domains", "tenants", "wards"]);
    expect(tables.filter((t) => t.has_tenant && !(t.rls && t.forced)).map((t) => t.relname)).toEqual([]);

    const loose = (await admin.query(`
      SELECT i.indexrelid::regclass::text AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
      WHERE c.relname = ANY ($1) AND i.indisunique
        AND NOT EXISTS (SELECT 1 FROM unnest(i.indkey::int2[]) k(attnum) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum WHERE a.attname = 'tenant_id' OR a.atttypid = 'uuid'::regtype)`,
      [tables.filter((t) => t.has_tenant).map((t) => t.relname)])).rows;
    expect(loose).toEqual([]);
  });
});
