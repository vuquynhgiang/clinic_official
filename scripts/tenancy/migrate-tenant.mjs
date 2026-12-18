#!/usr/bin/env node
/**
 * Chuyển MỘT database riêng của một tenant vào database dùng chung nhiều tenant (kế hoạch gộp, bước 6).
 *
 *   SOURCE_DATABASE_URL=...      database riêng hiện tại (chỉ ĐỌC, một snapshot nhất quán; nên tạm dừng ghi lúc chạy thật)
 *   TARGET_ADMIN_DATABASE_URL=...  database dùng chung, kết nối bằng vai trò QUẢN TRỊ (superuser), đã migrate + enable-rls.sql
 *   node scripts/tenancy/migrate-tenant.mjs --tenant-id <uuid> --name "Phòng khám A" --host a.thclinic.vn [--host ...]
 *        [--files-src storage/files --files-dst <thư mục kho tệp đích>] [--service-key-env TEN_BIEN_MOI_TRUONG] [--dry-run]
 *
 * Toàn bộ nạp + đối chiếu nằm trong MỘT transaction của database đích: đối chiếu lệch bất kỳ điều gì thì ROLLBACK, không để lại gì.
 * Dữ liệu chép bằng INSERT (sổ cái inventory_ledger chặn UPDATE/DELETE nên không gắn tenant_id tại chỗ).
 * Không chép auth_sessions (mọi người đăng nhập lại trên tên miền mới). Bảng dùng chung (tỉnh, phường, ICD-10) chỉ chép khi bảng đích còn trống.
 * --dry-run: nạp và đối chiếu đầy đủ rồi luôn ROLLBACK (diễn tập).
 */
import { cpSync, existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { encryptSecret } from "./secret-box.mjs";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");

const SKIP_TABLES = new Set(["auth_sessions", "_prisma_migrations"]);
const GLOBAL_TABLES = ["provinces", "wards", "icd10_chapters", "icd10_codes"];
/** Bảng dùng chung đồng bộ thẳng từ Ecosystem (national-drugs-sync.mjs) vào từng database: không chép từ nguồn. */
const SYNCED_GLOBAL_TABLES = ["national_drugs", "national_drug_sync_state"];
const BATCH = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const q = (name) => `"${name.replace(/"/g, '""')}"`;
const log = (...parts) => console.log(...parts);

function fail(message) { throw new Error(message); }

function folderStats(dir) {
  let files = 0, bytes = 0;
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full); else { files += 1; bytes += statSync(full).size; }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { files, bytes };
}

