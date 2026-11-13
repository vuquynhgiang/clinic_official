import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { CHILD_KIND, judgeClimate, zoneAcceptsMedicine, ZONE_INFO, type NodeKind, type StorageCondition } from "@/shared/storage-rules";
import { WarehouseDomainError, type BranchCreateSchema, type BranchUpdateSchema, type ClimateLogSchema, type NodeCreateSchema, type NodeUpdateSchema, type WarehouseCreateSchema, type WarehouseUpdateSchema } from "./warehouse-command";
import type { z } from "zod";

type Tx = Prisma.TransactionClient;
const nextNumber = (codes: string[], prefix: string) => {
  const used = codes.map((value) => Number(value.match(new RegExp(`^${prefix}-(\\d+)$`))?.[1] ?? 0));
  return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(2, "0")}`;
};
const conflict = (message: string) => new WarehouseDomainError("CONFLICT", message);
const notFound = (message: string) => new WarehouseDomainError("NOT_FOUND", message);

export class PrismaWarehouseRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // --- Chi nhánh ---
  async listBranches() {
    const rows = await this.prisma.branch.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { warehouses: true } } } });
    return rows.map(({ _count, ...row }) => ({ ...row, warehouseCount: _count.warehouses }));
  }
  async createBranch(input: z.infer<typeof BranchCreateSchema>, actorId: string) {
    return this.write(async (tx) => {
      const code = input.code ?? nextNumber((await tx.branch.findMany({ select: { code: true } })).map((row) => row.code), "CN");
      if (await tx.branch.findUnique({ where: { code } })) throw conflict("Mã chi nhánh đã tồn tại.");
      const branch = await tx.branch.create({ data: { code, name: input.name, address: input.address ?? null, phone: input.phone ?? null } });
      await tx.auditEvent.create({ data: { actorId, action: "BRANCH_CREATED", objectType: "Branch", objectId: branch.id } });
      return branch;
    });
  }
  async updateBranch(id: string, input: z.infer<typeof BranchUpdateSchema>, actorId: string) {
    return this.write(async (tx) => {
      if (!await tx.branch.findUnique({ where: { id }, select: { id: true } })) throw notFound("Không tìm thấy chi nhánh.");
      if (input.active === false && await tx.warehouse.count({ where: { branchId: id, active: true } }) > 0) throw conflict("Chi nhánh còn kho đang hoạt động. Ngừng các kho trước.");
      const branch = await tx.branch.update({ where: { id }, data: input });
      await tx.auditEvent.create({ data: { actorId, action: "BRANCH_UPDATED", objectType: "Branch", objectId: id } });
      return branch;
    });
  }

  // --- Kho ---
  async listWarehouses(branchId?: string) {
    return this.prisma.warehouse.findMany({ where: branchId ? { branchId } : undefined, orderBy: { code: "asc" }, include: { branch: { select: { id: true, code: true, name: true } } } });
  }
  async createWarehouse(input: z.infer<typeof WarehouseCreateSchema>, actorId: string) {
    return this.write(async (tx) => {
      const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
      if (!branch) throw notFound("Không tìm thấy chi nhánh.");
      if (!branch.active) throw conflict("Chi nhánh đã ngừng hoạt động.");
      const code = input.code ?? nextNumber((await tx.warehouse.findMany({ select: { code: true } })).map((row) => row.code), "KHO");
      if (await tx.warehouse.findUnique({ where: { code } })) throw conflict("Mã kho đã tồn tại.");
      const warehouse = await tx.warehouse.create({ data: { branchId: input.branchId, code, name: input.name } });
      await tx.auditEvent.create({ data: { actorId, action: "WAREHOUSE_CREATED", objectType: "Warehouse", objectId: warehouse.id } });
      return warehouse;
    });
  }
  async updateWarehouse(id: string, input: z.infer<typeof WarehouseUpdateSchema>, actorId: string) {
    return this.write(async (tx) => {
      const warehouse = await tx.warehouse.findUnique({ where: { id } });
      if (!warehouse) throw notFound("Không tìm thấy kho.");
      if (input.active === false && await this.stockIn(tx, { warehouseId: id }) > 0) throw conflict("Kho còn tồn, không thể ngừng.");
      const updated = await tx.warehouse.update({ where: { id }, data: input });
      // Tên kho chép sang vị trí để màn tồn kho hiện có đọc nhanh.
      if (input.name && input.name !== warehouse.name) await tx.location.updateMany({ where: { warehouseId: id }, data: { warehouse: input.name } });
      await tx.auditEvent.create({ data: { actorId, action: "WAREHOUSE_UPDATED", objectType: "Warehouse", objectId: id } });
      return updated;
    });
  }

  /** Cây kho: các nút (khu vực/dãy/kệ/tầng) và vị trí kèm tồn hiện có. */
  async getTree(warehouseId: string) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId }, include: { branch: { select: { id: true, code: true, name: true } } } });
    if (!warehouse) throw notFound("Không tìm thấy kho.");
    const [nodes, locations, stock] = await Promise.all([
      this.prisma.storageNode.findMany({ where: { warehouseId }, orderBy: [{ kind: "asc" }, { code: "asc" }] }),
      this.prisma.location.findMany({ where: { warehouseId }, orderBy: { code: "asc" }, select: { id: true, code: true, levelNodeId: true, positionCode: true, active: true } }),
      this.prisma.stockByLocation.groupBy({ by: ["locationId"], where: { location: { warehouseId } }, _sum: { qtyOnHand: true } }),
    ]);
    const qty = new Map(stock.map((row) => [row.locationId, row._sum.qtyOnHand ?? 0]));
    return { warehouse, nodes, positions: locations.map((location) => ({ ...location, qtyOnHand: qty.get(location.id) ?? 0 })) };
  }

  async createNode(warehouseId: string, input: z.infer<typeof NodeCreateSchema>, actorId: string) {
    return this.write(async (tx) => {
      const warehouse = await tx.warehouse.findUnique({ where: { id: warehouseId } });
      if (!warehouse) throw notFound("Không tìm thấy kho.");
      if (!warehouse.active) throw conflict("Kho đã ngừng hoạt động.");
      const parent = input.parentId ? await tx.storageNode.findFirst({ where: { id: input.parentId, warehouseId } }) : null;
      if (input.parentId && !parent) throw notFound("Không tìm thấy nút cha trong kho này.");
      if (parent && !parent.active) throw conflict("Nút cha đã ngừng hoạt động.");
      const kind = parent ? CHILD_KIND[parent.kind as NodeKind] : "ZONE";
      if (!kind) throw new WarehouseDomainError("VALIDATION_ERROR", "Cấp này không có cấp con.");
      if (kind === "ZONE" && !input.zoneType) throw new WarehouseDomainError("VALIDATION_ERROR", "Chọn loại khu vực.");
      if (kind === "POSITION") return this.createPosition(tx, warehouse, parent!, input.code, actorId);
      const siblings = await tx.storageNode.findMany({ where: { warehouseId, parentId: parent?.id ?? null }, select: { code: true } });
      const prefix = { ZONE: "KV", AISLE: "D", SHELF: "K", LEVEL: "T" }[kind as NodeKind];
      const code = input.code ?? `${prefix}${kind === "ZONE" ? "-" : ""}${kind === "ZONE" ? String(siblings.length + 1).padStart(2, "0") : siblings.length + 1}`;
      if (siblings.some((row) => row.code === code)) throw conflict("Mã đã tồn tại trong cùng cấp.");
      const node = await tx.storageNode.create({ data: { warehouseId, parentId: parent?.id ?? null, kind, code, name: input.name ?? null, zoneType: kind === "ZONE" ? input.zoneType : null } });
      await tx.auditEvent.create({ data: { actorId, action: "STORAGE_NODE_CREATED", objectType: "StorageNode", objectId: node.id, metadata: { kind } } });
      return node;
    });
  }

  private async createPosition(tx: Tx, warehouse: { id: string; code: string; name: string }, level: { id: string; code: string; parentId: string | null }, requestedCode: string | undefined, actorId: string) {
    const shelf = level.parentId ? await tx.storageNode.findUnique({ where: { id: level.parentId } }) : null;
    const aisle = shelf?.parentId ? await tx.storageNode.findUnique({ where: { id: shelf.parentId } }) : null;
    const zone = aisle?.parentId ? await tx.storageNode.findUnique({ where: { id: aisle.parentId } }) : null;
    if (!shelf || !aisle || !zone) throw new WarehouseDomainError("VALIDATION_ERROR", "Cây kho của tầng này chưa đầy đủ.");
    const existing = await tx.location.findMany({ where: { levelNodeId: level.id }, select: { positionCode: true } });
    const positionCode = requestedCode ?? String(Math.max(0, ...existing.map((row) => Number(row.positionCode) || 0)) + 1).padStart(2, "0");
    if (existing.some((row) => row.positionCode === positionCode)) throw conflict("Mã vị trí đã tồn tại trong tầng này.");
    const code = [warehouse.code, zone.code, aisle.code, shelf.code, level.code, positionCode].join("-");
    if (await tx.location.findUnique({ where: { code } })) throw conflict("Mã vị trí đã tồn tại.");
    const levelNumber = Number(level.code.match(/\d+/)?.[0]) || 1;
    const position = await tx.location.create({ data: { code, warehouse: warehouse.name, shelfCode: shelf.code.slice(0, 20), level: levelNumber, storageType: "KE", warehouseId: warehouse.id, levelNodeId: level.id, positionCode } });
    await tx.auditEvent.create({ data: { actorId, action: "STORAGE_NODE_CREATED", objectType: "Location", objectId: position.id, metadata: { kind: "POSITION" } } });
    return position;
  }

  async updateNode(warehouseId: string, nodeId: string, input: z.infer<typeof NodeUpdateSchema>, actorId: string) {
    return this.write(async (tx) => {
      const node = await tx.storageNode.findFirst({ where: { id: nodeId, warehouseId } });
      if (!node) throw notFound("Không tìm thấy nút kho.");
      if (input.zoneType && node.kind !== "ZONE") throw new WarehouseDomainError("VALIDATION_ERROR", "Chỉ khu vực mới có loại khu.");
      if (input.zoneType && input.zoneType !== node.zoneType) await this.assertZoneChangeKeepsStockValid(tx, node.id, input.zoneType);
      if (input.active === false) {
        const ids = await this.descendantIds(tx, node.id);
        if (await this.stockIn(tx, { nodeIds: ids }) > 0) throw conflict("Còn tồn trong nhánh này, không thể ngừng.");
        await tx.storageNode.updateMany({ where: { id: { in: ids } }, data: { active: false } });
        await tx.location.updateMany({ where: { levelNodeId: { in: ids } }, data: { active: false } });
      }
      const updated = await tx.storageNode.update({ where: { id: nodeId }, data: { name: input.name, zoneType: input.zoneType, active: input.active === false ? undefined : input.active } });
      await tx.auditEvent.create({ data: { actorId, action: "STORAGE_NODE_UPDATED", objectType: "StorageNode", objectId: nodeId } });
      return updated;
    });
  }

  async updatePosition(warehouseId: string, locationId: string, active: boolean, actorId: string) {
    return this.write(async (tx) => {
      const location = await tx.location.findFirst({ where: { id: locationId, warehouseId } });
      if (!location) throw notFound("Không tìm thấy vị trí.");
      if (!active && await this.stockIn(tx, { locationId }) > 0) throw conflict("Không thể ngừng vị trí đang còn tồn.");
      if (active && location.levelNodeId && !(await tx.storageNode.findUnique({ where: { id: location.levelNodeId }, select: { active: true } }))?.active) throw conflict("Tầng chứa vị trí đang ngừng hoạt động.");
      const updated = await tx.location.update({ where: { id: locationId }, data: { active } });
      await tx.auditEvent.create({ data: { actorId, action: active ? "LOCATION_ACTIVATED" : "LOCATION_DEACTIVATED", objectType: "Location", objectId: locationId } });
      return updated;
    });
  }

  // --- Nhật ký nhiệt độ, độ ẩm ---
  async listClimate(warehouseId: string, limit = 100) {
    const rows = await this.prisma.storageClimateLog.findMany({ where: { warehouseId }, orderBy: { measuredAt: "desc" }, take: limit, include: { zone: { select: { id: true, code: true, name: true, zoneType: true } } } });
    return rows.map((row) => {
      const temperatureC = row.temperatureC === null ? null : Number(row.temperatureC);
      return { id: row.id, measuredAt: row.measuredAt.toISOString(), zone: row.zone, temperatureC, humidityPct: row.humidityPct, note: row.note, recordedById: row.recordedById, ...judgeClimate(row.zone?.zoneType, temperatureC, row.humidityPct) };
    });
  }
  async createClimate(warehouseId: string, input: z.infer<typeof ClimateLogSchema>, actorId: string) {
    return this.write(async (tx) => {
      if (!await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { id: true } })) throw notFound("Không tìm thấy kho.");
      if (input.zoneId && !await tx.storageNode.findFirst({ where: { id: input.zoneId, warehouseId, kind: "ZONE" }, select: { id: true } })) throw new WarehouseDomainError("VALIDATION_ERROR", "Khu vực không thuộc kho này.");
      const measuredAt = input.measuredAt ?? new Date();
      if (measuredAt.getTime() > Date.now() + 5 * 60_000) throw new WarehouseDomainError("VALIDATION_ERROR", "Thời điểm đo không được ở tương lai.");
      const log = await tx.storageClimateLog.create({ data: { warehouseId, zoneId: input.zoneId ?? null, measuredAt, temperatureC: input.temperatureC ?? null, humidityPct: input.humidityPct ?? null, note: input.note ?? null, recordedById: actorId } });
      await tx.auditEvent.create({ data: { actorId, action: "CLIMATE_LOGGED", objectType: "StorageClimateLog", objectId: log.id } });
      return log;
    });
  }

  // --- helper ---
  private write<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async descendantIds(tx: Tx, rootId: string): Promise<string[]> {
    const ids = [rootId];
    for (let frontier = [rootId]; frontier.length;) {
      const children = await tx.storageNode.findMany({ where: { parentId: { in: frontier } }, select: { id: true } });
      frontier = children.map((row) => row.id);
      ids.push(...frontier);
    }
    return ids;
  }
  private async stockIn(tx: Tx, scope: { warehouseId?: string; locationId?: string; nodeIds?: string[] }) {
    const where = scope.locationId ? { locationId: scope.locationId } : scope.warehouseId ? { location: { warehouseId: scope.warehouseId } } : { location: { levelNodeId: { in: scope.nodeIds ?? [] } } };
    return (await tx.stockByLocation.aggregate({ where: { ...where, qtyOnHand: { gt: 0 } }, _sum: { qtyOnHand: true } }))._sum.qtyOnHand ?? 0;
  }
  /** Đổi loại khu không được làm thuốc đang tồn trong khu thành sai điều kiện bảo quản. */
  private async assertZoneChangeKeepsStockValid(tx: Tx, zoneId: string, zoneType: string) {
    const ids = await this.descendantIds(tx, zoneId);
    const stocked = await tx.stockByLocation.findMany({ where: { qtyOnHand: { gt: 0 }, location: { levelNodeId: { in: ids } } }, select: { lot: { select: { medicine: { select: { name: true, storageCondition: true } } } } } });
    const bad = stocked.find((row) => !zoneAcceptsMedicine(zoneType, row.lot.medicine.storageCondition as StorageCondition));
    if (bad) throw conflict(`Khu đang chứa "${bad.lot.medicine.name}" không phù hợp với ${ZONE_INFO[zoneType as keyof typeof ZONE_INFO].label.toLowerCase()}. Chuyển hàng đi trước.`);
  }
}
