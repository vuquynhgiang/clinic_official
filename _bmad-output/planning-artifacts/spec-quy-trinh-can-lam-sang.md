---
title: 'Spec - Chặng Cận lâm sàng trong quy trình khám'
type: 'spec'
created: '2026-11-12'
status: 'đã duyệt (2026-11-12); B0 đến B4 đều đã làm (B4 thu trước: 2026-11-14)'
related: 'quy-trinh-mo-rong-ke-hoach.md (giai đoạn B), docs/clinical.md, rbac-spec.md'
---

# Spec: chặng Cận lâm sàng

## 1. Mục tiêu và phạm vi

Bác sĩ chỉ định dịch vụ cận lâm sàng (xét nghiệm, siêu âm, chụp chiếu) trong lúc khám. Bệnh nhân đi làm, kỹ thuật viên hoặc bác sĩ ghi kết quả, bệnh nhân quay lại bác sĩ đọc kết quả, rồi bác sĩ hoàn thành phiếu như hiện nay. Tiền cận lâm sàng nằm trong tiền phải thu của phiếu và đi qua chặng Thu ngân đã có.

**Có trong spec:** danh mục dịch vụ có giá, chỉ định, ghi kết quả (văn bản kèm tệp), chặn hoàn thành phiếu khi còn chỉ định chưa có kết quả, tiền phải thu gồm cận lâm sàng, hiển thị trên phòng chờ, màn làm việc của kỹ thuật viên, cấu hình thời điểm thu tiền theo từng phòng khám, quyền và báo cáo.

**Ngoài spec (để sau):** gửi xét nghiệm ra ngoài, kết nối máy xét nghiệm, khoảng tham chiếu và cảnh báo bất thường, hàng đợi riêng cho từng phòng cận lâm sàng, gói dịch vụ (combo), app mobile.

**Điều kiện bật:** gói cước có cờ `ALLOW_SUBCLINICAL` **và** chặng `PARACLINICAL` bật trong Cấu hình quy trình. Thiếu một trong hai thì mọi API cận lâm sàng trả `ERR_PLAN_UPGRADE_REQUIRED` hoặc 409, giao diện không hiện gì. Phòng khám không bật thì hành vi hiện tại không đổi.

## 2. Quyết định đã chốt (2026-11-12)

| Câu hỏi | Quyết định |
|---|---|
| Thu tiền cận lâm sàng lúc nào | **Cấu hình theo từng phòng khám** (mục 6): mặc định thu một lần ở cuối, tùy chọn thu trước khi làm |
| Ai nhập kết quả, dạng gì | Kỹ thuật viên **hoặc** bác sĩ; văn bản kèm tệp (ảnh, PDF) |
| Hoàn thành phiếu khi chưa có kết quả | **Chặn** cho tới khi mọi chỉ định có kết quả hoặc bị hủy |
| Giá | Danh mục dịch vụ có **giá cố định**; giá chụp lại lúc chỉ định |

## 3. Luồng nghiệp vụ

```
Bác sĩ chỉ định ──► (thu trước nếu cấu hình) ──► Làm ──► Có kết quả ──► Bác sĩ đọc, hoàn thành phiếu ──► Thu ngân
   ORDERED                                      IN_PROGRESS   RESULTED
```

- Chỉ định chỉ tạo được khi phiếu khám còn `DRAFT`. Một dịch vụ có thể chỉ định nhiều lần (chụp lại), mỗi lần là một dòng riêng.
- Trạng thái chỉ định: `ORDERED` → `IN_PROGRESS` (kỹ thuật viên bấm bắt đầu) → `RESULTED` (đã ghi kết quả); `CANCELLED` (hủy kèm lý do) từ `ORDERED` hoặc `IN_PROGRESS`. Chỉ định `RESULTED` không hủy được; sửa nội dung kết quả khi phiếu còn nháp thì được (ghi audit).
- Phiếu đã hoàn thành khóa sửa như hiện nay, gồm cả kết quả. Mở lại phiếu (hoàn kho) vẫn cần hủy khoản thu trước; sau khi mở lại, kết quả sửa được trở lại.

## 4. Mô hình dữ liệu

**`paraclinical_services`** (danh mục): `id`, `code` (duy nhất), `name`, `price` (≥ 0), `active`, `created_at`, `updated_at`. Ngừng dùng bằng `active=false`, không xóa dịch vụ đã có chỉ định.

**`visit_paraclinical_orders`** (chỉ định): `id`, `visit_id`, `service_id`, `service_name_snapshot`, `price_snapshot`, `status`, `ordered_by`, `ordered_at`, `started_by`, `started_at`, `result_text`, `resulted_by`, `resulted_at`, `cancel_reason`, `cancelled_by`, `cancelled_at`, `idempotency_key` (duy nhất). Ràng buộc: `RESULTED` thì có `resulted_at`; `CANCELLED` thì có lý do.