export async function migrateTenant(options) {
  const { sourceUrl, targetUrl, tenantId, name, hosts, filesSrc, filesDst, serviceKey, dryRun } = options;
  if (!UUID.test(tenantId)) fail("--tenant-id phải là UUID.");
  if (!name) fail("Thiếu --name.");
  if (hosts.length === 0) fail("Cần ít nhất một --host.");
  if (sourceUrl === targetUrl) fail("Nguồn và đích không được là cùng một database.");
  if (Boolean(filesSrc) !== Boolean(filesDst)) fail("--files-src và --files-dst phải đi cùng nhau.");

  const source = new pg.Client({ connectionString: sourceUrl });
  const target = new pg.Client({ connectionString: targetUrl });
  await source.connect();
  await target.connect();
  const report = { tenantId, dryRun, tables: {}, skipped: [...SKIP_TABLES], files: null, checks: [] };
  try {
    // --- Kiểm tra trước ---
    if (!(await target.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) fail("Kết nối đích phải là superuser (cần tắt kiểm tra khóa ngoại khi nạp).");
    const applied = async (client) => new Set((await client.query("SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL")).rows.map((r) => r.migration_name));
    const [sourceMigrations, targetMigrations] = [await applied(source), await applied(target)];
    const sourceOnly = [...sourceMigrations].filter((m) => !targetMigrations.has(m));
    if (sourceOnly.length) fail(`Nguồn có migration mà đích chưa có: ${sourceOnly.join(", ")}`);
    const missing = [...targetMigrations].filter((m) => !sourceMigrations.has(m) && !/_tenant_id_columns$|_tenants_table$|_tenant_domains$/.test(m));
    if (missing.length) fail(`Nguồn chưa có migration (hãy migrate nguồn trước): ${missing.join(", ")}`);

    const tenantTables = (await target.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`)).rows.map((r) => r.relname).filter((t) => !SKIP_TABLES.has(t));
    const untenanted = (await target.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)`)).rows.map((r) => r.relname);
    const allowedShared = new Set([...GLOBAL_TABLES, ...SYNCED_GLOBAL_TABLES, "tenants", "tenant_domains", "_prisma_migrations"]);
    const unexpected = untenanted.filter((t) => !allowedShared.has(t));
    if (unexpected.length || tenantTables.length === 0) fail(`Đích chưa có lược đồ nhiều tenant (bảng thiếu tenant_id: ${unexpected.join(", ") || "tất cả"}).`);
    const columns = async (client, table) => (await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position", [table])).rows.map((r) => r.column_name);

    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await target.query("BEGIN");
    await target.query("SET LOCAL session_replication_role = replica"); // nạp theo thứ tự bất kỳ; khóa ngoại được đối chiếu bằng truy vấn ở dưới

    if ((await target.query("SELECT 1 FROM tenants WHERE id = $1", [tenantId])).rowCount) fail("Tenant này đã tồn tại ở đích; không nạp chồng.");
    for (const host of hosts) if ((await target.query("SELECT 1 FROM tenant_domains WHERE host = $1", [host.toLowerCase()])).rowCount) fail(`Tên miền ${host} đã thuộc một tenant.`);
    await target.query("INSERT INTO tenants (id, name, ecosystem_service_key_enc, storage_prefix, updated_at) VALUES ($1::uuid, $2, $3, $1::text, now())", [tenantId, name, serviceKey ? encryptSecret(serviceKey) : null]);
    for (const host of hosts) await target.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ($1, $2)", [host.toLowerCase(), tenantId]);

    // --- Nạp dữ liệu ---
    const load = async (table, withTenant) => {
      const [sourceCols, targetCols] = [await columns(source, table), await columns(target, table)];
      const common = targetCols.filter((c) => c !== "tenant_id" && sourceCols.includes(c));
      const notNullMissing = (await target.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL AND column_name <> 'tenant_id'`, [table])).rows.map((r) => r.column_name).filter((c) => !common.includes(c));
      if (notNullMissing.length) fail(`Bảng ${table}: nguồn thiếu cột bắt buộc ${notNullMissing.join(", ")}`);
      const list = common.map(q).join(", ");
      const cursor = `c_${table}`;
      await source.query(`DECLARE ${q(cursor)} NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS r FROM ${q(table)} t`);
      let count = 0;
      for (;;) {
        const { rows } = await source.query(`FETCH ${BATCH} FROM ${q(cursor)}`);
        if (rows.length === 0) break;
        const json = `[${rows.map((r) => r.r).join(",")}]`; // không parse: giữ nguyên độ chính xác số lớn
        const sql = withTenant
          ? `INSERT INTO ${q(table)} (tenant_id, ${list}) SELECT $2::uuid, ${list} FROM jsonb_populate_recordset(null::${q(table)}, $1::jsonb)`
          : `INSERT INTO ${q(table)} (${list}) SELECT ${list} FROM jsonb_populate_recordset(null::${q(table)}, $1::jsonb) ON CONFLICT DO NOTHING`;
        await target.query(sql, withTenant ? [json, tenantId] : [json]);
        count += rows.length;
      }
      await source.query(`CLOSE ${q(cursor)}`);
      return count;
    };

    for (const table of GLOBAL_TABLES) {
      const empty = (await target.query(`SELECT NOT EXISTS (SELECT 1 FROM ${q(table)}) AS empty`)).rows[0].empty;
      if (empty) report.tables[table] = { loaded: await load(table, false), global: true };
      else report.tables[table] = { loaded: 0, global: true, note: "đích đã có dữ liệu, giữ nguyên" };
    }
    for (const table of tenantTables) report.tables[table] = { loaded: await load(table, true) };
    log(`Đã nạp ${tenantTables.length} bảng.`);

    // --- Đối chiếu ---
    const problems = [];
    const digest = (where) => (table) => `SELECT count(*)::int AS n, md5(coalesce(string_agg(r, E'\\n' ORDER BY r), '')) AS h FROM (SELECT ((to_jsonb(t)) - 'tenant_id')::text AS r FROM ${q(table)} t ${where}) s`;
    for (const table of tenantTables) {
      const a = (await source.query(digest("")(table))).rows[0];
      const b = (await target.query(`${digest("WHERE t.tenant_id = $1")(table)}`, [tenantId])).rows[0];
      report.tables[table].sourceRows = a.n;
      report.tables[table].targetRows = b.n;
      if (a.n !== b.n) problems.push(`${table}: số dòng nguồn ${a.n} ≠ đích ${b.n}`);
      else if (a.h !== b.h) problems.push(`${table}: nội dung khác nhau (checksum)`);
    }
    report.checks.push("số dòng + checksum nội dung từng bảng");

    // Khóa ngoại: không dòng nào mồ côi hay trỏ sang tenant khác.
    const fks = (await target.query(`SELECT con.conname, con.conrelid::regclass::text AS child, con.confrelid::regclass::text AS parent,
        (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS ccols,
        (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS pcols
      FROM pg_constraint con WHERE con.contype = 'f' AND con.connamespace = 'public'::regnamespace`)).rows;
    for (const fk of fks) {
      const child = fk.child.replace(/"/g, "");
      if (!tenantTables.includes(child)) continue;
      const parent = fk.parent.replace(/"/g, "");
      const parentScoped = tenantTables.includes(parent) ? "AND p.tenant_id = c.tenant_id" : "";
      const on = fk.ccols.map((c, i) => `p.${q(fk.pcols[i])} = c.${q(c)}`).join(" AND ");
      const notNull = fk.ccols.map((c) => `c.${q(c)} IS NOT NULL`).join(" AND ");
      const orphans = (await target.query(`SELECT count(*)::int AS n FROM ${q(child)} c WHERE c.tenant_id = $1 AND ${notNull} AND NOT EXISTS (SELECT 1 FROM ${q(parent)} p WHERE ${on} ${parentScoped})`, [tenantId])).rows[0].n;
      if (orphans) problems.push(`khóa ngoại ${fk.conname}: ${orphans} dòng mồ côi hoặc trỏ sang tenant khác`);
    }
    report.checks.push(`${fks.length} khóa ngoại`);

    // Bất biến sổ cái: tồn từng lô = tổng sổ cái; và bằng đúng tồn của nguồn.
    const mismatch = (await target.query(`SELECT count(*)::int AS n FROM (
        SELECT s.qty_on_hand, COALESCE(l.total, 0) AS total FROM stock_by_location s
        LEFT JOIN (SELECT location_id, medicine_id, lot_id, sum(qty_delta) AS total FROM inventory_ledger WHERE tenant_id = $1 GROUP BY 1,2,3) l
          ON l.location_id = s.location_id AND l.medicine_id = s.medicine_id AND l.lot_id = s.lot_id
        WHERE s.tenant_id = $1 AND s.qty_on_hand <> COALESCE(l.total, 0)
        UNION ALL
        SELECT 0, l.total FROM (SELECT location_id, medicine_id, lot_id, sum(qty_delta) AS total FROM inventory_ledger WHERE tenant_id = $1 GROUP BY 1,2,3) l
        WHERE l.total <> 0 AND NOT EXISTS (SELECT 1 FROM stock_by_location s WHERE s.tenant_id = $1 AND s.location_id = l.location_id AND s.medicine_id = l.medicine_id AND s.lot_id = l.lot_id)) x`, [tenantId])).rows[0].n;
    if (mismatch) problems.push(`sổ cái ≠ tồn kho ở ${mismatch} lô`);
    const totals = async (client, where, params) => (await client.query(`SELECT COALESCE(sum(qty_on_hand), 0)::bigint::text AS qty, count(*)::int AS n FROM stock_by_location ${where}`, params)).rows[0];
    const [stockA, stockB] = [await totals(source, "", []), await totals(target, "WHERE tenant_id = $1", [tenantId])];
    if (stockA.qty !== stockB.qty || stockA.n !== stockB.n) problems.push(`tổng tồn kho nguồn ${stockA.qty}/${stockA.n} ≠ đích ${stockB.qty}/${stockB.n}`);
    report.checks.push("bất biến sổ cái = tồn kho, tổng tồn kho khớp nguồn");

    // Mã phiếu / bộ đếm: giá trị lớn nhất khớp nguồn để mã kế tiếp không trùng.
    for (const [table, column] of [["inventory_document_code_sequences", "last_number"], ["patient_code_sequences", "last_number"], ["pharmacy_sale_sequences", "last_number"], ["queue_number_sequences", "last_number"]]) {
      if (!tenantTables.includes(table)) continue;
      const [a, b] = [(await source.query(`SELECT COALESCE(sum(${q(column)}), 0)::text AS v FROM ${q(table)}`)).rows[0].v, (await target.query(`SELECT COALESCE(sum(${q(column)}), 0)::text AS v FROM ${q(table)} WHERE tenant_id = $1`, [tenantId])).rows[0].v];
      if (a !== b) problems.push(`bộ đếm ${table}: nguồn ${a} ≠ đích ${b}`);
    }
    report.checks.push("bộ đếm cấp mã");

    // Kho tệp (chỉ kho cục bộ): chép sang thư mục có tiền tố tenant, kiểm tra số tệp và dung lượng.
    if (filesSrc) {
      const before = folderStats(filesSrc);
      const dest = path.join(filesDst, tenantId);
      if (!dryRun && before.files > 0) {
        cpSync(filesSrc, dest, { recursive: true, force: false, errorOnExist: false });
        const after = folderStats(dest);
        if (after.files !== before.files || after.bytes !== before.bytes) problems.push(`kho tệp: nguồn ${before.files} tệp/${before.bytes}B ≠ đích ${after.files}/${after.bytes}`);
      }
      report.files = { ...before, copied: !dryRun };
      report.checks.push("kho tệp");
    }

    if (problems.length) { report.problems = problems; throw Object.assign(new Error(`Đối chiếu lệch, đã hủy (ROLLBACK):\n - ${problems.join("\n - ")}`), { report }); }
    if (dryRun) { await target.query("ROLLBACK"); report.result = "DRY_RUN_OK_ROLLED_BACK"; }
    else { await target.query("COMMIT"); report.result = "COMMITTED"; }
    return report;
  } catch (error) {
    await target.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await source.query("ROLLBACK").catch(() => {});
    await source.end();
    await target.end();
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    "tenant-id": { type: "string" }, name: { type: "string" }, host: { type: "string", multiple: true },
    "files-src": { type: "string" }, "files-dst": { type: "string" }, "service-key-env": { type: "string" }, "dry-run": { type: "boolean" },
  } });
  const sourceUrl = process.env.SOURCE_DATABASE_URL, targetUrl = process.env.TARGET_ADMIN_DATABASE_URL;
  if (!sourceUrl || !targetUrl) fail("Cần SOURCE_DATABASE_URL và TARGET_ADMIN_DATABASE_URL.");
  const serviceKey = values["service-key-env"] ? process.env[values["service-key-env"]] : undefined;
  if (values["service-key-env"] && !serviceKey) fail(`Biến môi trường ${values["service-key-env"]} trống.`);
  const report = await migrateTenant({ sourceUrl, targetUrl, tenantId: values["tenant-id"] ?? "", name: values.name ?? "", hosts: values.host ?? [], filesSrc: values["files-src"], filesDst: values["files-dst"], serviceKey, dryRun: Boolean(values["dry-run"]) });
  log(JSON.stringify(report, null, 2));
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên script thoát mà không chạy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
