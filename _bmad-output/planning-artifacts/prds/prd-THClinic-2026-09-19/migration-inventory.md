---
title: Migration Inventory — TH Clinic
status: needs-source-export
updated: 2026-09-19
owner: Migration
approver: Chủ phòng khám
---

# Migration Inventory

## Kiểm kê nguồn

### Schema snapshot từ AppSheet (chưa thay thế export)

Audit trực tiếp xác nhận source `Ultrasound` là Google Sheets và số cột hiện tại: `PATIENTS` 10, `TRANSACTIONS` 29, `MEDICINE_TRANS` 7, `MEDICINES` 11, `CONFIG` 5. Đây chỉ là bằng chứng schema; record count, revision, checksum và asset manifest vẫn phải lấy bằng export chính thức trước migration.

| Nguồn | Revision/file ID | Record count | Export checksum | Target | Tolerance | Trạng thái |
|---|---|---:|---|---|---:|---|
| `PATIENTS` |  |  |  | Bệnh nhân/Patient revision | 0 bản ghi cốt lõi | TO_CAPTURE |
| `TRANSACTIONS` |  |  |  | Lượt khám/Phiên bản lượt khám | 0 bản ghi và 0 chênh lệch tiền | TO_CAPTURE |
| `MEDICINE_TRANS` |  |  |  | Phiên bản toa thuốc/dòng toa | 0 bản ghi trong phạm vi | TO_CAPTURE |
| `MEDICINES` |  |  |  | Danh mục thuốc/quy cách/barcode | 0 thuốc chưa disposition | TO_CAPTURE |
| `CONFIG` |  |  |  | Cấu hình hoặc capability thay thế | 0 formula chưa disposition | TO_CAPTURE |
| Google Drive assets |  |  |  | Object store/archive | 100% asset có manifest; kiểm mở 100% PDF và ảnh được tham chiếu trong mẫu UAT | TO_CAPTURE |

## Mapping đã biết

| Source | Quy tắc đích | Xử lý lỗi |
|---|---|---|
| `PATIENTS.Hồ sơ bệnh án` | Không migrate cột ảo; truy vấn quan hệ Lượt khám | Reject nếu patient ID không hợp lệ |
| `PATIENTS.Phone/MobilePhone` | Giữ raw; tạo canonical string cho tìm kiếm | Dữ liệu mơ hồ vào hàng chờ xử lý, không tự suy diễn |
| `MEDICINES.Giá bán` | Chuẩn hóa/snapshot theo giao dịch | Reject giá âm/không parse được |
| `MEDICINES.RemindExpDate` | Không lưu; tính từ hạn dùng | Không áp dụng |
| `TRANSACTIONS` dereference | Không tạo cột vận hành lặp; dùng patient revision/artifact | Reject transaction thiếu patient mapping |
| `TRANSACTIONS.TranID` | Giữ source ID; sinh ID Web riêng | Duplicate source ID là lỗi |
| `TRANSACTIONS.Entryperson` | Map sang actor migration hoặc user nếu xác định được | Giá trị không map được vẫn giữ raw metadata |
| `TRANSACTIONS.Month/Year` | Không lưu; tính khi báo cáo | Không áp dụng |
| `MEDICINE_TRANS.unit price/price` | Giữ snapshot lịch sử và kiểm tra tổng | Chênh lệch tiền vào reconciliation queue |
| `CONFIG.Date/Count` | Recompute/replace/retire theo parity matrix | Chặn sign-off nếu chưa disposition |
| Số dư đầu kỳ | Batch ledger `OPENING_BALANCE` theo `cutover_id` | Sai lệch khác 0 chặn Cutover |

## Sampling nội dung

- 100% record count và ID cốt lõi được đối soát tự động.
- 100% tổng doanh thu theo phạm vi/ngày được đối soát tự động; sai lệch cho phép bằng 0.
- 100% số dư đầu kỳ theo thuốc/lô/vị trí được đối soát; sai lệch cho phép bằng 0.
- Nội dung lâm sàng: kiểm ít nhất 30 Lượt khám hoặc toàn bộ nếu tổng nhỏ hơn 30; bao phủ bản cũ nhất, mới nhất, có/không toa, có/không ảnh, và mọi loại mẫu siêu âm. Tỷ lệ pass phải 100%.
- Asset: kiểm checksum 100%; mở thủ công mọi asset của mẫu Lượt khám phía trên. Tỷ lệ pass phải 100%.
