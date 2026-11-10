import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createLot, listLots } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { LocationLotDomainError } from "@/server/inventory/domain/location-lot-command";
import { domainErrorResponse, internalErrorResponse, isPrismaErrorCode } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
function failure(error: unknown) { if (error instanceof LocationLotDomainError) return domainErrorResponse(error); if (isPrismaErrorCode(error, "P2002")) return Response.json({ error: { code: "DUPLICATE_LOT", message: "Số lô đã tồn tại cho thuốc này." } }, { status: 409 }); return internalErrorResponse("inventory_lot_unhandled_error", error, "Không thể xử lý lô thuốc."); }
async function getHandler(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { return Response.json({ items: await listLots(new URL(request.url).searchParams.get("medicineId") ?? undefined, new PrismaLocationLotRepository(getPrismaClient())) }); } catch (error) { return failure(error); } }
async function postHandler(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { return Response.json({ item: await createLot(await request.json(), doctor.id, new PrismaLocationLotRepository(getPrismaClient())) }, { status: 201 }); } catch (error) { return failure(error); } }

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
