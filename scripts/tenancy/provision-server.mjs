#!/usr/bin/env node
/**
 * Dịch vụ cấp phát tenant cho nền tảng (Ecosystem). Chạy RIÊNG, ngoài tiến trình web của TH Clinic, vì cần quyền ghi
 * `tenants`/`tenant_domains` và gọi `provision_tenant` mà vai trò ứng dụng cố ý không có.
 *
 *   TARGET_ADMIN_DATABASE_URL=...  PROVISION_TOKEN=<≥32 ký tự>  TENANT_CONFIG_KEY=...  [PORT=4010] \
 *     node scripts/tenancy/provision-server.mjs
 *
 *   POST /provision   Authorization: Bearer <PROVISION_TOKEN>
 *     { tenantId, name, host, ownerUsername, ownerDisplayName?, ownerPasswordHash, ownerExternalSubject?, serviceKey? }
 *     ownerExternalSubject: id thành viên chủ bên Ecosystem (tenant_users.id), gắn vào tài khoản chủ để đăng nhập một lần (SSO)
 *     vào đúng tài khoản này thay vì tạo tài khoản thứ hai.
 *     Idempotent theo tenantId: tenant đã có thì cập nhật tên, khóa dịch vụ và mật khẩu chủ (Ecosystem là nơi chủ đặt mật khẩu).
 *   POST /status      { tenantId, status: ACTIVE | SUSPENDED | ARCHIVED }  (SUSPENDED: chỉ xem; ARCHIVED: không phục vụ, ADR D48)
 *   POST /national-drugs/sync    kéo danh mục thuốc dùng chung từ Ecosystem ngay (nút "Đồng bộ ngay" của Super Admin);
 *                                cần ECOSYSTEM_URL, xác thực ngược lại Ecosystem bằng chính PROVISION_TOKEN. 409 nếu đang chạy.
 *   GET  /national-drugs/status  số thuốc trong bản sao, lần chạy gần nhất, lỗi gần nhất
 *   GET  /health
 *
 * Mật khẩu không đi qua dịch vụ này ở dạng rõ: nhận sẵn băm scrypt cùng định dạng với `src/server/auth/domain/password.ts`.
 * Không ghi log nội dung yêu cầu (có khóa dịch vụ và băm mật khẩu).
 */
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { encryptSecret } from "./secret-box.mjs";
import { nationalDrugSyncStatus, syncNationalDrugs, SyncRunningError } from "./national-drugs-sync.mjs";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const USERNAME = /^[a-z0-9._-]{3,100}$/;
const SCRYPT_HASH = /^scrypt\$\d{4,9}\$\d{1,2}\$\d{1,2}\$[0-9a-f]{16,128}\$[0-9a-f]{64,256}$/;
const STATUSES = new Set(["ACTIVE", "SUSPENDED", "ARCHIVED"]);
const MAX_BODY = 16 * 1024;

export class ProvisionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (message) => new ProvisionError(400, "VALIDATION", message);

export function validateProvisionInput(input) {
  const body = input && typeof input === "object" ? input : {};
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const tenantId = text(body.tenantId).toLowerCase();
  const name = text(body.name);
  const host = text(body.host).toLowerCase();
  const ownerUsername = text(body.ownerUsername).toLowerCase();
  const ownerDisplayName = text(body.ownerDisplayName) || ownerUsername;
  const ownerPasswordHash = text(body.ownerPasswordHash);
  const serviceKey = body.serviceKey === undefined || body.serviceKey === null ? null : text(body.serviceKey);
  const ownerExternalSubject = body.ownerExternalSubject === undefined || body.ownerExternalSubject === null ? null : text(body.ownerExternalSubject).toLowerCase();
  if (!UUID.test(tenantId)) throw bad("tenantId phải là UUID.");
  if (!name || name.length > 200) throw bad("name phải có 1–200 ký tự.");
  if (!HOST.test(host)) throw bad("host không hợp lệ.");
  if (!USERNAME.test(ownerUsername)) throw bad("ownerUsername chỉ gồm a-z 0-9 . _ - (3–100 ký tự).");
  if (ownerDisplayName.length > 200) throw bad("ownerDisplayName quá dài.");
  if (!SCRYPT_HASH.test(ownerPasswordHash)) throw bad("ownerPasswordHash phải là băm scrypt đúng định dạng.");
  if (serviceKey !== null && (serviceKey.length < 20 || serviceKey.length > 200)) throw bad("serviceKey phải dài 20–200 ký tự.");
  if (ownerExternalSubject !== null && !UUID.test(ownerExternalSubject)) throw bad("ownerExternalSubject phải là UUID.");
  return { tenantId, name, host, ownerUsername, ownerDisplayName, ownerPasswordHash, ownerExternalSubject, serviceKey };
}

