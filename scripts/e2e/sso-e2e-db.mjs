// Tạo lại DB dùng chung TH Clinic `thclinic_sso_e2e` cho kiểm thử SSO đầu-cuối, trên cụm của DATABASE_URL trong .env.test.
// In ra các biến (dạng shell `export`) cho scripts/e2e/sso-e2e.sh. Chỉ xóa đúng DB tên này.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";

const pg = createRequire(`${process.cwd()}/package.json`)("pg");
const DB = "thclinic_sso_e2e";
const base = readFileSync(".env.test", "utf8").match(/^DATABASE_URL="?([^"\n]+)"?/m)[1];
const url = (db, user, pass) => { const u = new URL(base); u.pathname = `/${db}`; u.search = ""; if (user) { u.username = user; u.password = pass; } return u.toString(); };

const root = new pg.Client({ connectionString: url("postgres") });
await root.connect();
if (!(await root.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) throw new Error("Cần vai trò superuser trên cụm test.");
await root.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
await root.query(`CREATE DATABASE ${DB}`);
await root.end();

const admin = url(DB);
const migrate = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: admin }, encoding: "utf8" });
if (migrate.status !== 0) { console.error(migrate.stdout, migrate.stderr); throw new Error("migrate deploy thất bại"); }
const appPass = randomBytes(18).toString("base64url");
const db = new pg.Client({ connectionString: admin });
await db.connect();
await db.query(readFileSync("prisma/tenancy/enable-rls.sql", "utf8"));
await db.query(`ALTER ROLE thclinic_app LOGIN PASSWORD '${appPass}'`);
await db.end();

// Ecosystem: DB riêng `medpharma_sso_e2e` trên cụm của DB test Ecosystem (tạo lại mỗi lần), để dữ liệu e2e không lẫn vào
// DB test dùng cho jest. Các vai trò (app_tenant, app_platform) là của cụm nên dùng lại được.
const ECO_DB = "medpharma_sso_e2e";
const ecoOut = {};
if (process.env.DATABASE_URL_ADMIN) {
  const swap = (raw) => { const u = new URL(raw); u.pathname = `/${ECO_DB}`; return u.toString(); };
  const ecoRoot = new URL(process.env.DATABASE_URL_ADMIN); ecoRoot.pathname = "/postgres";
  const c = new pg.Client({ connectionString: ecoRoot.toString() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${ECO_DB} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${ECO_DB}`);
  await c.end();
  for (const key of ["DATABASE_URL_ADMIN", "DATABASE_URL_TENANT", "DATABASE_URL_PLATFORM"]) if (process.env[key]) ecoOut[key] = swap(process.env[key]);
}

const out = { ...ecoOut, TH_ADMIN_DB: admin, TH_APP_DB: url(DB, "thclinic_app", appPass), TENANT_CONFIG_KEY: randomBytes(32).toString("base64"), PROVISION_TOKEN: randomBytes(32).toString("base64url") };
for (const [k, v] of Object.entries(out)) console.log(`export ${k}='${v}'`);
