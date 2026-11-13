import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { BranchesView } from "./branches-view";

export const metadata: Metadata = { title: "Chi nhánh" };

export default async function BranchesPage() {
  const doctor = await requirePagePermission("org.view");
  if (!doctor) return null;
  const branches = await new PrismaWarehouseRepository(getPrismaClient()).listBranches();
  return <BranchesView initial={branches.map((branch) => ({ id: branch.id, code: branch.code, name: branch.name, address: branch.address, phone: branch.phone, active: branch.active, warehouseCount: branch.warehouseCount }))} />;
}
