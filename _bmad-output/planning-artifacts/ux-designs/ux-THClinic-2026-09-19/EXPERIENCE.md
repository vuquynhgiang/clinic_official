---
name: TH Clinic
status: final
sources:
  - DESIGN.md
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/appsheet-parity-matrix.md
updated: 2026-09-19
---

# TH Clinic — Experience Spine

## Foundation

Responsive web app trên Next.js, shadcn/ui và Tailwind. Primary surface là desktop/laptop cho một bác sĩ vận hành phòng khám; mobile/tablet hỗ trợ tra cứu và thao tác ngắn. `DESIGN.md` và `design-system/th-clinic/MASTER.md` là nguồn chuẩn visual. UI phải hoạt động tốt với keyboard, focus visible, reduced motion và màn hình 375px/768px/1024px/1440px.

Visual focus, destructive và completed states lần lượt dùng `{colors.ring}`, `{colors.destructive}` và `{colors.accent}` từ `DESIGN.md`; mọi state vẫn phải có text. Nếu mockup và spine khác nhau, hai spine là contract ưu tiên.

## Information Architecture

| Surface | Reached from | Purpose |
|---|---|---|
| Dashboard | App open | Việc cần xử lý hôm nay: lịch tái khám, hạn thuốc, doanh thu và tồn kho |
| Bệnh nhân | Sidebar/search | Tìm, tạo, xem lịch sử bệnh nhân |
| Phiếu khám | Bệnh nhân hoặc Dashboard | Tạo/sửa lượt khám, siêu âm, ảnh, toa thuốc, tổng tiền và chốt phiên bản |
| Preview tài liệu | Phiếu khám → `Tạo phiếu khám`/`Tạo toa thuốc` | Xem đúng loại tài liệu và phiên bản trước khi in hoặc tải PDF |
| Thuốc & kho | Sidebar | Danh mục, quy cách/barcode, lô/vị trí, nhập kho, tồn/thẻ kho, kiểm kê và cảnh báo |
| Phát thuốc | Phiếu khám/toa đã chốt | Xem phân bổ FEFO và xác nhận phát thủ công |
| Điều chỉnh | Lượt khám/toa đã chốt | Tạo version mới, xem chênh lệch và xử lý phát thêm/nhận hoàn |
| Nhắc hẹn | Dashboard/sidebar | Danh sách cần nhắc, với nhắc trước 2 ngày |
| Báo cáo | Sidebar | Doanh thu và báo cáo vận hành |
| Settings | User menu | Cấu hình cảnh báo, clinic profile và tài khoản |

Sidebar hiển thị từ `lg`; dưới `lg` dùng Sheet. Modal chỉ sâu một cấp. Mọi surface có deep link theo ID khi phù hợp.

→ Visual reference: [Workspace khám–toa–FEFO](mockups/key-clinical-workspace.html) minh họa Clinical form, Prescription editor, FEFO preview và Flow 1 ở trạng thái `DRAFT`. Các surface còn lại là spine-only trong V1. Hai spine thắng nếu mock và contract khác nhau.

## Voice and Tone

| Do | Don't |
|---|---|
| `Tạo phiếu in` | `Chạy Bot in báo cáo` |
| `Đã lưu phiếu khám.` | `Lưu thành công!!!` |
| `Còn 12 ngày` / `Hết hạn hôm nay` | Chỉ hiển thị chấm màu |
| `Nhắc hẹn ngày 18/09 cho lịch khám 20/09.` | `Bạn có notification mới` |
| Lỗi nói rõ cách sửa | `Có lỗi xảy ra` không có hướng dẫn |

## Component Patterns

| Component | Behavioral rules |
|---|---|
| App shell | Route active rõ; deep link giữ context; dưới `lg` điều hướng bằng Sheet và trả focus về trigger khi đóng |
| Dashboard cards | Click card mở danh sách với cùng filter; card có thời điểm cập nhật và không tính draft như completed |
| Clinical form | Section theo thông tin bệnh nhân, khám, siêu âm, kết luận; validate inline; giữ dữ liệu khi lỗi |
| Patient search | Search theo tên, điện thoại, mã; debounce; empty state có hành động tạo mới |
| Visit status | `DRAFT` sửa được; `CONFIRMED` hiển thị read-only; sửa sau chốt tạo version mới |
| Prescription editor | Nằm trong đúng lượt khám; dòng thuốc hiển thị quy cách, số lượng, đơn giá/tạm tính; nháp không trừ tồn |
| FEFO preview | Đọc tồn hiện tại; hiển thị lô/hạn/vị trí và phần chia nhiều lô; preview không ghi ledger |
| Dispense confirmation | Chỉ khả dụng với toa đã chốt; summary nêu lượng xuất/tồn bị tác động; backend tính lại FEFO; allocation thay đổi phải được xem và xác nhận lại |
| Print action | `Tạo phiếu khám` và `Tạo toa thuốc` là hai lệnh rõ ràng; mở preview; không tự chạy background |
| Expiry list | Sắp xếp quá hạn trước, sau đó theo số ngày còn lại; hiển thị ngày hạn và chênh lệch |
| Reminder list | Chỉ đưa vào danh sách khi `current_date = revisit_date - 2 ngày`; quá hạn chuyển nhóm riêng |
| Inventory mutation | Phát thuốc cần xác nhận; UI hiển thị rõ side effect tồn kho và không cho sửa ledger lịch sử |
| Adjustment workspace | Hiển thị before/after/delta; phần phát thêm và nhận hoàn có trạng thái độc lập; không ngầm sửa lịch sử; dữ liệu dùng semantic table có caption/header |

