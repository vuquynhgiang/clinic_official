---
id: SPEC-inv-001-inventory-ledger
companions:
  - domain-rules.md
sources: []
---

> **Hợp đồng chuẩn.** SPEC này và các file trong `companions:` là hợp đồng đầy đủ để xây dựng, kiểm thử và xác nhận INV-001.

# INV-001 — Inventory Ledger

## Why

TH Clinic cần một lõi tồn kho có thể kiểm toán trước khi chuyển dần khỏi AppSheet/Google Sheets. Nhân viên kho và các luồng nghiệp vụ sau này cần một nguồn sự thật duy nhất, không mất lịch sử và không tạo số dư sai khi giao dịch thất bại hoặc bị gửi lại.

## Capabilities

- **CAP-1**
  - **intent:** Hệ thống ghi nhận một biến động nhập hoặc xuất thành bản ghi tồn kho bất biến.
  - **success:** Bản ghi lưu đúng loại, vị trí, thuốc, lô, lượng thay đổi, người thực hiện và thời điểm; không có luồng nghiệp vụ update/delete.
- **CAP-2**
  - **intent:** Hệ thống duy trì số dư theo vị trí, thuốc và lô từ các biến động ledger.
  - **success:** Nhập 100 rồi xuất 30 trong cùng tổ hợp cho số dư 70; mỗi lần ghi ledger và đổi số dư cùng commit hoặc cùng rollback.
- **CAP-3**
  - **intent:** Hệ thống bảo vệ tồn kho khỏi giao dịch xuất vượt số lượng hiện có.
  - **success:** Giao dịch làm số dư âm trả lỗi nghiệp vụ, không tạo ledger và không thay đổi số dư.
- **CAP-4**
  - **intent:** Hệ thống xử lý an toàn khi client gửi lại cùng một yêu cầu.
  - **success:** Hai request có cùng idempotency key chỉ tạo một ledger và chỉ thay đổi số dư một lần.

## Constraints

- AppSheet/Google Sheets vẫn là production source of truth; INV-001 chỉ chạy trên môi trường development và không dual-write production.
- `INVENTORY_LEDGER` là append-only; mọi thay đổi số dư phải bắt đầu từ một ledger entry.
- Ledger entry và số dư tương ứng phải được ghi trong cùng database transaction.
- Dùng TypeScript, Next.js, PostgreSQL, Prisma, Zod và Vitest trong một monolith.

## Non-goals

- Phiên nhập kho, barcode/QR, FEFO, xuất kho từ kê toa, PDF, giao diện người dùng và migration production.
- Authentication hoàn chỉnh; INV-001 chỉ nhận một định danh người thực hiện đã được xác thực bởi caller trong tương lai.

## Success signal

Một test tích hợp chứng minh chuỗi nhập 100, xuất 30 cho số dư 70; xuất thêm 71 bị rollback; retry một request không tạo bản ghi hoặc biến động số dư thứ hai.

## Open Questions

- Mô hình định danh `performed_by` và chính sách bảo vệ dữ liệu nhân viên nào sẽ áp dụng khi tích hợp authentication?
