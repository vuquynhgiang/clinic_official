import { getPrismaClient } from "@/server/db/prisma";
import { postLedgerEntry } from "@/server/inventory/application/post-ledger-entry";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";

export const runtime = "nodejs";

const statusByCode = {
  VALIDATION_ERROR: 400,
  INSUFFICIENT_STOCK: 409,
  IDEMPOTENCY_CONFLICT: 409,
  INTERNAL_ERROR: 500,
} as const;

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
    if (error instanceof InventoryDomainError) {
      return Response.json(
        { error: { code: error.code, message: error.message } },
        { status: statusByCode[error.code] },
      );
    }

    console.error("inventory_ledger_unhandled_error", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorCode:
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : undefined,
    });

    return Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Không thể ghi nhận biến động tồn kho.",
        },
      },
      { status: 500 },
    );
  }
}
