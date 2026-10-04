import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import type { ProductStockRecord } from "@/server/inventory/application/inventory-stock-service";
import type { StockRecord } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { StockManagement } from "./stock-management";

export const metadata: Metadata = { title: "Tồn kho" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ search?: string | string[]; medicineId?: string | string[]; lotId?: string | string[]; locationId?: string | string[]; openCard?: string | string[]; view?: string | string[] }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const query = await searchParams;
  const rawInitialSearch = typeof query.search === "string" ? query.search.trim() : "";
  const initialSearch = rawInitialSearch.length <= 200 ? rawInitialSearch : "";
  const medicineId = typeof query.medicineId === "string" ? query.medicineId : undefined;
  const lotId = typeof query.lotId === "string" ? query.lotId : undefined;
  const locationId = typeof query.locationId === "string" ? query.locationId : undefined;
  const initialView = medicineId && lotId && locationId ? "location" : "product";
  const prisma = getPrismaClient();
  const repository = new PrismaInventoryStockRepository(prisma);
  const [initial, locations] = await Promise.all([
    listStock({ view: initialView, search: initialSearch, medicineId, lotId, locationId }, repository),
    prisma.location.findMany({ orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true, active: true } }),
  ]);
  const initialItems = initialView === "product"
    ? initial.items.filter((item): item is ProductStockRecord => item.scope === "product").map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString() }))
    : initial.items.filter((item): item is StockRecord => item.scope === "location").map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString(), lot: { ...item.lot, expiredDate: item.lot.expiredDate?.toISOString() ?? null } }));
  return <ClinicShell displayName={doctor.displayName}><StockManagement initialItems={initialItems} initialView={initialView} initialSearch={initialSearch} initialOpenCard={query.openCard === "1"} initialLocationId={locationId ?? ""} initialTotal={initial.total} initialTotalPages={initial.totalPages} locations={locations} /></ClinicShell>;
}
