---
name: TH Clinic
status: final
description: Responsive clinical operations interface for one doctor, optimized for safe visits, dispensing, inventory and reporting.
sources:
  - design-system/th-clinic/MASTER.md
  - design-system/th-clinic/pages/dashboard.md
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md
updated: 2026-09-19
colors:
  primary: '#0284C7'
  primary-foreground: '#FFFFFF'
  secondary: '#0891B2'
  accent: '#16A34A'
  background: '#F0F9FF'
  foreground: '#0C4A6E'
  card: '#FFFFFF'
  muted: '#E8F2F8'
  muted-foreground: '#475569'
  border: '#BAE6FD'
  destructive: '#DC2626'
  ring: '#0284C7'
typography:
  body:
    fontFamily: 'Fira Sans'
    fontSize: 16px
    lineHeight: '1.5'
  data:
    fontFamily: 'Fira Code'
    fontSize: 14px
    lineHeight: '1.4'
rounded:
  sm: 6px
  md: 8px
  lg: 12px
spacing:
  unit: 4px
  page-gutter: 24px
  section: 24px
components:
  primary-button:
    background: '{colors.primary}'
    foreground: '{colors.primary-foreground}'
    radius: '{rounded.md}'
  success-state:
    background: '{colors.accent}'
  alert-state:
    background: '{colors.destructive}'
  fefo-allocation:
    background: '{colors.card}'
    border: '{colors.border}'
    radius: '{rounded.md}'
---

# TH Clinic — Design Spine

## Brand & Style

TH Clinic là công cụ vận hành cho một bác sĩ/phòng khám nhỏ. Giao diện phải tạo cảm giác tin cậy, rõ ràng và nhanh, ưu tiên đọc dữ liệu và hoàn tất nghiệp vụ hơn trang trí. Visual direction là Minimalism & Swiss Style: lưới rõ, khoảng cách có chủ đích, màu clinical blue làm trục và health green cho trạng thái tích cực.

Không dùng gradient, glassmorphism, emoji làm icon hoặc animation gây phân tán. Icon dùng SVG nhất quán (Lucide hoặc bộ tương đương). Trạng thái không được chỉ biểu diễn bằng màu; luôn có nhãn hoặc text.

## Colors

- **Primary blue** `{colors.primary}`: hành động chính, liên kết, active navigation.
- **Secondary cyan** `{colors.secondary}`: nhóm thông tin phụ và highlight nhẹ.
- **Health green** `{colors.accent}`: đã hoàn tất, còn hàng, phiếu đã sẵn sàng.
- **Alert red** `{colors.destructive}`: hết hạn, lỗi, hành động nguy hiểm.
- **Soft blue canvas** `{colors.background}` và card trắng: nền làm việc, giữ tương phản rõ.
- Tất cả text body phải đạt tương phản WCAG AA; focus ring dùng `{colors.ring}`.

## Typography

Fira Sans là font giao diện và microcopy; Fira Code chỉ dùng cho mã hồ sơ, mã thuốc, số lượng và số liệu cần căn thẳng. Body tối thiểu 16px, line-height khoảng 1.5. Tiêu đề dùng sans-serif đậm vừa, không dùng all-caps dài.

## Layout & Spacing

Desktop là surface chính: sidebar điều hướng cố định ở `lg`, content có max-width hợp lý và dashboard dùng grid dày vừa. Tablet thu sidebar thành icon rail; mobile dùng sheet từ top bar. Gutter chuẩn 24px desktop và 16px mobile; spacing dựa trên bội số 4px.

Các màn hình nhập liệu có hai vùng: thông tin chính và hành động cuối form. Không dùng modal lồng modal. Bảng dữ liệu phải có header rõ, cột tiền/số căn phải, và không tạo horizontal scroll ngoài chủ ý.

## Elevation & Depth

Ưu tiên phân cấp bằng nền, border nhẹ và khoảng cách. Card dùng shadow rất nhẹ chỉ khi cần tách khỏi canvas; không dùng shadow để thay thế hierarchy. Bảng và form cần border/focus rõ hơn card thông thường.

## Shapes

Input, button và card dùng bo góc nhỏ đến vừa (`6–12px`), không dùng pill cho control chính. Badge trạng thái có thể dùng pill nhưng vẫn phải có text. Kích thước vùng bấm tối thiểu 44×44px.

## Components

- **App shell:** sidebar + top bar; sidebar hiển thị Dashboard, Bệnh nhân, Phiếu khám, Thuốc & kho, Nhắc hẹn, Báo cáo.
- **Dashboard cards:** chỉ số hôm nay, thuốc sắp hết hạn, lịch tái khám, doanh thu; mỗi card có title, giá trị, trạng thái và link hành động.
- **Clinical form:** label luôn hiển thị, helper/error text ngay dưới field, field bắt buộc có chỉ dấu không phụ thuộc placeholder.
- **Patient search:** input search với kết quả dạng row; tên là text chính, mã hồ sơ và số điện thoại là metadata; empty state có một primary action tạo mới.
- **Visit status:** badge có text `Nháp`, `Đã chốt`, `Đã hủy`; màu chỉ hỗ trợ, không thay thế label.
- **Prescription editor:** bảng/stack dòng thuốc, cột số lượng–đơn giá căn phải; tổng tiền tách bằng border và font weight, không dùng card màu trang trí.
- **Print actions:** `Tạo phiếu khám` dùng template đã duyệt; `Tạo toa thuốc` dùng mẫu Web riêng. Preview luôn ghi rõ loại tài liệu và phiên bản nguồn trước khi `In`/`Tải PDF`.
- **FEFO allocation:** mỗi dòng thuốc hiển thị lô, hạn dùng, vị trí và số lượng phân bổ; lô ngoại lệ có lý do bằng text, không chỉ dùng màu.
- **Dispense confirmation:** summary surface dùng `{colors.card}` + `{colors.border}`; action xác nhận dùng primary, lỗi/thiếu tồn dùng `{colors.destructive}` kèm text.
- **Expiry/reminder list:** hiển thị số ngày chênh lệch bằng text (`Còn 12 ngày`, `Hết hạn hôm nay`), không chỉ chấm màu.
- **Inventory mutation:** form xác nhận hiển thị loại nghiệp vụ, thuốc/lô/vị trí, số lượng trước–sau và lý do; không có control sửa ledger cũ.
- **Adjustment workspace:** before/after/delta theo hàng; tăng và giảm có ký hiệu +/− và text, không chỉ dựa vào green/red.
- **Toast/alert:** thông báo lưu, lỗi, retry; không dùng toast cho lỗi validation cần sửa tại field.

## Do's and Don'ts

| Do | Don't |
|---|---|
| Dùng SVG icon có aria-label khi cần | Dùng emoji thay icon |
| Hiển thị lỗi sát field và giữ dữ liệu đã nhập | Chỉ báo lỗi ở đầu trang |
| Dùng blue/green/red theo semantic token | Dùng màu tùy ý trong từng component |
| Cho preview phiếu trước khi in | Tự động tạo Bot ngoài ý muốn |
| Tôn trọng keyboard focus và reduced motion | Ẩn focus ring hoặc animation bắt buộc |
