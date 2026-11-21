import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { assertSafeTestDatabase } from "../inventory/test-database";

/** Database riêng `thclinic_tenancy_test` (không đụng `thclinic_test` của các test khác): migrate đủ lược đồ rồi áp prisma/tenancy/enable-rls.sql. */
const NAME = "thclinic_tenancy_test";

function baseUrl(): string {
  assertSafeTestDatabase(); // chỉ chạy khi DATABASE_URL (.env.test) trỏ tới thclinic_test local
  return process.env.DATABASE_URL!;
}
const withDb = (name: string, user?: string) => {
  const u = new URL(baseUrl());
  u.pathname = `/${name}`;
  if (user) { u.username = user; u.password = user; }
  return u.toString();
};

export const adminUrl = () => withDb(NAME);
export const appUrl = () => withDb(NAME, "thclinic_app");

export async function buildTenancyDatabase(): Promise<void> {
  const root = new Client({ connectionString: withDb("postgres") });
  await root.connect();
  await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await root.query(`CREATE DATABASE ${NAME}`);
  await root.end();

  const migrate = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: adminUrl() }, stdio: "ignore" });
  if (migrate.status !== 0) throw new Error("migrate deploy thất bại");

  const db = new Client({ connectionString: adminUrl() });
  await db.connect();
  await db.query(readFileSync("prisma/tenancy/enable-rls.sql", "utf8"));
  await db.query("ALTER ROLE thclinic_app PASSWORD 'thclinic_app'");
  await db.end();
}
