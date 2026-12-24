#!/usr/bin/env node
/**
 * Vòng đời một tenant trong database dùng chung (kế hoạch gộp, bước 7). Kết nối bằng vai trò QUẢN TRỊ (superuser):
 *
 *   TARGET_ADMIN_DATABASE_URL=... node scripts/tenancy/tenant.mjs provision --name "Phòng khám A" --host a.thclinic.vn \
 *        --owner-username chu --owner-display-name "Chủ phòng khám" [--service-key-env BIEN] [--tenant-id <uuid>]
 *        (mật khẩu chủ phòng khám lấy từ biến OWNER_PASSWORD, tối thiểu 12 ký tự; không có thì sinh ngẫu nhiên và in MỘT lần)
 *   ... tenant.mjs suspend --tenant-id <uuid>          tạm ngưng: proxy trả 404 cho mọi tên miền của tenant, dữ liệu giữ nguyên
 *   ... tenant.mjs resume  --tenant-id <uuid>
 *   ... tenant.mjs export  --tenant-id <uuid> --out <thư mục trống>      NDJSON từng bảng + manifest (số dòng, SHA-256); không có bí mật
 *   ... tenant.mjs delete  --tenant-id <uuid> --confirm <uuid> --export-dir <thư mục export>
 *        chỉ xóa khi tenant đang tạm ngưng VÀ bản export còn khớp dữ liệu hiện tại; xóa trong một transaction.
 *
 * Kho tệp (<FILE_STORAGE_ROOT>/<tenantId>/ hoặc tiền tố R2) KHÔNG do script này xóa: xóa tay sau khi xác nhận bản export.
 */
import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { encryptSecret } from "./secret-box.mjs";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKIP_EXPORT = new Set(["auth_sessions"]);
const q = (name) => `"${name.replace(/"/g, '""')}"`;
const fail = (message) => { throw new Error(message); };

async function withClient(url, fn) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (!(await client.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) fail("Cần kết nối bằng vai trò quản trị (superuser).");
    return await fn(client);
  } finally {
    await client.end();
  }
}

const tenantTables = async (client) => (await client.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`)).rows.map((r) => r.relname);

function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$16384$8$1$${salt.toString("hex")}$${scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex")}`;
}

