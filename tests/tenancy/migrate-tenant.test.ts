import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { fingerprintLedgerCommand, parseLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { decryptSecret } from "@/server/tenancy/secret-box";
// @ts-expect-error script .mjs không có khai báo kiểu
import { migrateTenant } from "../../scripts/tenancy/migrate-tenant.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { encryptSecret as encryptSecretMjs } from "../../scripts/tenancy/secret-box.mjs";
import { adminUrl, buildTenancyDatabase } from "./tenancy-database";

/** Chuyển một database riêng vào database dùng chung (bước 6): nạp đủ, đối chiếu, từ chối nạp chồng, hủy sạch khi lệch, diễn tập không để lại gì. */
const SOURCE = "thclinic_tenancy_source";
const sourceUrl = () => { const u = new URL(adminUrl()); u.pathname = `/${SOURCE}`; return u.toString(); };

const KEY = randomBytes(32).toString("base64");
const TENANT = randomUUID();
const admin = new Client({ connectionString: adminUrl() });
let filesSrc = "";
let filesDst = "";

async function build(): Promise<void> {
  const root = new Client({ connectionString: (() => { const u = new URL(adminUrl()); u.pathname = "/postgres"; return u.toString(); })() });
  await root.connect();
  await root.query(`DROP DATABASE IF EXISTS ${SOURCE} WITH (FORCE)`);
  await root.query(`CREATE DATABASE ${SOURCE}`);
  await root.end();
  const migrate = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: sourceUrl() }, stdio: "ignore" });
  if (migrate.status !== 0) throw new Error("migrate deploy nguồn thất bại");
}

beforeAll(async () => {
  await buildTenancyDatabase();
  await build();
  process.env.TENANT_CONFIG_KEY = KEY;
  // Dữ liệu ở nguồn (database riêng, chế độ một tenant): bệnh nhân, thuốc, vị trí, lô và vài bút toán sổ cái.
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: sourceUrl() }) });
  try {
    await prisma.patient.create({ data: { patientCode: "BN-001", fullName: "Nguyễn Văn A" } });
    await prisma.patient.create({ data: { patientCode: "BN-002", fullName: "Trần Thị B", birthYear: 1990 } });
    const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE" } });
    const location = await prisma.location.create({ data: { code: "KHO-1", warehouse: "Kho chính", storageType: "THUONG" } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-1" } });
    const repo = new PrismaInventoryRepository(prisma);
    for (const [n, qty] of [[1, 100], [2, 50], [3, -30]] as const) {
      const command = parseLedgerCommand({ type: qty > 0 ? "NHAP" : "XUAT", locationId: location.id, medicineId: medicine.id, lotId: lot.id, qtyDelta: qty, idempotencyKey: `K-${n}`, performedBy: "test" });
      await repo.postLedgerEntry(command, fingerprintLedgerCommand(command));
    }
    await prisma.patientCodeSequence.create({ data: { sequenceDate: new Date("2026-11-01"), lastNumber: 7 } });
  } finally {
    await prisma.$disconnect();
  }
  filesSrc = mkdtempSync(path.join(tmpdir(), "thc-src-"));
  filesDst = mkdtempSync(path.join(tmpdir(), "thc-dst-"));
  mkdirSync(path.join(filesSrc, "visits"));
  writeFileSync(path.join(filesSrc, "visits", "a.png"), "anh-a");
  await admin.connect();
}, 240_000);
afterAll(async () => { await admin.end(); });

const base = () => ({ sourceUrl: sourceUrl(), targetUrl: adminUrl(), tenantId: TENANT, name: "Phòng khám Thử", hosts: ["thu.example.vn"], filesSrc, filesDst, serviceKey: undefined as string | undefined, dryRun: false });
const targetCount = async (table: string) => (await admin.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [TENANT])).rows[0].n;

describe("chuyển một tenant vào database dùng chung", () => {
  it("diễn tập (--dry-run) nạp và đối chiếu đủ rồi hủy: không để lại tenant, dữ liệu hay tệp", async () => {
    const report = await migrateTenant({ ...base(), dryRun: true });
    expect(report.result).toBe("DRY_RUN_OK_ROLLED_BACK");
    expect(report.tables.patients).toMatchObject({ sourceRows: 2, targetRows: 2 });
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants WHERE id = $1", [TENANT])).rows[0].n).toBe(0);
    expect(await targetCount("patients")).toBe(0);
    expect(await targetCount("inventory_ledger")).toBe(0);
  });

  it("đối chiếu lệch (tồn kho nguồn không khớp sổ cái) thì hủy sạch, không nạp gì", async () => {
    const src = new Client({ connectionString: sourceUrl() });
    await src.connect();
    await src.query("UPDATE stock_by_location SET qty_on_hand = qty_on_hand + 1");
    await src.end();
    await expect(migrateTenant(base())).rejects.toThrow(/sổ cái ≠ tồn kho/);
    expect((await admin.query("SELECT count(*)::int AS n FROM tenants WHERE id = $1", [TENANT])).rows[0].n).toBe(0);
    expect(await targetCount("patients")).toBe(0);
    const fix = new Client({ connectionString: sourceUrl() });
    await fix.connect();
    await fix.query("UPDATE stock_by_location SET qty_on_hand = qty_on_hand - 1");
    await fix.end();
  });

  it("chạy thật: nạp đủ dòng, giữ nguyên bút toán sổ cái và số dư, chép tệp có tiền tố tenant, ghi tên miền và khóa dịch vụ đã mã hóa", async () => {
    const report = await migrateTenant({ ...base(), serviceKey: "service-key-xyz" });
    expect(report.result).toBe("COMMITTED");
    expect(await targetCount("patients")).toBe(2);
    expect(await targetCount("inventory_ledger")).toBe(3);
    expect((await admin.query("SELECT qty_on_hand FROM stock_by_location WHERE tenant_id = $1", [TENANT])).rows[0].qty_on_hand).toBe(120);
    expect((await admin.query("SELECT last_number FROM patient_code_sequences WHERE tenant_id = $1", [TENANT])).rows[0].last_number).toBe(7);
    expect(readFileSync(path.join(filesDst, TENANT, "visits", "a.png"), "utf8")).toBe("anh-a");
    const row = (await admin.query("SELECT t.ecosystem_service_key_enc AS enc, d.host FROM tenants t JOIN tenant_domains d ON d.owner_tenant_id = t.id WHERE t.id = $1", [TENANT])).rows[0];
    expect(row.host).toBe("thu.example.vn");
    expect(decryptSecret(row.enc, { TENANT_CONFIG_KEY: KEY })).toBe("service-key-xyz");
  });

  it("không nạp chồng cùng tenant hoặc cùng tên miền", async () => {
    await expect(migrateTenant(base())).rejects.toThrow(/đã tồn tại/);
    await expect(migrateTenant({ ...base(), tenantId: randomUUID() })).rejects.toThrow(/đã thuộc một tenant/);
  });

  it("bản mã hóa của script khớp với src/server/tenancy/secret-box", () => {
    expect(decryptSecret(encryptSecretMjs("abc", { TENANT_CONFIG_KEY: KEY }), { TENANT_CONFIG_KEY: KEY })).toBe("abc");
  });
});
