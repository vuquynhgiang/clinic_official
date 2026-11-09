import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { clinicToday } from "@/shared/clinic-date";
import { getDataset } from "../domain/dataset-catalog";
import { planReport, ReportDefinitionSchema, type ReportDefinition } from "../domain/report-definition";
import { ReportDomainError } from "../domain/report-errors";
import { hasPermission, requirePermission, type ReportActor } from "./permissions";

const NAME_MAX = 120;

export type SavedReport = {
  id: string; name: string; datasetKey: string; datasetVersion: number; definition: ReportDefinition;
  shared: boolean; ownerId: string; ownerName: string | null; owned: boolean; createdAt: string; updatedAt: string;
};

type Row = { id: string; name: string; datasetKey: string; datasetVersion: number; definition: Prisma.JsonValue; shared: boolean; ownerId: string; createdAt: Date; updatedAt: Date };

function toSaved(actor: ReportActor, row: Row, ownerName: string | null = null): SavedReport {
  return { id: row.id, name: row.name, datasetKey: row.datasetKey, datasetVersion: row.datasetVersion, definition: row.definition as ReportDefinition, shared: row.shared, ownerId: row.ownerId, ownerName, owned: row.ownerId === actor.id, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

function parseName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > NAME_MAX) throw new ReportDomainError("VALIDATION_ERROR", `Tên báo cáo phải từ 1 đến ${NAME_MAX} ký tự.`);
  return name;
}

/** Kiểm tra định nghĩa với catalog + quyền dataset; trả về định nghĩa đã chuẩn hóa (giá trị mặc định đã điền) và phiên bản dataset. */
function validateDefinition(actor: ReportActor, input: unknown): { definition: ReportDefinition; datasetKey: string; datasetVersion: number } {
  const dataset = getDataset(typeof (input as { dataset?: unknown } | null)?.dataset === "string" ? (input as { dataset: string }).dataset : "");
  if (!dataset) throw new ReportDomainError("VALIDATION_ERROR", "Nguồn dữ liệu của báo cáo không tồn tại.");
  requirePermission(actor, dataset.permission);
  planReport(input, dataset, clinicToday());
  return { definition: ReportDefinitionSchema.parse(input), datasetKey: dataset.key, datasetVersion: dataset.version };
}

async function audit(prisma: PrismaClient, actor: ReportActor, action: string, row: { id: string; name: string; datasetKey: string; shared?: boolean }) {
  await prisma.auditEvent.create({ data: { actorId: actor.id, action: `report.${action}`, objectType: "report_definition", objectId: row.id, metadata: { name: row.name, dataset: row.datasetKey, shared: row.shared ?? null } } });
}