export async function provisionTenant({ url, name, hosts, ownerUsername, ownerDisplayName, ownerPassword, serviceKey, tenantId = randomUUID() }) {
  if (!UUID.test(tenantId)) fail("--tenant-id phải là UUID.");
  if (!name || hosts.length === 0 || !ownerUsername) fail("Cần --name, ít nhất một --host và --owner-username.");
  if (/@/.test(ownerUsername)) fail("--owner-username không chứa @ (đăng nhập sẽ là tên@tên-miền).");
  const generated = !ownerPassword;
  const password = ownerPassword ?? randomBytes(12).toString("base64url");
  if (password.length < 12) fail("Mật khẩu chủ phòng khám tối thiểu 12 ký tự.");
  await withClient(url, async (client) => {
    await client.query("BEGIN");
    try {
      await client.query("INSERT INTO tenants (id, name, ecosystem_service_key_enc, storage_prefix, updated_at) VALUES ($1::uuid, $2, $3, $1::text, now())", [tenantId, name, serviceKey ? encryptSecret(serviceKey) : null]);
      for (const host of hosts) await client.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ($1, $2)", [host.toLowerCase(), tenantId]);
      await client.query("SELECT provision_tenant($1)", [tenantId]);
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await client.query("INSERT INTO doctor_accounts (id, username, display_name, password_hash, is_owner, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, true, now())", [ownerUsername, ownerDisplayName ?? ownerUsername, hashPassword(password)]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
  return { tenantId, hosts: hosts.map((h) => h.toLowerCase()), loginUsername: `${ownerUsername}@${hosts[0].toLowerCase().split(".")[0]}`, generatedPassword: generated ? password : undefined };
}

export async function setTenantStatus({ url, tenantId, status }) {
  await withClient(url, async (client) => {
    const result = await client.query("UPDATE tenants SET status = $2, updated_at = now() WHERE id = $1", [tenantId, status]);
    if (result.rowCount !== 1) fail("Không tìm thấy tenant.");
  });
}

export async function exportTenant({ url, tenantId, outDir }) {
  if (!UUID.test(tenantId)) fail("--tenant-id phải là UUID.");
  if (existsSync(outDir) && readdirSync(outDir).length > 0) fail("Thư mục xuất phải trống.");
  mkdirSync(outDir, { recursive: true });
  return withClient(url, async (client) => {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    try {
      const tenant = (await client.query("SELECT id, name, status FROM tenants WHERE id = $1", [tenantId])).rows[0];
      if (!tenant) fail("Không tìm thấy tenant.");
      const domains = (await client.query("SELECT host FROM tenant_domains WHERE owner_tenant_id = $1 ORDER BY host", [tenantId])).rows.map((r) => r.host);
      const manifest = { tenantId, name: tenant.name, status: tenant.status, domains, exportedAt: new Date().toISOString(), tables: {} };
      for (const table of (await tenantTables(client)).filter((t) => !SKIP_EXPORT.has(t))) {
        const file = path.join(outDir, `${table}.ndjson`);
        const out = createWriteStream(file);
        const hash = createHash("sha256");
        let rows = 0;
        await client.query(`DECLARE c NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS r FROM ${q(table)} t WHERE t.tenant_id = $1 ORDER BY 1`.replace("$1", `'${tenantId}'`));
        for (;;) {
          const batch = (await client.query("FETCH 1000 FROM c")).rows;
          if (batch.length === 0) break;
          for (const { r } of batch) { const line = `${r}\n`; hash.update(line); out.write(line); rows += 1; }
        }
        await client.query("CLOSE c");
        await new Promise((resolve) => out.end(resolve));
        manifest.tables[table] = { rows, sha256: hash.digest("hex") };
      }
      writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
      return manifest;
    } finally {
      await client.query("ROLLBACK");
    }
  });
}

export async function deleteTenant({ url, tenantId, confirm, exportDir }) {
  if (!UUID.test(tenantId)) fail("--tenant-id phải là UUID.");
  if (confirm !== tenantId) fail("--confirm phải nhắc lại đúng tenant-id.");
  const manifestPath = path.join(exportDir ?? "", "manifest.json");
  if (!exportDir || !existsSync(manifestPath)) fail("Cần --export-dir có manifest.json của bản export.");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.tenantId !== tenantId) fail("Bản export thuộc tenant khác.");
  return withClient(url, async (client) => {
    await client.query("BEGIN");
    try {
      await client.query("SET LOCAL session_replication_role = replica"); // sổ cái chặn DELETE bằng trigger; xóa tenant là ngoại lệ có chủ đích
      const tenant = (await client.query("SELECT status FROM tenants WHERE id = $1 FOR UPDATE", [tenantId])).rows[0];
      if (!tenant) fail("Không tìm thấy tenant.");
      if (tenant.status !== "SUSPENDED" && tenant.status !== "ARCHIVED") fail("Chỉ xóa tenant đang tạm ngưng (SUSPENDED) hoặc đã lưu trữ (ARCHIVED).");
      const deleted = {};
      for (const table of await tenantTables(client)) {
        const expected = manifest.tables[table];
        if (!SKIP_EXPORT.has(table)) {
          const rows = (await client.query(`SELECT count(*)::int AS n FROM ${q(table)} WHERE tenant_id = $1`, [tenantId])).rows[0].n;
          if (!expected || expected.rows !== rows) fail(`Bản export không còn khớp bảng ${table} (export ${expected?.rows ?? "thiếu"}, hiện ${rows}); hãy export lại.`);
        }
        deleted[table] = (await client.query(`DELETE FROM ${q(table)} WHERE tenant_id = $1`, [tenantId])).rowCount;
      }
      // session_replication_role = replica tắt cả trigger khóa ngoại nên ON DELETE CASCADE không chạy: xóa tên miền tường minh.
      await client.query("DELETE FROM tenant_domains WHERE owner_tenant_id = $1", [tenantId]);
      await client.query("DELETE FROM tenants WHERE id = $1", [tenantId]);
      for (const table of await tenantTables(client)) {
        const left = (await client.query(`SELECT count(*)::int AS n FROM ${q(table)} WHERE tenant_id = $1`, [tenantId])).rows[0].n;
        if (left) fail(`Còn ${left} dòng ở ${table} sau khi xóa.`);
      }
      await client.query("COMMIT");
      return { tenantId, deleted, note: `Kho tệp <FILE_STORAGE_ROOT>/${tenantId}/ (hoặc tiền tố R2) chưa bị xóa: xóa tay sau khi xác nhận bản export.` };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({ args: rest, options: {
    "tenant-id": { type: "string" }, name: { type: "string" }, host: { type: "string", multiple: true }, "owner-username": { type: "string" },
    "owner-display-name": { type: "string" }, "service-key-env": { type: "string" }, out: { type: "string" }, confirm: { type: "string" }, "export-dir": { type: "string" },
  } });
  const url = process.env.TARGET_ADMIN_DATABASE_URL;
  if (!url) fail("Cần TARGET_ADMIN_DATABASE_URL.");
  const tenantId = values["tenant-id"] ?? "";
  if (command === "provision") {
    const keyEnv = values["service-key-env"];
    if (keyEnv && !process.env[keyEnv]) fail(`Biến ${keyEnv} trống.`);
    const result = await provisionTenant({ url, name: values.name ?? "", hosts: values.host ?? [], ownerUsername: values["owner-username"] ?? "", ownerDisplayName: values["owner-display-name"], ownerPassword: process.env.OWNER_PASSWORD, serviceKey: keyEnv ? process.env[keyEnv] : undefined, tenantId: tenantId || undefined });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "suspend" || command === "resume") {
    await setTenantStatus({ url, tenantId, status: command === "suspend" ? "SUSPENDED" : "ACTIVE" });
    console.log(`Đã ${command === "suspend" ? "tạm ngưng" : "kích hoạt lại"} ${tenantId}.`);
  } else if (command === "export") {
    console.log(JSON.stringify(await exportTenant({ url, tenantId, outDir: values.out ?? "" }), null, 2));
  } else if (command === "delete") {
    console.log(JSON.stringify(await deleteTenant({ url, tenantId, confirm: values.confirm, exportDir: values["export-dir"] }), null, 2));
  } else {
    fail("Lệnh: provision | suspend | resume | export | delete (xem đầu file).");
  }
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên script thoát mà không chạy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
