#!/usr/bin/env node
/**
 * Rà soát an toàn của database dùng chung nhiều tenant (kế hoạch gộp, bước 7). Chỉ đọc.
 *
 *   TARGET_ADMIN_DATABASE_URL=...  node scripts/tenancy/audit.mjs [--app-role thclinic_app]
 *
 * Thoát mã 1 nếu có lỗi (level "error"). Chạy sau mỗi lần migrate/cấp tenant và định kỳ trên production.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");
const q = (name) => `"${name.replace(/"/g, '""')}"`;
const GLOBAL_TABLES = new Set(["provinces", "wards", "icd10_chapters", "icd10_codes", "national_drugs", "national_drug_sync_state", "tenants", "tenant_domains", "_prisma_migrations"]);

export async function auditTenancy(connectionString, appRole = "thclinic_app") {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const findings = [];
  const add = (level, message) => findings.push({ level, message });
  try {
    const role = (await client.query("SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = $1", [appRole])).rows[0];
    if (!role) { add("error", `Không có vai trò ứng dụng ${appRole}.`); return { ok: false, findings }; }
    if (role.rolsuper) add("error", `${appRole} là superuser (bỏ qua RLS).`);
    if (role.rolbypassrls) add("error", `${appRole} có BYPASSRLS.`);
    if (role.rolcreatedb || role.rolcreaterole) add("error", `${appRole} có quyền tạo database/vai trò.`);

    const tables = (await client.query(`SELECT c.oid, c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced, pg_get_userbyid(c.relowner) AS owner,
        EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped) AS has_tenant
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`)).rows;
    const tenantTables = tables.filter((t) => t.has_tenant);

    for (const t of tables) {
      if (t.owner === appRole) add("error", `${appRole} là chủ bảng ${t.relname} (chủ bảng không bị RLS ràng buộc nếu thiếu FORCE).`);
      if (!t.has_tenant && !GLOBAL_TABLES.has(t.relname)) add("error", `Bảng ${t.relname} không có tenant_id và không nằm trong danh sách bảng dùng chung.`);
    }
    for (const t of tenantTables) {
      if (!t.rls || !t.forced) add("error", `Bảng ${t.relname}: RLS ${t.rls ? "bật" : "TẮT"}, FORCE ${t.forced ? "bật" : "TẮT"}.`);
    }

    const policies = (await client.query("SELECT tablename, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation'")).rows;
    const byTable = new Map(policies.map((p) => [p.tablename, p]));
    for (const t of tenantTables) {
      const policy = byTable.get(t.relname);
      if (!policy) add("error", `Bảng ${t.relname}: thiếu policy tenant_isolation.`);
      else if (!/app_tenant\(\)/.test(policy.qual ?? "") || !/app_tenant\(\)/.test(policy.with_check ?? "")) add("error", `Bảng ${t.relname}: policy không ràng buộc theo app_tenant() ở cả USING và WITH CHECK.`);
    }

    const columns = (await client.query(`SELECT c.relname, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum WHERE n.nspname = 'public' AND c.relkind = 'r'`)).rows;
    for (const c of columns) {
      if (!c.attnotnull) add("error", `Bảng ${c.relname}: tenant_id cho phép NULL.`);
      if (!/app_tenant_default\(\)/.test(c.def ?? "")) add("error", `Bảng ${c.relname}: tenant_id thiếu DEFAULT app_tenant_default().`);
    }

    // Quyền của vai trò ứng dụng: chỉ SELECT/INSERT/UPDATE/DELETE; không TRUNCATE/TRIGGER/REFERENCES; bảng tenants chỉ đọc.
    for (const t of tables) {
      for (const privilege of ["TRUNCATE", "TRIGGER", "REFERENCES"]) {
        if ((await client.query("SELECT has_table_privilege($1, $2, $3) AS ok", [appRole, t.relname, privilege])).rows[0].ok) add("error", `${appRole} có quyền ${privilege} trên ${t.relname}.`);
      }
    }
    // Bảng dùng chung (không tenant_id) chỉ được đọc: ghi được thì một phòng khám sửa được dữ liệu của mọi phòng khám.
    for (const t of tables.filter((table) => GLOBAL_TABLES.has(table.relname) && table.relname !== "_prisma_migrations").map((table) => table.relname)) {
      for (const privilege of ["INSERT", "UPDATE", "DELETE"]) {
        if ((await client.query("SELECT has_table_privilege($1, $2, $3) AS ok", [appRole, t, privilege])).rows[0].ok) add("error", `${appRole} có quyền ${privilege} trên ${t} (bảng dùng chung, chỉ được đọc).`);
      }
    }
    if ((await client.query("SELECT has_schema_privilege($1, 'public', 'CREATE') AS ok", [appRole])).rows[0].ok) add("error", `${appRole} tạo được đối tượng trong schema public.`);
    if ((await client.query("SELECT has_function_privilege($1, 'provision_tenant(uuid)', 'EXECUTE') AS ok", [appRole])).rows[0].ok) add("error", `${appRole} gọi được provision_tenant (đường ghi chéo tenant).`);

    // Sổ cái chỉ ghi thêm: phải có trigger chặn UPDATE và DELETE.
    const triggers = (await client.query(`SELECT tgtype FROM pg_trigger WHERE tgrelid = 'inventory_ledger'::regclass AND NOT tgisinternal AND tgenabled <> 'D'`)).rows;
    if (!triggers.some((t) => t.tgtype & 16)) add("error", "inventory_ledger thiếu trigger chặn UPDATE.");
    if (!triggers.some((t) => t.tgtype & 8)) add("error", "inventory_ledger thiếu trigger chặn DELETE.");

    // Bất biến sổ cái cho MỌI tenant.
    const ledger = (await client.query(`SELECT count(*)::int AS n FROM (
        SELECT COALESCE(s.tenant_id, l.tenant_id) AS tenant_id FROM stock_by_location s
        FULL JOIN (SELECT tenant_id, location_id, medicine_id, lot_id, sum(qty_delta) AS total FROM inventory_ledger GROUP BY 1,2,3,4) l
          ON l.tenant_id = s.tenant_id AND l.location_id = s.location_id AND l.medicine_id = s.medicine_id AND l.lot_id = s.lot_id
        WHERE COALESCE(s.qty_on_hand, 0) <> COALESCE(l.total, 0)) x`)).rows[0].n;
    if (ledger) add("error", `Sổ cái ≠ tồn kho ở ${ledger} lô (tính trên mọi tenant).`);

    // Tham chiếu chéo tenant qua khóa ngoại.
    const fks = (await client.query(`SELECT con.conname, con.conrelid::regclass::text AS child, con.confrelid::regclass::text AS parent,
        (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS ccols,
        (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS pcols
      FROM pg_constraint con WHERE con.contype = 'f' AND con.connamespace = 'public'::regnamespace`)).rows;
    const tenantNames = new Set(tenantTables.map((t) => t.relname));
    let cross = 0;
    for (const fk of fks) {
      const child = fk.child.replace(/"/g, ""), parent = fk.parent.replace(/"/g, "");
      if (!tenantNames.has(child) || !tenantNames.has(parent)) continue;
      const on = fk.ccols.map((c, i) => `p.${q(fk.pcols[i])} = c.${q(c)}`).join(" AND ");
      const n = (await client.query(`SELECT count(*)::int AS n FROM ${q(child)} c JOIN ${q(parent)} p ON ${on} WHERE p.tenant_id <> c.tenant_id`)).rows[0].n;
      if (n) { cross += n; add("error", `Khóa ngoại ${fk.conname}: ${n} dòng ${child} trỏ sang dòng của tenant khác.`); }
    }

    const noDomain = (await client.query("SELECT count(*)::int AS n FROM tenants t WHERE t.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM tenant_domains d WHERE d.owner_tenant_id = t.id)")).rows[0].n;
    if (noDomain) add("warn", `${noDomain} tenant hoạt động chưa có tên miền (không truy cập được).`);

    return { ok: !findings.some((f) => f.level === "error"), findings, summary: { tenantTables: tenantTables.length, foreignKeysChecked: fks.length, crossTenantRows: cross } };
  } finally {
    await client.end();
  }
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên script thoát mà không chạy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { "app-role": { type: "string" } } });
  const url = process.env.TARGET_ADMIN_DATABASE_URL;
  if (!url) { console.error("Cần TARGET_ADMIN_DATABASE_URL."); process.exit(1); }
  auditTenancy(url, values["app-role"] ?? "thclinic_app").then((result) => {
    for (const f of result.findings) console.log(`[${f.level}] ${f.message}`);
    console.log(result.ok ? `ĐẠT (${JSON.stringify(result.summary)})` : "KHÔNG ĐẠT");
    process.exit(result.ok ? 0 : 1);
  }).catch((error) => { console.error(error.message); process.exit(1); });
}