async function withAdmin(url, fn) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (!(await client.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) throw new Error("Cần kết nối bằng vai trò quản trị.");
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Cấp phát (hoặc cập nhật) một tenant từ nền tảng. Trả `{ created, tenantId, host, loginUsername }`. */
export async function provisionFromPlatform(url, rawInput) {
  const input = validateProvisionInput(rawInput);
  const { tenantId, name, host, ownerUsername, ownerDisplayName, ownerPasswordHash, ownerExternalSubject, serviceKey } = input;
  return withAdmin(url, async (client) => {
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`provision:${tenantId}`]);
      const existing = (await client.query("SELECT id FROM tenants WHERE id = $1::uuid", [tenantId])).rows[0];
      const domainOwner = (await client.query("SELECT owner_tenant_id FROM tenant_domains WHERE host = $1", [host])).rows[0]?.owner_tenant_id;
      if (domainOwner && domainOwner !== tenantId) throw new ProvisionError(409, "HOST_TAKEN", "Tên miền đã thuộc tenant khác.");

      if (existing) {
        await client.query("UPDATE tenants SET name = $2, ecosystem_service_key_enc = COALESCE($3, ecosystem_service_key_enc), updated_at = now() WHERE id = $1::uuid", [tenantId, name, serviceKey ? encryptSecret(serviceKey) : null]);
        if (!domainOwner) await client.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ($1, $2)", [host, tenantId]);
        const owner = (await client.query("SELECT id, username FROM doctor_accounts WHERE tenant_id = $1::uuid AND is_owner ORDER BY created_at LIMIT 1", [tenantId])).rows[0];
        if (owner) {
          await client.query("UPDATE doctor_accounts SET password_hash = $2, external_subject = COALESCE($3, external_subject), updated_at = now() WHERE id = $1", [owner.id, ownerPasswordHash, ownerExternalSubject]);
          await client.query("UPDATE auth_sessions SET revoked_at = now() WHERE doctor_id = $1 AND revoked_at IS NULL", [owner.id]); // đổi mật khẩu thì thu hồi phiên cũ
        } else {
          await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
          await client.query("INSERT INTO doctor_accounts (id, username, display_name, password_hash, is_owner, external_subject, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, true, $4, now())", [ownerUsername, ownerDisplayName, ownerPasswordHash, ownerExternalSubject]);
        }
        await client.query("COMMIT");
        return { created: false, tenantId, host, loginUsername: `${owner?.username ?? ownerUsername}@${host.split(".")[0]}` };
      }

      await client.query("INSERT INTO tenants (id, name, ecosystem_service_key_enc, storage_prefix, updated_at) VALUES ($1::uuid, $2, $3, $1::text, now())", [tenantId, name, serviceKey ? encryptSecret(serviceKey) : null]);
      await client.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ($1, $2)", [host, tenantId]);
      await client.query("SELECT provision_tenant($1)", [tenantId]);
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await client.query("INSERT INTO doctor_accounts (id, username, display_name, password_hash, is_owner, external_subject, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, true, $4, now())", [ownerUsername, ownerDisplayName, ownerPasswordHash, ownerExternalSubject]);
      await client.query("COMMIT");
      return { created: true, tenantId, host, loginUsername: `${ownerUsername}@${host.split(".")[0]}` };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}

export async function setStatusFromPlatform(url, rawInput) {
  const tenantId = typeof rawInput?.tenantId === "string" ? rawInput.tenantId.toLowerCase() : "";
  if (!UUID.test(tenantId)) throw bad("tenantId phải là UUID.");
  if (!STATUSES.has(rawInput?.status)) throw bad("status phải là ACTIVE, SUSPENDED hoặc ARCHIVED.");
  return withAdmin(url, async (client) => {
    const result = await client.query("UPDATE tenants SET status = $2, updated_at = now() WHERE id = $1::uuid", [tenantId, rawInput.status]);
    if (result.rowCount !== 1) throw new ProvisionError(404, "NOT_FOUND", "Không tìm thấy tenant.");
    return { tenantId, status: rawInput.status };
  });
}

function authorized(header, token) {
  const given = Buffer.from(typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ProvisionError(413, "TOO_LARGE", "Yêu cầu quá lớn.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw bad("Nội dung không phải JSON.");
  }
}

async function syncDrugsFromPlatform(databaseUrl, ecosystemUrl, token, fetchFn) {
  if (!ecosystemUrl) throw new ProvisionError(503, "NOT_CONFIGURED", "Dịch vụ cấp phát chưa đặt ECOSYSTEM_URL.");
  try {
    const result = await syncNationalDrugs({ url: databaseUrl, ecosystemUrl, bearer: token, fetchFn });
    return { ...result, status: await nationalDrugSyncStatus(databaseUrl) };
  } catch (error) {
    if (error instanceof SyncRunningError) throw new ProvisionError(409, "SYNC_RUNNING", error.message);
    throw new ProvisionError(502, "SYNC_FAILED", error instanceof Error ? error.message : "Đồng bộ thất bại.");
  }
}

export function createProvisionServer({ databaseUrl, token, ecosystemUrl, fetchFn = fetch }) {
  if (!token || token.length < 32) throw new Error("PROVISION_TOKEN cần tối thiểu 32 ký tự.");
  return createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(body));
    };
    try {
      if (request.method === "GET" && request.url === "/health") return send(200, { ok: true });
      if (!authorized(request.headers.authorization, token)) return send(401, { error: "UNAUTHORIZED" });
      if (request.method === "POST" && request.url === "/provision") return send(200, await provisionFromPlatform(databaseUrl, await readJson(request)));
      if (request.method === "POST" && request.url === "/status") return send(200, await setStatusFromPlatform(databaseUrl, await readJson(request)));
      if (request.method === "POST" && request.url === "/national-drugs/sync") return send(200, await syncDrugsFromPlatform(databaseUrl, ecosystemUrl, token, fetchFn));
      if (request.method === "GET" && request.url === "/national-drugs/status") return send(200, await nationalDrugSyncStatus(databaseUrl));
      return send(404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof ProvisionError) return send(error.status, { error: error.code, message: error.message });
      console.error("provision_failed", error instanceof Error ? error.message : "unknown"); // không log nội dung yêu cầu
      return send(500, { error: "INTERNAL" });
    }
  });
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên server không khởi động.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const databaseUrl = process.env.TARGET_ADMIN_DATABASE_URL;
  if (!databaseUrl) { console.error("Cần TARGET_ADMIN_DATABASE_URL."); process.exit(1); }
  const server = createProvisionServer({ databaseUrl, token: process.env.PROVISION_TOKEN ?? "", ecosystemUrl: process.env.ECOSYSTEM_URL });
  server.listen(Number(process.env.PORT ?? 4010), () => console.log(`provision-server lắng nghe cổng ${process.env.PORT ?? 4010}`));
}
