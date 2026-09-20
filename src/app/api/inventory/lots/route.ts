import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createLot, listLots } from "@/server/inventory/application/location-lot-service";
import { PrismaLocationLotRepository } from "@/server/inventory/adapters/prisma-location-lot-repository";
import { LocationLotDomainError } from "@/server/inventory/domain/location-lot-command";
export const runtime = "nodejs";
function failure(error: unknown) { if (error instanceof LocationLotDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 }); if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return Response.json({ error: { code: "DUPLICATE_LOT", message: "Số lô đã tồn tại cho thuốc này." } }, { status: 409 }); return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý lô thuốc." } }, { status: 500 }); }
export async function GET(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { return Response.json({ items: await listLots(new URL(request.url).searchParams.get("medicineId") ?? undefined, new PrismaLocationLotRepository(getPrismaClient())) }); } catch (error) { return failure(error); } }
export async function POST(request: Request) { const doctor = await getCurrentDoctor(); if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 }); try { return Response.json({ item: await createLot(await request.json(), doctor.id, new PrismaLocationLotRepository(getPrismaClient())) }, { status: 201 }); } catch (error) { return failure(error); } }