**`visit_attachments`**: thêm cột `order_id` (tùy chọn) để gắn tệp vào một chỉ định; tái dùng cơ chế tải lên, thumbnail và quyền hiện có.

**`tenant_settings`**: thêm `paraclinical_pay_timing` (`AT_END` mặc định | `BEFORE_PERFORMING`), sửa bằng quyền `workflow.manage`, ghi audit như các cài đặt khác.

**Không lưu** tổng tiền cận lâm sàng hay cờ "đã thanh toán cận lâm sàng": cả hai tính ra từ chỉ định và các khoản thu.

## 5. Tiền phải thu

Tiền phải thu = phí khám + tiền toa (không tính dòng mua ngoài) + tổng `price_snapshot` của các chỉ định **chưa hủy**.

**Rủi ro lớn nhất của spec này:** công thức này hiện được viết lại ở ít nhất 9 nơi (kho `prisma-visit-repository`, `prisma-queue-repository`, `prisma-payment-repository`, `payment-info`, `prisma-debt-repository`, trang phiếu thu, hai dataset báo cáo `visits` và `receivables`, và hiển thị trên màn bệnh nhân và phiếu khám). Thêm số hạng thứ ba mà quên một nơi sẽ làm lệch số tiền giữa các màn hình.

**Cách xử lý (bắt buộc làm trước):** gom về **một nơi** mỗi phía: hàm TypeScript `visitAmountDue` (`src/shared/visit-amount.ts`) cho mọi nơi tính bằng TypeScript, và view SQL `visit_amounts` cho báo cáo và công nợ; test đối chiếu hai phía trên cùng dữ liệu (`tests/clinical/visit-amount.integration.test.ts`). **B0 đã làm (2026-11-12)**, không đổi hành vi. Khi B2 thêm tiền cận lâm sàng: sửa view bằng một migration và thêm tham số bắt buộc cho `visitAmountDue`, trình biên dịch sẽ chỉ ra từng nơi còn thiếu.

## 6. Thời điểm thu tiền (cấu hình theo phòng khám)

**`AT_END` (mặc định):** không có gì mới. Cận lâm sàng cộng vào tiền phải thu và bệnh nhân trả một lần ở thu ngân sau khi phiếu hoàn thành.

**`BEFORE_PERFORMING`:** bệnh nhân đóng tiền cận lâm sàng trước khi làm.
- Cho phép **thu trên phiếu còn `DRAFT`**, chỉ cho phần tiền cận lâm sàng chưa thu (tổng chỉ định chưa hủy trừ đã thu). Các khoản thu này là cùng bảng `visit_payments`, cùng số phiếu thu, cùng hủy thu.
- Kỹ thuật viên chỉ bấm "Bắt đầu" được khi **đã thu đủ** tiền cận lâm sàng của phiếu. Chưa đủ thì nút khóa kèm lý do, hộp thoại thu tiền mở từ phòng chờ hoặc thẻ chỉ định.
- Khi phiếu hoàn thành, phần còn lại (phí khám, toa) thu ở cuối như thường; đã thu trước được trừ vào. Công nợ vẫn tính ra theo công thức cũ.
- Hủy chỉ định đã thu tiền: tiền thuộc về khoản thu, không tự biến mất; thu ngân hủy khoản thu hoặc để khoản đã thu trừ vào phần phải thu còn lại. Spec chọn: **cho phép dư tạm thời không**; hủy chỉ định đã thu bị chặn cho tới khi hủy khoản thu tương ứng (đơn giản, tránh tiền "treo").
- Hủy số hoặc hủy lượt khám nháp đã có khoản thu bị chặn cho tới khi hủy khoản thu.

Đổi cấu hình khi đã có khoản thu dở dang không ảnh hưởng phiếu đó (đã thu thì giữ nguyên); chỉ áp từ chỉ định mới.

## 7. Phòng chờ, màn kỹ thuật viên, màn bác sĩ

**Vị trí bệnh nhân vẫn suy ra**, không thêm cột trạng thái:
- Thẻ đang khám có chỉ định `ORDERED` hoặc `IN_PROGRESS` thì nằm ở cột **Đang cận lâm sàng** (chỉ hiện khi chặng bật).
- Khi mọi chỉ định đã có kết quả hoặc hủy mà phiếu còn nháp, thẻ về cột **Đang khám** kèm chip "Có kết quả".
- Các cột còn lại như hiện nay. Cột mới cũng kéo thả được.

**Màn kỹ thuật viên** `/paraclinical`: danh sách chỉ định đang mở theo thứ tự hàng đợi; Bắt đầu; Ghi kết quả (văn bản + tải tệp); tìm theo bệnh nhân. Quyền `paraclinical.perform`.

