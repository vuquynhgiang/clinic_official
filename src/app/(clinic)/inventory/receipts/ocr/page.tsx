import { loadLocationOptions } from "@/server/inventory/adapters/location-options";
import type { Metadata } from "next";
import { UNIT_LABEL_BY_CODE } from "@/shared/medicine-units";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import OcrReceiptWorkspace from "./OcrReceiptWorkspace";

export const metadata: Metadata = { title: "Nhập kho từ ảnh" };


export default async function OcrReceiptPage() {
  if (!(await requirePagePermission("stock.receive"))) return null;
  const db = getPrismaClient();
  const [locations, medicines] = await Promise.all([
    loadLocationOptions(db),
    db.medicine.findMany({ where: { active: true }, select: { id: true, name: true, unitBase: true, conversionUnit: true, purchasePrice: true, price: true }, orderBy: { name: "asc" } }),
  ]);
  return <OcrReceiptWorkspace locations={locations} medicines={medicines.map((medicine) => ({ ...medicine, unitBase: UNIT_LABEL_BY_CODE[medicine.unitBase] }))} />;
}
