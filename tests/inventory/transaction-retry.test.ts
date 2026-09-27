import { describe, expect, it, vi } from "vitest";
import { retryableInventoryReceiptTransaction } from "@/server/inventory/application/close-inventory-receipt";
import { withTransactionRetry } from "@/server/inventory/application/post-ledger-entry";
import { InventoryDocumentDomainError } from "@/server/inventory/domain/inventory-document-command";

const serializationFailure = { code: "P2034" };
const driverAdapterSerializationFailure = { code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "40001" } } } };

describe("withTransactionRetry", () => {
  it("thử lại lỗi serialization rồi trả kết quả của lần thành công", async () => {
    const run = vi.fn().mockRejectedValueOnce(serializationFailure).mockRejectedValueOnce(driverAdapterSerializationFailure).mockResolvedValue("ok");
    await expect(withTransactionRetry(run)).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("dừng sau 3 lần và ném lỗi cuối", async () => {
    const run = vi.fn().mockRejectedValue(serializationFailure);
    await expect(withTransactionRetry(run)).rejects.toBe(serializationFailure);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("không thử lại lỗi nghiệp vụ", async () => {
    const error = new InventoryDocumentDomainError("CONFLICT", "Chỉ phiếu Nháp mới được sửa.");
    const run = vi.fn().mockRejectedValue(error);
    await expect(withTransactionRetry(run)).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("retry đóng phiếu nhập", () => {
  it("nhận cả lỗi serialization qua driver adapter pg", () => {
    expect(retryableInventoryReceiptTransaction(serializationFailure)).toBe(true);
    expect(retryableInventoryReceiptTransaction(driverAdapterSerializationFailure)).toBe(true);
    expect(retryableInventoryReceiptTransaction(new Error("khác"))).toBe(false);
  });
});