## State Patterns

| State | Treatment |
|---|---|
| Loading | Skeleton giữ đúng layout; không nhảy bố cục |
| Empty | Nói rõ không có dữ liệu và một CTA phù hợp |
| Validation error | Error text sát field, focus field đầu tiên lỗi, không mất dữ liệu |
| Save success | Toast ngắn + cập nhật status; không điều hướng bất ngờ |
| Print preview loading | Hiển thị trạng thái đang chuẩn bị phiếu; cho phép retry |
| Print failed | Giữ nguyên phiếu khám, nêu lỗi và nút thử lại |
| Expired medicine | Destructive semantic + text `Đã hết hạn`; không cho chọn xuất nếu backend chặn |
| Confirmed visit edit | Giải thích sẽ tạo phiên bản mới; yêu cầu lý do nếu policy yêu cầu |
| FEFO changed | Giữ toa và dữ liệu form; thay allocation cũ bằng preview mới, giải thích tồn đã thay đổi và yêu cầu xác nhận lại |
| Duplicate submit | Disable action khi đang xử lý; retry cùng lệnh hiển thị kết quả đã commit, không tạo bản ghi thứ hai |
| Partial adjustment | Hiển thị số yêu cầu, đã thực hiện và còn lại cho từng thuốc; không báo hoàn tất khi còn nghĩa vụ |
| Session expired | Giữ draft cục bộ/an toàn nếu có; yêu cầu đăng nhập lại và quay về đúng lượt khám, không submit mutation ngầm |
| Document preview | Heading nêu `Phiếu khám` hoặc `Toa thuốc`, version và ngày; ảnh có text thay thế; PDF/canvas không là nguồn nội dung duy nhất |

## Interaction Primitives

- Tab order theo thứ tự đọc; `Esc` đóng dialog/sheet; `Enter` submit form khi không gây nhầm lẫn.
- Nút icon phải có accessible label; không dùng hover-only action trên mobile.
- Thao tác nguy hiểm (hủy phiếu, hoàn thuốc) cần confirm dialog nêu rõ hậu quả.
- Loading action phải disable duplicate submit và hiển thị progress.
- Không dùng animation để truyền thông tin duy nhất; tôn trọng `prefers-reduced-motion`.

## Accessibility Floor

- WCAG 2.2 AA cho contrast, keyboard và focus.
- Field có label thật, không dùng placeholder thay label.
- Bảng có header semantic; status có text và không chỉ dựa vào màu.
- Preview ảnh siêu âm có alt text hoặc nhãn mô tả phù hợp.
- Toast quan trọng dùng `aria-live`; lỗi validation được liên kết với field.
- Tap/click target tối thiểu 44×44px.
- Bảng FEFO, tồn kho và delta điều chỉnh có caption/header semantic; mỗi row có accessible name gồm thuốc, lô, vị trí và số lượng.
- Dialog xác nhận phát/hủy/hoàn focus vào heading, mô tả đầy đủ tác động tồn/doanh thu và trả focus về trigger khi đóng.

## Responsive & Platform

| Breakpoint | Behavior |
|---|---|
| `≥ 1024px` | Sidebar đầy đủ; form khám hai cột khi đủ rộng; bảng hiển thị toàn bộ cột ưu tiên |
| `768–1023px` | Sidebar icon rail/sheet; form một cột; bảng cho phép chọn cột |
| `< 768px` | Top bar + Sheet navigation; form một cột; action chính sticky cuối màn hình |

## Key Flows

### Flow 1 — Hoàn tất lượt khám, in và phát thuốc (Bác sĩ An, buổi khám hằng ngày)

