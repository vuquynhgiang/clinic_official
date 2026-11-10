import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { disableLocation, initializeLocations, listLocations } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { LocationLotDomainError } from "@/server/inventory/domain/location-lot-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
function failure(error: unknown) { if (error instanceof LocationLotDomainError) return domainErrorResponse(error); return internalErrorResponse("inventory_location_unhandled_error", error, "Không thể xử lý vị trí."); }
async function getHandler() { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { return Response.json({ items: await listLocations(new PrismaLocationLotRepository(getPrismaClient())) }); } catch (error) { return failure(error); } }
async function postHandler(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { const body = await request.json() as { action?: string; id?: string }; const repo = new PrismaLocationLotRepository(getPrismaClient()); if (body.action === "initialize") return Response.json({ items: await initializeLocations(doctor.id, repo) }, { status: 201 }); return Response.json({ error: { code: "VALIDATION_ERROR", message: "Chỉ hỗ trợ khởi tạo cấu trúc kho." } }, { status: 400 }); } catch (error) { return failure(error); } }
async function patchHandler(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { const body = await request.json() as { id?: string; active?: boolean }; if (body.active !== false) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Chỉ hỗ trợ ngừng sử dụng vị trí." } }, { status: 400 }); return Response.json({ item: await disableLocation(body.id ?? "", doctor.id, new PrismaLocationLotRepository(getPrismaClient())) }); } catch (error) { return failure(error); } }

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
export const POST = guardRoute("stock.adjust", postHandler, { redactCost: true });
export const PATCH = guardRoute("stock.adjust", patchHandler, { redactCost: true });
