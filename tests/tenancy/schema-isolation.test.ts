import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

/**
 * Test cách ly sinh TỰ ĐỘNG từ lược đồ: với MỖI bảng có tenant_id, tenant A có một dòng; tenant B không đọc, không sửa, không xóa
 * được dòng đó; tenant A vẫn thấy. Bảng mới thêm sau này tự được kiểm tra (không cần viết thêm test).
 */
const A = randomUUID();
const B = randomUUID();
const admin = new Client({ connectionString: adminUrl() });
const tables: string[] = [];
const skipped: Array<{ table: string; reason: string }> = [];

/** Giá trị riêng cho cột có CHECK mà giá trị mặc định tự sinh không thỏa. */
const OVERRIDES: Record<string, Record<string, string>> = {
  national_prescriptions: { code: "'ABCDE1234567-c'", group_code: "'c'" },
  storage_nodes: { kind: "'ZONE'" },
  storage_climate_logs: { temperature_c: "20", humidity_pct: "50" },
  visit_payments: { method: "'CASH'" },
};

type Column = { column_name: string; data_type: string; udt_name: string };
function valueFor(column: Column, enumFirst: Map<string, string>): string {
  switch (column.data_type) {
    case "uuid": return "gen_random_uuid()";
    case "integer": case "bigint": case "smallint": case "numeric": case "double precision": case "real": return "1";
    case "boolean": return "false";
    case "date": return "current_date";
    case "timestamp with time zone": case "timestamp without time zone": return "now()";
    case "jsonb": case "json": return "'{}'";
    case "ARRAY": return "'{}'";
    case "bytea": return "'\\x'::bytea";
    case "USER-DEFINED": return `'${enumFirst.get(column.udt_name) ?? ""}'`;
    default: return "'x'";
  }
}

beforeAll(async () => {
  await buildTenancyDatabase();
  await admin.connect();
  const enumFirst = new Map<string, string>((await admin.query("SELECT DISTINCT ON (t.typname) t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid ORDER BY t.typname, e.enumsortorder")).rows.map((r) => [r.typname, r.enumlabel]));
  const names: string[] = (await admin.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenant_id' ORDER BY table_name`)).rows.map((r) => r.table_name);
  await admin.query("SET session_replication_role = replica"); // bỏ qua khóa ngoại: mục tiêu là thử RLS, không dựng dữ liệu hợp lệ
  for (const table of names) {
    const columns: Column[] = (await admin.query(`SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER' AND column_name <> 'tenant_id'`, [table])).rows;
    const overrides = OVERRIDES[table] ?? {};
    const given = new Set(columns.map((c) => c.column_name));
    const names2 = ["tenant_id", ...columns.map((c) => `"${c.column_name}"`), ...Object.keys(overrides).filter((c) => !given.has(c)).map((c) => `"${c}"`)];
    const values = [`'${A}'`, ...columns.map((c) => overrides[c.column_name] ?? valueFor(c, enumFirst)), ...Object.entries(overrides).filter(([c]) => !given.has(c)).map(([, v]) => v)];
    try {
      await admin.query(`INSERT INTO "${table}" (${names2.join(", ")}) VALUES (${values.join(", ")})`);
      tables.push(table);
    } catch (error) {
      skipped.push({ table, reason: (error as Error).message });
    }
  }
}, 180_000);
afterAll(async () => { await admin.end(); });

async function asTenant<T>(tenant: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: appUrl() });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT app_begin($1::uuid)", [tenant]);
    const result = await fn(client);
    await client.query("ROLLBACK");
    return result;
  } finally {
    await client.end();
  }
}

describe("cách ly theo lược đồ", () => {
  it("dựng được dòng thử cho (gần) mọi bảng của tenant", () => {
    expect(skipped, `Không dựng được dòng thử cho: ${JSON.stringify(skipped, null, 1)}`).toEqual([]);
    expect(tables.length).toBeGreaterThanOrEqual(70);
  });

  it("tenant B không đọc, sửa hay xóa được dòng của tenant A ở bất kỳ bảng nào; tenant A vẫn thấy", async () => {
    const leaks: string[] = [];
    await asTenant(B, async (client) => {
      for (const table of tables) {
        const count = (await client.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n;
        if (count !== 0) leaks.push(`${table}: B đọc được ${count} dòng`);
        const updated = await client.query(`UPDATE "${table}" SET tenant_id = tenant_id`);
        if (updated.rowCount !== 0) leaks.push(`${table}: B sửa được ${updated.rowCount} dòng`);
        const deleted = await client.query(`DELETE FROM "${table}"`).catch(() => ({ rowCount: 0 })); // sổ cái chặn xóa bằng trigger: vẫn không được xóa
        if (deleted.rowCount !== 0) leaks.push(`${table}: B xóa được ${deleted.rowCount} dòng`);
      }
    });
    expect(leaks).toEqual([]);
    await asTenant(A, async (client) => {
      for (const table of tables) expect((await client.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n, table).toBe(1);
    });
  });

  it("không đặt tenant thì không bảng nào lộ dòng nào", async () => {
    const client = new Client({ connectionString: appUrl() });
    await client.connect();
    try {
      for (const table of tables) expect((await client.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n, table).toBe(0);
    } finally { await client.end(); }
  });
});
