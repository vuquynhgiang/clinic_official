import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentManagement, type DocumentItem } from "../document-management";
import { loadDocumentOptions } from "../document-page-data";

export const metadata: Metadata = { title: "Kiểm kê" };

export default async function CountPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const prisma = getPrismaClient();
  const [initial, options] = await Promise.all([
    new PrismaInventoryDocumentRepository(prisma).list("COUNT", 1, 20),
    loadDocumentOptions(prisma),
  ]);
  const items: DocumentItem[] = initial.items.map((item) => ({
    id: item.id,
    code: "countCode" in item ? item.countCode : "",
    date: "countDate" in item ? item.countDate.toISOString() : item.createdAt.toISOString(),
    reason: item.reason,
    status: item.status as DocumentItem["status"],
    lines: "countCode" in item ? item.lines.map((line) => ({ id: line.id, locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, expectedQty: line.expectedQty, actualQty: line.actualQty, quantity: line.actualQty, medicine: line.medicine, lot: { ...line.lot, expiredDate: line.lot.expiredDate?.toISOString() ?? null }, location: line.location })) : [],
  }));
  return <ClinicShell displayName={doctor.displayName}><InventoryDocumentManagement kind="COUNT" initialItems={items} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialNextCode={initial.nextCode} stockOptions={options.stockOptions} locations={options.locations} /></ClinicShell>;
}
