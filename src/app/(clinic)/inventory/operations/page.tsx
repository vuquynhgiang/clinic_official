import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentManagement, type DocumentItem } from "../document-management";
import { loadDocumentOptions } from "../document-page-data";

export const metadata: Metadata = { title: "Chuyển kho" };

export default async function OperationsPage() {
  const doctor = await requirePagePermission("stock.view");
  if (!doctor) return null;
  const prisma = getPrismaClient();
  const [initial, options] = await Promise.all([
    new PrismaInventoryDocumentRepository(prisma).list("TRANSFER", 1, 20),
    loadDocumentOptions(prisma),
  ]);
  const items: DocumentItem[] = initial.items.map((item) => ({
    id: item.id,
    code: "transferCode" in item ? item.transferCode : "",
    date: "transferDate" in item ? item.transferDate.toISOString() : item.createdAt.toISOString(),
    reason: item.reason,
    status: item.status as DocumentItem["status"],
    voidReason: "voidReason" in item ? item.voidReason : null,
    voidedAt: "voidedAt" in item ? item.voidedAt?.toISOString() ?? null : null,
    lines: "transferCode" in item ? item.lines.map((line) => ({ id: line.id, sourceLocationId: line.sourceLocationId, destinationLocationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId, quantity: line.quantity, medicine: line.medicine, lot: { ...line.lot, expiredDate: line.lot.expiredDate?.toISOString() ?? null }, sourceLocation: line.sourceLocation, destinationLocation: line.destinationLocation })) : [],
  }));
  return <InventoryDocumentManagement kind="TRANSFER" initialItems={items} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialNextCode={initial.nextCode} stockOptions={options.stockOptions} locations={options.locations} />;
}