**Màn phiếu khám của bác sĩ:** thêm mục **Cận lâm sàng**: chỉ định từ danh mục (tìm theo tên hoặc mã), trạng thái từng dòng, xem kết quả và tệp, hủy chỉ định kèm lý do. Nút "Hoàn thành phiếu" báo rõ còn chỉ định chưa có kết quả.

**Cấu hình:** tab Thông tin doanh nghiệp (quy trình khám) có thêm lựa chọn thời điểm thu tiền khi chặng Cận lâm sàng bật; một màn **Dịch vụ cận lâm sàng** (danh mục) ở Cấu hình hoặc cạnh Danh mục thuốc, quyền `paraclinical.catalog`.

## 8. Quyền, API, báo cáo

**Quyền mới:** `paraclinical.order` (Bác sĩ, Quản lý), `paraclinical.perform` (Kỹ thuật viên, Bác sĩ, Quản lý), `paraclinical.catalog` (Quản lý; chủ phòng khám luôn có). Gắn cờ gói `ALLOW_SUBCLINICAL` trong `PERMISSION_PLAN_FLAGS` như `stock.*` gắn `ALLOW_INVENTORY`. Chỉnh được trong tab Vai trò.

**API (dự kiến):**
- `GET/POST/PATCH /api/clinical/paraclinical/services` (danh mục).
- `GET/POST /api/clinical/visits/:id/paraclinical-orders` (liệt kê, chỉ định; idempotency key).
- `POST .../paraclinical-orders/:orderId/start`, `.../result`, `.../cancel`.
- `GET /api/clinical/paraclinical/queue` (màn kỹ thuật viên).
- `POST /visits/:id/complete` thêm kiểm tra: còn chỉ định `ORDERED` hoặc `IN_PROGRESS` thì 409 `ERR_PARACLINICAL_PENDING` trong cùng transaction (khóa dòng lượt khám như hiện nay).
- `POST /visits/:id/payment` cho phép phiếu `DRAFT` khi cấu hình `BEFORE_PERFORMING` (mục 6).

**Báo cáo:** nguồn `paraclinical_orders` (quyền `dataset.clinical`) với mẫu "Chỉ định cận lâm sàng theo dịch vụ" và "Thời gian từ chỉ định đến có kết quả".

## 9. Chia lát và thứ tự

| Lát | Nội dung | Rủi ro | Đổi hành vi hiện tại |
|---|---|---|---|
| **B0** | Gom công thức tiền phải thu về một nơi, có test đối chiếu TS và SQL | Thấp | Không |
| **B1** | Danh mục dịch vụ, chỉ định, kết quả, chặn hoàn thành khi còn chỉ định chưa có kết quả, quyền, cờ gói | Vừa | Chỉ khi chặng bật |
| **B2** | Tiền cận lâm sàng vào tiền phải thu ở mọi màn, phiếu thu in kèm dòng cận lâm sàng, báo cáo | Vừa | Chỉ khi có chỉ định |
| **B3** | Phòng chờ thêm cột Đang cận lâm sàng, màn kỹ thuật viên | Vừa | Chỉ khi chặng bật |
| **B4** | Thu trước (`BEFORE_PERFORMING`) | Cao: thu trên phiếu nháp | Chỉ khi cấu hình |

Mỗi lát độc lập đưa lên được, có test và qua cổng hồi quy. B4 để cuối vì là chỗ duy nhất phá quy ước "chỉ phiếu đã hoàn thành mới thu tiền".

## 10. Bất biến và kiểm chứng

- Kho vẫn chỉ trừ khi hoàn thành phiếu; cận lâm sàng **không** đụng sổ kho.
- Mọi thao tác ghi có idempotency key; vị trí bệnh nhân vẫn suy ra; không thêm cột tổng tiền hay cột đã-thanh-toán.
- Test: chỉ định, bắt đầu, kết quả, hủy theo đúng trạng thái; chặn hoàn thành khi còn chỉ định mở; đồng thời (hai người cùng ghi kết quả, cùng hoàn thành phiếu); tiền phải thu khớp ở mọi nơi trước và sau khi thêm chỉ định; cờ gói và quyền; hồi quy toàn bộ flow thu ngân, công nợ, hủy thu, mở lại phiếu.
- Với phòng khám không bật chặng: toàn bộ test hiện có giữ nguyên kết quả.

## 11. Câu hỏi còn mở (nhỏ, không chặn B0 và B1)

1. Kết quả có cần **bác sĩ xác nhận đã đọc** như một bước riêng không, hay có kết quả là xong? Spec hiện chọn: không có bước xác nhận.
2. Tệp kết quả tối đa bao nhiêu và loại nào? Đề xuất dùng đúng giới hạn của đính kèm phiếu khám hiện có.
3. Có cần **in phiếu chỉ định** đưa bệnh nhân cầm đi không? Đề xuất: có, làm ở B1 vì rẻ (cùng kiểu trang in toa).
