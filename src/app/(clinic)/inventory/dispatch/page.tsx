import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentManagement, type DocumentItem } from "../document-management";
import { loadDocumentOptions } from "../document-page-data";

export const metadata: Metadata = { title: "Xuất kho" };

export default async function DispatchPage() {
  const doctor = await requirePagePermission("stock.view");
  if (!doctor) return null;
  const prisma = getPrismaClient();
  const [initial, options] = await Promise.all([
    new PrismaInventoryDocumentRepository(prisma).list("DISPATCH", 1, 20),
    loadDocumentOptions(prisma),
  ]);
  const items: DocumentItem[] = initial.items.map((item) => ({
    id: item.id,
    code: "dispatchCode" in item ? item.dispatchCode : "",
    date: "dispatchDate" in item ? item.dispatchDate.toISOString() : item.createdAt.toISOString(),
    reason: item.reason,
    status: item.status as DocumentItem["status"],
    dispatchType: "dispatchType" in item ? item.dispatchType : undefined,
    supplierId: "supplierId" in item ? item.supplierId : null,
    supplierName: "supplier" in item ? item.supplier?.name ?? item.supplierName : null,
    voidReason: "voidReason" in item ? item.voidReason : null,
    voidedAt: "voidedAt" in item ? item.voidedAt?.toISOString() ?? null : null,
    lines: "dispatchCode" in item ? item.lines.map((line) => ({ id: line.id, locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, quantity: line.quantity, medicine: line.medicine, lot: { ...line.lot, expiredDate: line.lot.expiredDate?.toISOString() ?? null }, location: line.location })) : [],
  }));
  return <InventoryDocumentManagement kind="DISPATCH" initialItems={items} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialNextCode={initial.nextCode} stockOptions={options.stockOptions} locations={options.locations} />;
}
