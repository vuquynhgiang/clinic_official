import type { PrismaClient } from "@/generated/prisma/client";
import type { LocationLotRepository } from "../application/location-lot-service";
import { LocationLotDomainError } from "../domain/location-lot-command";

export class PrismaLocationLotRepository implements LocationLotRepository {
  constructor(private readonly prisma: PrismaClient) {}
  async listLocations() { return this.prisma.location.findMany({ orderBy: [{ warehouse: "asc" }, { shelfCode: "asc" }, { level: "asc" }] }); }
  async initializeLocations(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locations = [];
      for (let level = 1; level <= 4; level += 1) {
        const location = await tx.location.upsert({ where: { warehouse_shelfCode_level: { warehouse: "Kho chính", shelfCode: "A", level } }, update: { active: true }, create: { code: `KHO-01-KE-A-T0${level}`, warehouse: "Kho chính", shelfCode: "A", level, storageType: "KE" } });
        locations.push(location);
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
