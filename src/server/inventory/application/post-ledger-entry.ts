import {
  fingerprintLedgerCommand,
  parseLegacyLedgerCommand,
  type LedgerCommand,
} from "../domain/ledger-command";

export type LedgerRecord = {
  id: string;
  type: "NHAP" | "XUAT" | "DIEU_CHINH" | "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP";
  locationId: string;
  medicineId: string;
  lotId: string;
  qtyDelta: number;
  idempotencyKey: string;
  performedBy: string;
  reason: string | null;
  operationId: string | null;
  adjustmentId: string | null;
  isReversal: boolean;
  performedAt: Date;
};

export type PostLedgerResult = {
  ledger: LedgerRecord;
  replayed: boolean;
};

export interface InventoryRepository {
  postLedgerEntry(
    command: LedgerCommand,
    requestHash: string,
  ): Promise<PostLedgerResult>;
}

/** Xung đột tuần tự hóa (40001) do driver báo thẳng, không qua mã Prisma: xảy ra lúc COMMIT hoặc khi bắt đầu transaction. */
function isRawSerializationFailure(error: object): boolean {
  const cause = "cause" in error ? error.cause : undefined;
  return typeof cause === "object" && cause !== null
    && (("kind" in cause && cause.kind === "TransactionWriteConflict") || ("originalCode" in cause && cause.originalCode === "40001"));
}

export function isRetryableTransactionError(error: unknown): boolean {
  if (typeof error === "object" && error !== null && isRawSerializationFailure(error)) {
    return true;
  }

  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }

  if (error.code === "P2034" || error.code === "P2002") {
    return true;
  }

  if (error.code !== "P2010" || !("meta" in error)) {
    return false;
  }

  const meta = error.meta;
  if (
    typeof meta !== "object" ||
    meta === null ||
    !("driverAdapterError" in meta)
  ) {
    return false;
  }

  const driverAdapterError = meta.driverAdapterError;
  if (
    typeof driverAdapterError !== "object" ||
    driverAdapterError === null ||
    !("cause" in driverAdapterError)
  ) {
    return false;
  }

  const cause = driverAdapterError.cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (("kind" in cause && cause.kind === "TransactionWriteConflict") ||
      ("originalCode" in cause && cause.originalCode === "40001"))
  );
}

export async function withTransactionRetry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt < attempts && isRetryableTransactionError(error)) continue;
      throw error;
    }
  }
}

export async function postLedgerEntry(
  input: unknown,
  repository: InventoryRepository,
): Promise<PostLedgerResult> {
  const command = parseLegacyLedgerCommand(input);
  const requestHash = fingerprintLedgerCommand(command);

  return withTransactionRetry(() => repository.postLedgerEntry(command, requestHash));
}