1. Bác sĩ An mở bệnh nhân hoặc chọn `Phiếu khám mới`.
2. Nhập nội dung khám/siêu âm, hình ảnh và các dòng toa thuộc lượt khám.
3. Lưu `DRAFT`; hệ thống validate tại field và cho xem FEFO preview nhưng chưa trừ tồn.
4. An kiểm tra tổng tiền rồi bấm `Chốt lượt khám`; phiên bản trở thành read-only.
5. An chọn `Tạo phiếu khám` hoặc `Tạo toa thuốc`, kiểm tra preview đúng loại tài liệu rồi in.
6. An mở `Phát thuốc`, xem lô/hạn/vị trí được đề xuất và bấm `Xác nhận phát thuốc`.
7. **Climax:** toa hiển thị đã phát, tồn được cập nhật đúng một lần và tài liệu vẫn gắn với đúng phiên bản đã chốt.

Nếu thiếu field bắt buộc, không chốt và form giữ nguyên dữ liệu. Nếu tồn thay đổi sau preview, hệ thống hiển thị allocation mới để An xác nhận lại; không tự xuất kho.

### Flow 2 — Nhắc lịch tái khám (Bác sĩ An, đầu ngày làm việc)

1. Dashboard tính `reminder_date = revisit_date - 2 ngày` theo timezone phòng khám.
2. Đến đúng `reminder_date`, lịch xuất hiện trong `Nhắc hẹn`.
3. An mở đúng bệnh nhân và lượt khám đã tạo lịch hẹn để chủ động liên hệ bên ngoài hệ thống.
4. **Climax:** An thấy rõ bệnh nhân cần nhắc hôm nay và nhóm lịch quá hạn, không phải tự tính ngày.

### Flow 3 — Xử lý thuốc hết hạn (Bác sĩ An, kiểm tra kho)

1. Dashboard đọc `days_until_expiry = expiry_date - current_date`.
2. Thuốc được nhóm theo quá hạn, hết hạn hôm nay, còn hạn.
3. An mở thuốc để xem lô/vị trí và chọn nghiệp vụ hủy hết hạn có lý do.
4. Backend chặn phát thuốc nếu lô không hợp lệ; UI giải thích lý do.
5. **Climax:** bút toán hủy được ghi append-only, tồn khả dụng giảm đúng một lần và lô hết hạn không còn được FEFO đề xuất.

### Flow 4 — Điều chỉnh toa sau phát (Bác sĩ An, bệnh nhân đổi toa)

1. An mở toa đã phát và chọn `Điều chỉnh`.
2. Hệ thống tạo version nháp kế nhiệm, hiển thị before/after và delta thuốc/tiền.
3. An nhập lý do và xác nhận; phần tăng tạo nghĩa vụ phát thêm, phần giảm tạo nghĩa vụ nhận hoàn.
4. Khi nhận thuốc thực tế, An ghi số lượng và tình trạng; thuốc bán lại được và thuốc phải hủy được phân biệt rõ.
5. **Climax:** màn hình hiển thị chính xác số đã xử lý/còn lại; doanh thu và tồn chỉ đổi theo phần thực tế hoàn tất, lịch sử cũ không bị ghi đè.

Nếu command lỗi, nghĩa vụ vẫn giữ nguyên số còn lại và dữ liệu nhập không mất; retry cùng lệnh không tạo lần thực hiện thứ hai.

### Flow 5 — Nhập kho và kiểm kê (Bác sĩ An, cuối buổi nhận hàng)

1. An mở `Thuốc & kho` → `Phiên nhập kho`, quét/chọn thuốc và nhập lô, hạn, quy cách, số lượng, vị trí.
2. Hệ thống giữ phiên ở `DRAFT`, hiển thị lỗi tại từng dòng và chưa thay đổi tồn.
3. An xem summary rồi xác nhận đóng phiên.
4. Khi kiểm kê sau đó, An nhập số thực tế và lý do cho chênh lệch trước khi xác nhận điều chỉnh.
5. **Climax:** tồn và thẻ kho hiển thị đúng các bút toán append-only; retry đóng phiên/điều chỉnh không ghi trùng.

Nếu một dòng không hợp lệ hoặc tồn nguồn không đủ cho nghiệp vụ giảm, toàn bộ command thất bại và không để lại thay đổi một phần.

### Flow 6 — Kiểm soát ngày làm việc (Bác sĩ An, cuối ngày)

1. An mở Dashboard và xem lượt khám, doanh thu ròng, toa chờ phát, phiên nhập nháp, cảnh báo tồn/hạn và lịch tái khám.
2. An chọn một card để mở danh sách chi tiết với cùng bộ lọc.
3. Từ một dòng, An truy ngược về lượt khám, posting doanh thu hoặc bút toán kho nguồn.
4. **Climax:** số tổng hợp và danh sách chi tiết khớp nhau, có thời điểm cập nhật và không tính dữ liệu nháp.

Nếu một nhóm dữ liệu tải lỗi, card đó hiển thị error/retry riêng; các nhóm còn lại vẫn đọc được và không hiển thị số 0 gây hiểu nhầm.