/** Báo cáo của mình và báo cáo được chia sẻ mà người dùng có quyền dataset để chạy. */
export async function listSavedReports(actor: ReportActor, prisma: PrismaClient): Promise<SavedReport[]> {
  requirePermission(actor, "report.view");
  const rows = await prisma.reportDefinition.findMany({ where: { OR: [{ ownerId: actor.id }, { shared: true }] }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
  const visible = rows.filter((row) => row.ownerId === actor.id || hasPermission(actor, getDataset(row.datasetKey)?.permission ?? "dataset.none"));
  const owners = await prisma.doctorAccount.findMany({ where: { id: { in: [...new Set(visible.map((row) => row.ownerId))] } }, select: { id: true, displayName: true } });
  const nameOf = new Map(owners.map((owner) => [owner.id, owner.displayName]));
  return visible.map((row) => toSaved(actor, row, nameOf.get(row.ownerId) ?? null));
}

async function findVisible(actor: ReportActor, prisma: PrismaClient, id: string) {
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await prisma.reportDefinition.findUnique({ where: { id } }) : null;
  if (!row || (row.ownerId !== actor.id && !row.shared)) throw new ReportDomainError("NOT_FOUND", "Không tìm thấy báo cáo.");
  if (row.ownerId !== actor.id) requirePermission(actor, getDataset(row.datasetKey)?.permission ?? "dataset.none");
  return row;
}

export async function getSavedReport(actor: ReportActor, prisma: PrismaClient, id: string): Promise<SavedReport> {
  requirePermission(actor, "report.view");
  return toSaved(actor, await findVisible(actor, prisma, id));
}

export async function createSavedReport(actor: ReportActor, prisma: PrismaClient, body: { name?: unknown; definition?: unknown; shared?: unknown }, idempotencyKey?: string): Promise<{ item: SavedReport; replayed: boolean }> {
  requirePermission(actor, "report.create");
  const name = parseName(body.name);
  const shared = body.shared === true;
  if (shared) requirePermission(actor, "report.manage");
  const checked = validateDefinition(actor, body.definition);
  const key = idempotencyKey?.trim() || randomUUID();
  if (key.length > 100) throw new ReportDomainError("VALIDATION_ERROR", "Idempotency key quá dài.");
  const hash = createHash("sha256").update(JSON.stringify([actor.id, name, shared, checked.definition])).digest("hex");
  const existing = await prisma.reportDefinition.findUnique({ where: { createIdempotencyKey: key } });
  if (existing) {
    if (existing.createRequestHash !== hash || existing.ownerId !== actor.id) throw new ReportDomainError("IDEMPOTENCY_CONFLICT", "Idempotency key đã được dùng cho một báo cáo khác.");
    return { item: toSaved(actor, existing), replayed: true };
  }
  const row = await prisma.reportDefinition.create({ data: { name, datasetKey: checked.datasetKey, datasetVersion: checked.datasetVersion, definition: checked.definition as Prisma.InputJsonValue, ownerId: actor.id, shared, createIdempotencyKey: key, createRequestHash: hash } });
  await audit(prisma, actor, "create", row);
  return { item: toSaved(actor, row), replayed: false };
}

async function findManageable(actor: ReportActor, prisma: PrismaClient, id: string) {
  requirePermission(actor, "report.create");
  const row = await findVisible(actor, prisma, id);
  if (row.ownerId !== actor.id) requirePermission(actor, "report.manage");
  return row;
}

/** Sửa báo cáo của mình (hoặc của người khác nếu có report.manage). Thiếu trường = giữ nguyên. Chia sẻ cần report.manage. */
export async function updateSavedReport(actor: ReportActor, prisma: PrismaClient, id: string, body: { name?: unknown; definition?: unknown; shared?: unknown }): Promise<SavedReport> {
  const row = await findManageable(actor, prisma, id);
  const data: Prisma.ReportDefinitionUpdateInput = {};
  if (body.name !== undefined) data.name = parseName(body.name);
  if (body.shared !== undefined) {
    if (typeof body.shared !== "boolean") throw new ReportDomainError("VALIDATION_ERROR", "Giá trị chia sẻ không hợp lệ.");
    if (body.shared) requirePermission(actor, "report.manage");
    data.shared = body.shared;
  }
  if (body.definition !== undefined) {
    const checked = validateDefinition(actor, body.definition);
    data.definition = checked.definition as Prisma.InputJsonValue; data.datasetKey = checked.datasetKey; data.datasetVersion = checked.datasetVersion;
  }
  const updated = await prisma.reportDefinition.update({ where: { id: row.id }, data });
  await audit(prisma, actor, "update", updated);
  return toSaved(actor, updated);
}

export async function deleteSavedReport(actor: ReportActor, prisma: PrismaClient, id: string): Promise<void> {
  const row = await findManageable(actor, prisma, id);
  await prisma.$transaction([prisma.reportWidget.deleteMany({ where: { ref: `s:${row.id}` } }), prisma.reportDefinition.delete({ where: { id: row.id } })]);
  await audit(prisma, actor, "delete", row);
}
