import { getPrismaClient } from "@/server/db/prisma";
import { postLedgerEntry } from "@/server/inventory/application/post-ledger-entry";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

function publicLedgerResult(result: Awaited<ReturnType<typeof postLedgerEntry>>) {
  return {
    ledger: {
      id: result.ledger.id,
      type: result.ledger.type,
      locationId: result.ledger.locationId,
      medicineId: result.ledger.medicineId,
      lotId: result.ledger.lotId,
      qtyDelta: result.ledger.qtyDelta,
      idempotencyKey: result.ledger.idempotencyKey,
      performedBy: result.ledger.performedBy,
      reason: result.ledger.reason,
      performedAt: result.ledger.performedAt.toISOString(),
    },
    replayed: result.replayed,
  };
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Endpoint tồn kho chưa được phép hoạt động ở production.",
        },
      },
      { status: 500 },
    );
  }

  let input: unknown;

  try {
    input = await request.json();
  } catch {
    return Response.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "JSON request không hợp lệ.",
        },
      },
      { status: 400 },
    );
  }

  try {
    const repository = new PrismaInventoryRepository(getPrismaClient());
    const result = await postLedgerEntry(input, repository);

    return Response.json(publicLedgerResult(result), {
      status: result.replayed ? 200 : 201,
    });
  } catch (error) {
    if (error instanceof InventoryDomainError) return domainErrorResponse(error);
    return internalErrorResponse("inventory_ledger_unhandled_error", error, "Không thể ghi nhận biến động tồn kho.");
  }
}
