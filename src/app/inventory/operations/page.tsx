import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentManagement, type DocumentItem } from "../document-management";
import { loadDocumentOptions } from "../document-page-data";

export const metadata: Metadata = { title: "Chuyển kho" };

export default async function OperationsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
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
    lines: "transferCode" in item ? item.lines.map((line) => ({ id: line.id, sourceLocationId: line.sourceLocationId, destinationLocationId: line.destinationLocationId, medicineId: line.medicineId, lotId: line.lotId, quantity: line.quantity, medicine: line.medicine, lot: { ...line.lot, expiredDate: line.lot.expiredDate?.toISOString() ?? null }, sourceLocation: line.sourceLocation, destinationLocation: line.destinationLocation })) : [],
  }));
  return <ClinicShell displayName={doctor.displayName}><InventoryDocumentManagement kind="TRANSFER" initialItems={items} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialNextCode={initial.nextCode} stockOptions={options.stockOptions} locations={options.locations} /></ClinicShell>;
}
