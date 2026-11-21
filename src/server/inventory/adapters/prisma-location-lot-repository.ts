import type { PrismaClient } from "@/generated/prisma/client";
import { upsertBy } from "@/server/shared/upsert";
import type { LocationLotRepository } from "../application/location-lot-service";
import { LocationLotDomainError } from "../domain/location-lot-command";

export class PrismaLocationLotRepository implements LocationLotRepository {
  constructor(private readonly prisma: PrismaClient) {}
  async listLocations() { return this.prisma.location.findMany({ orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }] }); }
  /** Dựng sẵn cấu trúc kho mặc định (chi nhánh CN-01, kho "Kho chính", khu KV-01, dãy D1, kệ A, 4 tầng, mỗi tầng một vị trí 01); chạy lại không tạo trùng. */
  async initializeLocations(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const branch = await upsertBy(tx.branch, { code: "CN-01" }, { code: "CN-01", name: "Chi nhánh chính" }, {});
      const warehouse = await upsertBy(tx.warehouse, { code: "KHO-01" }, { code: "KHO-01", name: "Kho chính", branchId: branch.id }, { active: true });
      const node = async (parentId: string | null, kind: string, code: string, zoneType?: string) => {
        const existing = await tx.storageNode.findFirst({ where: { warehouseId: warehouse.id, parentId, code } });
        return existing ?? tx.storageNode.create({ data: { warehouseId: warehouse.id, parentId, kind, code, zoneType: zoneType ?? null } });
      };
      const zone = await node(null, "ZONE", "KV-01", "GENERAL");
      const aisle = await node(zone.id, "AISLE", "D1");
      const shelf = await node(aisle.id, "SHELF", "A");
      const locations = [];
      for (let level = 1; level <= 4; level += 1) {
        const levelNode = await node(shelf.id, "LEVEL", `T${level}`);
        const code = `KHO-01-KE-A-T0${level}`;
        const existing = await tx.location.findUnique({ where: { code } });
        locations.push(existing
          ? await tx.location.update({ where: { id: existing.id }, data: { active: true, warehouseId: warehouse.id, levelNodeId: existing.levelNodeId ?? levelNode.id, positionCode: existing.positionCode ?? "01" } })
          : await tx.location.create({ data: { code, warehouse: warehouse.name, shelfCode: "A", level, storageType: "KE", warehouseId: warehouse.id, levelNodeId: levelNode.id, positionCode: "01" } }));
      }
      await tx.auditEvent.create({ data: { actorId, action: "LOCATIONS_INITIALIZED", objectType: "Location", metadata: { count: locations.length } } });
      return locations;
    });
  }
  async disableLocation(id: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const location = await tx.location.findUnique({ where: { id } });
      if (!location) throw new LocationLotDomainError("NOT_FOUND", "Không tìm thấy vị trí.");
      const stock = await tx.stockByLocation.aggregate({ where: { locationId: id }, _sum: { qtyOnHand: true } });
      if ((stock._sum.qtyOnHand ?? 0) > 0) throw new LocationLotDomainError("CONFLICT", "Không thể ngừng vị trí đang còn tồn.");
      const updated = await tx.location.update({ where: { id }, data: { active: false } });
      await tx.auditEvent.create({ data: { actorId, action: "LOCATION_DEACTIVATED", objectType: "Location", objectId: id } });
      return updated;
    });
  }
  async listLots(medicineId?: string) { return this.prisma.lot.findMany({ where: medicineId ? { medicineId } : undefined, include: { medicine: { select: { id: true, name: true, active: true } } }, orderBy: { expiredDate: "asc" } }); }
  async createLot(input: { medicineId: string; lotNumber: string; expiredDate: Date; firstReceivedDate: Date }, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const medicine = await tx.medicine.findUnique({ where: { id: input.medicineId }, select: { active: true } });
      if (!medicine) throw new LocationLotDomainError("NOT_FOUND", "Không tìm thấy thuốc.");
      if (!medicine.active) throw new LocationLotDomainError("CONFLICT", "Không thể tạo lô cho thuốc đã ngừng sử dụng.");
      const lot = await tx.lot.create({ data: input });
      await tx.auditEvent.create({ data: { actorId, action: "LOT_CREATED", objectType: "Lot", objectId: lot.id } });
      return lot;
    });
  }
}
