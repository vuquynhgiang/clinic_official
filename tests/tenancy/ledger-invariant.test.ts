import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { fingerprintLedgerCommand, parseLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { withTransactionRetry } from "@/server/inventory/application/post-ledger-entry";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

/** Bất biến sổ cái khi nhiều tenant ghi xen kẽ: tổng qty_delta của sổ cái = tồn của từng (tenant, vị trí, thuốc, lô); không tham chiếu chéo tenant. */
const tenant = createTenantPrisma(appUrl(), 10);
const prisma = tenant.client;
const admin = new Client({ connectionString: adminUrl() });
const TENANTS = Array.from({ length: 4 }, () => randomUUID());

beforeAll(async () => {
  await buildTenancyDatabase();
  await admin.connect();
  for (const t of TENANTS) await admin.query("SELECT provision_tenant($1)", [t]);
}, 180_000);
afterAll(async () => { await tenant.close(); await admin.end(); });

async function setup(tenantId: string) {
  return runWithTenant(tenantId, async () => {
    const medicine = await prisma.medicine.create({ data: { name: "Paracetamol", unitBase: "PIECE" } });
    const location = await prisma.location.create({ data: { code: "KHO-1", warehouse: "Kho chính", storageType: "THUONG" } });
    const lot = await prisma.lot.create({ data: { medicineId: medicine.id, lotNumber: "LOT-1" } });
    return { medicineId: medicine.id, locationId: location.id, lotId: lot.id };
  });
}

describe("bất biến sổ cái nhiều tenant", () => {
  it("nhập và xuất xen kẽ ở 4 tenant: tổng sổ cái = tồn từng lô, đúng số bút toán, không tham chiếu chéo", async () => {
    const refs = new Map(await Promise.all(TENANTS.map(async (t) => [t, await setup(t)] as const)));
    const post = (tenantId: `${string}-${string}-${string}-${string}-${string}`, type: "NHAP" | "XUAT", qty: number, n: number) => runWithTenant(tenantId, () => {
      const r = refs.get(tenantId)!;
      const command = parseLedgerCommand({ type, ...r, qtyDelta: type === "NHAP" ? qty : -qty, idempotencyKey: `K-${type}-${n}`, performedBy: "test" });
      return withTransactionRetry(() => new PrismaInventoryRepository(prisma).postLedgerEntry(command, fingerprintLedgerCommand(command)), 40);
    });
    const jobs: Array<Promise<unknown>> = [];
    for (let n = 0; n < 15; n += 1) for (const t of TENANTS) jobs.push(post(t, "NHAP", 10, n));
    await Promise.all(jobs);
    const outs: Array<Promise<unknown>> = [];
    for (let n = 0; n < 10; n += 1) for (const t of TENANTS) outs.push(post(t, "XUAT", 3, n));
    await Promise.all(outs);

    const mismatch = (await admin.query(`
      SELECT s.tenant_id, s.qty_on_hand, COALESCE(l.total, 0)::int AS ledger_total
      FROM stock_by_location s
      LEFT JOIN (SELECT tenant_id, location_id, medicine_id, lot_id, sum(qty_delta) AS total FROM inventory_ledger GROUP BY 1,2,3,4) l
        ON l.tenant_id = s.tenant_id AND l.location_id = s.location_id AND l.medicine_id = s.medicine_id AND l.lot_id = s.lot_id
      WHERE s.qty_on_hand <> COALESCE(l.total, 0)`)).rows;
    expect(mismatch).toEqual([]);

    const perTenant = (await admin.query("SELECT tenant_id, count(*)::int AS n, sum(qty_delta)::int AS total FROM inventory_ledger GROUP BY 1")).rows;
    expect(perTenant).toHaveLength(TENANTS.length);
    for (const row of perTenant) expect(row).toMatchObject({ n: 25, total: 15 * 10 - 10 * 3 });

    const crossRefs = (await admin.query(`
      SELECT count(*)::int AS n FROM inventory_ledger g
      JOIN locations loc ON loc.id = g.location_id JOIN lots lt ON lt.id = g.lot_id JOIN medicines m ON m.id = g.medicine_id
      WHERE loc.tenant_id <> g.tenant_id OR lt.tenant_id <> g.tenant_id OR m.tenant_id <> g.tenant_id`)).rows[0].n;
    expect(crossRefs).toBe(0);
  });
});
