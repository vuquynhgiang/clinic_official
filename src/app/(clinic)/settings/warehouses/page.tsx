import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { WarehousesWorkspace } from "./warehouses-workspace";

export const metadata: Metadata = { title: "Kho" };

export default async function WarehousesPage() {
  const doctor = await requirePagePermission("org.view");
  if (!doctor) return null;
  const repository = new PrismaWarehouseRepository(getPrismaClient());
  const [branches, warehouses] = await Promise.all([repository.listBranches(), repository.listWarehouses()]);
  return (
    <WarehousesWorkspace
      branches={branches.map((branch) => ({ id: branch.id, code: branch.code, name: branch.name, active: branch.active }))}
      initialWarehouses={warehouses.map((warehouse) => ({ id: warehouse.id, branchId: warehouse.branchId, code: warehouse.code, name: warehouse.name, active: warehouse.active }))}
    />
  );
}
