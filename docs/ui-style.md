# Style giao diện TH Clinic (áp dụng hiện tại)

Tài liệu mô tả style UI đang chạy trong ứng dụng Web (Next.js App Router + antd 6). Nguồn sự thật là code: token màu ở `src/app/globals.css`, cấu hình antd ở `src/app/theme-provider.tsx`, quy ước chung ở `AGENTS.md`. Khi đổi style, sửa ở các file đó rồi cập nhật tài liệu này.

## 1. Nguyên tắc chung

- **Gọn, nhiều dữ liệu, ít trang trí.** Ưu tiên đưa bảng/form lên ngay sau thanh công cụ; không lặp khối tiêu đề ba dòng (eyebrow + tiêu đề + mô tả) nếu tên menu đã hiển thị trong shell.
- **Một tông chủ đạo xanh ngọc (teal)** lấy từ logo TH, dùng cho nút chính, trạng thái đang chọn, tiêu đề nhóm form và nhấn thương hiệu.
- **Mọi màu đi qua token CSS**, không hardcode mã hex. Token tự đổi theo `[data-theme="dark"]` nên hardcode sẽ phá sự đồng nhất sáng/tối.
- **Không dùng khối `Alert` tô màu** cho ghi chú, cảnh báo hay trạng thái chung trong trang; dùng dòng chữ ngắn màu muted (component `Note`). `Alert` chỉ còn cho lỗi chặn thao tác trong popup.
- Chữ tiếng Việt, câu ngắn, nút là động từ ("Thêm mới", "Lưu", "Xác nhận").

## 2. Chữ

| Dùng cho | Font |
|---|---|
| Toàn bộ giao diện | **Be Vietnam Pro** (300–800), dự phòng `-apple-system, Segoe UI, Arial` |
| Mã định danh (mã hồ sơ, mã phiếu, nhãn nhỏ viết hoa), logo chữ | **Fira Code** |

- Cỡ chữ nền 14px; bảng 13px; tiêu đề cột 12px đậm 600 màu muted; ghi chú phụ 12–13px màu muted.
- Mã trong bảng (ví dụ cột Mã hồ sơ) dùng Fira Code đậm 600, màu `--primary-dark`.

## 3. Màu (token trong `globals.css`)

| Token | Sáng | Tối | Dùng cho |
|---|---|---|---|
| `--primary` | `#0e8a7b` | `#1fae9b` | Nút primary, trạng thái active, tiêu đề nhóm form, vòng tiến trình |
| `--primary-dark` | `#0b6b78` | `#7fc8d1` | Liên kết, nhấn phụ, mã trong bảng |
| `--primary-tint` | `#e8f6f3` | `#134e48` | Nền nhạt của tông chủ đạo (nền avatar, badge) |
| `--ink` | `#000000e0` | `#f4f7fb` | Chữ chính |
| `--muted` | `#00000073` | `#98a2b3` | Chữ phụ, tiêu đề cột, ghi chú |
| `--line` | `#d9d9d9` | `#30343b` | Đường kẻ, viền mảnh |
| `--surface` | `#fff` | `#151719` | Nền thẻ, popup, ô nhập |
| `--muted-surface` | `#f5f5f5` | `#1b1e23` | Nền hover, tiêu đề bảng, nút phụ |
| `--canvas` | `#fff` | `#08090b` | Nền trang |
| `--danger` | `#ff4d4f` | `#ff7875` | Lỗi, xóa |
| `--warning` | `#b26a00` | `#f0b45a` | Cảnh báo, trạng thái nháp |
| `--secondary` / `--accent` | `#13c2c2` / `#52c41a` | giữ nguyên | Nhấn phụ, thành công |
| `--ring` | = `--primary` | = `--primary` | Viền focus |

**Ngoại lệ bắt buộc dùng giá trị màu thật:** `colorPrimary` (`#0e8a7b`) và `colorLink` (`#0b6b78`) của antd trong `theme-provider.tsx` và `global-error.tsx` (antd cần số để tính bảng màu). Khi đổi tông, đổi cả hai nơi cho khớp `globals.css`.

Màu nền trộn: `color-mix(in srgb, var(--primary) 12%, var(--surface))` cho nền badge/icon, `--primary-soft` cho mục đang chọn.

## 4. Hình khối

- Bo góc: antd `borderRadius: 8`; thẻ và modal `--radius-card: 14px`; nút pill bo tròn hoàn toàn (999px); ô nhập kiểu form chuẩn không bo (chỉ gạch dưới).
- Bóng: `--shadow-sm` (`0 1px 2px`) cho thẻ, `--shadow-md` cho popup/dropdown. Theme tối dùng bóng đậm hơn.
- Viền mảnh 1px màu `--line`; ưu tiên đường kẻ ngang thay cho khung bao.
- Thanh cuộn mảnh 10px, màu theo `--ink` trong suốt.

## 5. Theme sáng/tối

- Chuyển theme bằng thuộc tính `data-theme` trên `<html>` (cookie `thclinic.theme` + localStorage); antd đổi thuật toán `darkAlgorithm`.
- Mọi component mới phải đẹp ở cả hai theme: chỉ dùng token, kiểm tra ô nhập (không được thành "hộp tô nền" ở theme tối), kiểm tra popup có nền `--surface`.
- Không đọc preference từ `localStorage` trực tiếp trong render client (gây lệch hydration); dùng snapshot cache hoặc `useHydrated`.

## 6. Khung ứng dụng (shell)

- **Sidebar trái** (nền `--surface` ở sáng, `--canvas` ở tối): logo "TH CLINIC" (Fira Code), menu có icon, mục đang chọn nền `--primary-soft` chữ `--primary`; nhóm con (Quản lý kho, Cấu hình hệ thống) thu gọn được; cuối sidebar là avatar + tên tài khoản.
- **Góc phải trên:** icon tìm kiếm chung (mở thanh tìm kiếm của từng trang) và chuông thông báo.
- **Nút Trợ lý AI nổi** ở góc dưới phải (vòng sáng xoay), hiện ở mọi trang trừ trang chủ.
- **Trang chủ = Trợ lý AI:** nền trắng ở sáng, ánh xanh ngọc phủ nhẹ ở các góc.
- Nội dung trang chiếm hết chiều ngang vùng nội dung; thẻ bảng **full-width**, cuộn ngang khi cần.

## 7. Tab và nút

- **Tab dạng pill** (`gcal-pill`): chữ muted, đang chọn nền `--muted-surface` chữ `--ink`; dùng cho Cấu hình hệ thống, Báo cáo, Lịch hẹn… Mỗi tab là một đường dẫn riêng.
- **Nút tạo mới:** pill teal `gcal-pill gcal-pill-primary gcal-create` có icon `+` và chữ "Thêm mới", đặt góc phải thanh công cụ.
- **Nút trong form/popup:** `Button type="primary"` cho hành động chính (Lưu, Xác nhận), nút phụ nền `--muted-surface`; nút nguy hiểm dùng `danger` (Xóa, Đóng phiếu) và có hộp xác nhận.
- **Nút trong bảng:** chỉ icon, `type="text"`, luôn có `Tooltip` + `aria-label` (Sửa, Xác nhận, Xóa).
- Nút chính của một khối (ví dụ "Thêm thuốc") đặt ở **góc phải dòng tiêu đề** của khối đó.
- Nút chỉ hiện khi có ngữ cảnh (ví dụ "Xóa thuốc" chỉ xuất hiện khi có dòng được tick, đặt bên trái nút "Thêm thuốc").

## 8. Form chuẩn (mọi form tạo/sửa/xem, trừ Phiếu khám)

Dùng `<Form {...STD_FORM_PROPS}>` (`src/app/components/std-form.ts`):

- Nhãn bên trái rộng **190px**, căn trái, không dấu hai chấm.
- Ô nhập **chỉ gạch dưới** (`variant="underlined"`), không viền, không nền tô, kể cả theme tối; các hàng không kẻ ngang.
- Dấu `*` đỏ đặt **sau nhãn**, cùng dòng với nhãn (CSS toàn cục đã đổi dấu mặc định của antd).
- Chia nhóm bằng tiêu đề `<h3 className="std-section">` (chữ `--primary`, đậm, kẻ ngang bên dưới). Với form có nhiều nhóm, đặt **tab neo ngang** ở đầu (`SectionTabs` / `SectionAnchor` / `useSectionNav` trong `std-form-nav.tsx`); nhóm đầu tiên **không** vẽ tiêu đề riêng vì tên nó đã là tab đầu.
- Hai ô cùng một dòng: bọc trong `<div className="std-pair">` (lưới 2 cột, nhãn hẹp 120px; về 1 cột ở màn hẹp).
- Lưới `Row`/`Col` bên trong tự được CSS dàn thành một cột.
- Ghi chú dưới ô nhập dùng `extra` (chữ nhỏ 12px muted); không thêm khối highlight.
- Bảng nhập liệu nằm cạnh form nên bọc trong `className="std-form"` và dùng `variant="underlined"` cho ô nhập trong bảng.

## 9. Popup (Modal)

- `centered`, **cho đóng khi bấm ra ngoài**, thân cuộn trong `std-form-scroll` để nút Lưu luôn nằm trong khung.
- **Tiêu đề một dòng** bằng `ModalTitle` (`src/app/components/modal-title.tsx`): icon badge vuông bo 8px (nền teal nhạt) + tên hành động. Icon theo ngữ cảnh: `Plus` tạo mới, `Edit` sửa, `Eye` xem chi tiết, `Search` popup chọn. Không lặp kiểu "eyebrow viết hoa + tiêu đề".
- Nút cuối popup: "Đóng/Hủy" (phụ) rồi nút chính ("Lưu", "Xác nhận").
- Popup chọn nhiều dòng (chọn thuốc, chọn tồn kho): bảng có checkbox, tìm kiếm ở trên, dùng chung quy tắc bảng.

## 10. Bảng danh sách

Dùng `ClinicTable` (`src/app/components/clinic-table.tsx`), `className="list-table"`:

- Card **full-width**, cuộn ngang khi cần, `size="small"`, tiêu đề cột nền `--muted-surface` chữ muted 12px đậm.
- Hàng hover nền `--muted-surface`; đường kẻ ngang `--line`.
- **Tương tác cột** (lưu theo trình duyệt qua `useTableColumns` trong `src/app/table-preferences.tsx`): kéo mép tiêu đề để đổi độ rộng (cả bằng phím mũi tên), kéo thả tiêu đề để đổi thứ tự, nút điều chỉnh (icon sliders) ở cột Thao tác để ẩn/hiện cột. Thứ tự và độ rộng chỉ là preference giao diện, không đổi contract dữ liệu.
- **Sắp xếp** theo cột bằng icon mũi tên ở tiêu đề (sắp xếp phía server khi danh sách có phân trang).
- **Phân trang** khi danh sách có thể tăng: căn giữa, hiện "1–10 / tổng".
- Hành động trong bảng là icon + tooltip + `aria-label`.
- Tiêu đề bảng được **ghim (sticky)** khi cuộn trang dài; các trang có tiêu đề lớn (Cấu hình, Báo cáo) ghim cả hàng tiêu đề trang và tab trên cùng.
- Dòng phụ (ngày giờ, người tạo) dùng ô xếp chồng hai dòng: dòng trên chữ thường, dòng dưới chữ 12px muted.
- Phiếu có mã dùng hàng mở rộng (dấu `+`) để xem chi tiết dòng, không mở trang mới.

## 11. Trạng thái và nhãn

- `Tag` không viền thừa, `marginInlineEnd: 0`: **Nháp** = vàng cam (warning), **Đã xác nhận / Đang dùng / Hoạt động** = xanh lá (success), **Đã đóng / Ngừng** = xám (default), **Lỗi / Vượt ngưỡng** = đỏ (error), nhãn thông tin = xanh dương nhạt (processing).
- Chỉ phiếu `DRAFT` được sửa/hủy trực tiếp; phiếu đã khóa hiện chữ muted "Đã khóa" ở cột thao tác.
- Quyền/gói chặn thao tác: nút bị `disabled` kèm tooltip lý do (`READ_ONLY_HINT`), không ẩn hẳn để người dùng hiểu vì sao.

## 12. Ghi chú, thông báo, trạng thái trống

- **Ghi chú trong trang:** `Note` (dòng chữ 13px muted, hoặc `tone="danger"` cho trạng thái xấu như phiếu đã hủy), đặt ngay dưới nội dung liên quan (ví dụ các mục còn thiếu của đơn thuốc quốc gia dưới bảng toa).
- **Thành công ngắn:** `message.success` của antd.
- **Lỗi chặn thao tác trong popup:** `Alert type="error"` ở đầu popup; lỗi domain hiện đúng lý do từ server (400/409), không dùng câu chung chung.
- **Trạng thái trống:** một dòng chữ muted trong bảng (`"Chưa có nhật ký nào."`), không minh họa.
- Giá và thành tiền chỉ hiện ở tab Chi phí và thanh toán của phiếu khám, không lặp ở các tab khác.

## 13. Ngày giờ và số

- **Thời điểm** (tạo, cập nhật, thực hiện): hiển thị `dd/MM/yy HH:mm` theo múi giờ `Asia/Ho_Chi_Minh`.
- **Ngày lịch** (hạn dùng, ngày sinh, ngày phiếu, ngày khám): hiển thị `d/M/yyyy` bằng `formatDateOnlyVi`; API truyền `YYYY-MM-DD`. "Hôm nay" luôn do backend xác định theo `CLINIC_TIME_ZONE`.
- Số tiền: `1.234.000 đ` (dấu chấm ngăn nghìn, hậu tố ` đ`, căn phải trong bảng). Số lẻ liều dùng dùng dấu phẩy (`0,5`).
- Số lượng thuốc tính theo đơn vị nhỏ nhất; đơn vị hiển thị là đơn vị kê đơn của thuốc, mặc định "Cái".

## 14. Mẫu giao diện đặc thù

- **Phiếu khám:** bố cục riêng (ngoài form chuẩn): thẻ bệnh nhân ở đầu, tab Khám/Cận lâm sàng/Toa thuốc/Chi phí. Toa thuốc khi sửa có cột Sáng/Trưa/Chiều/Tối/Số ngày/Thời điểm; sau khi lưu gộp thành cột "Cách dùng" dạng câu ("Uống sáng 1 viên, trưa 2 viên…, sau ăn, trong 5 ngày").
- **Phiếu kho (Nhập/Kiểm kê/Chuyển/Xuất):** chọn vị trí bằng ô chọn nhóm "Chi nhánh › Kho", nhãn "mã vị trí · loại khu vực". Phiếu nhập có hai view (icon theo thuốc / theo vị trí) cùng sửa một dữ liệu; mỗi dòng mở rộng để chia vị trí.
- **Quầy dược:** mỗi dòng thuốc có mục gập "Vị trí xuất" (tiêu đề tóm tắt vị trí và `đã chia/cần` màu xanh khi đủ, đỏ khi thiếu; dòng chưa đủ tự mở).
- **Cây kho (Cấu hình → Kho):** cây khu vực → dãy → kệ → tầng → vị trí, mỗi nút có icon thêm/sửa; khu không xuất bán gắn tag vàng.
- **Trợ lý AI:** khung nhập bo tròn lớn có viền gradient teal; nút `+` mở menu (đính kèm ảnh chứng từ, hạn mức còn lại); vòng tròn % hạn mức credit trong menu; danh sách tin nhắn tự cuộn xuống cuối, tin cuối luôn nằm trên ô nhập dính đáy.
- **Báo cáo:** hàng tiêu đề trang và tab ghim cùng header bảng; thông tin báo cáo xếp thành hai hàng nhãn/giá trị, tổng số nằm dưới cùng với chữ số in đậm.

## 15. Khả năng truy cập và responsive

- Mọi nút icon có `aria-label`; tab và liên kết dùng phần tử `button`/`a` thật; viền focus 2px `--ring`.
- Nhãn bảng resize có `role="separator"` và điều khiển bằng phím mũi tên.
- Chiều rộng tối thiểu 320px; form chuẩn và `std-pair` tự về một cột dưới 768px; bảng cuộn ngang thay vì ép cột.
- Giảm chuyển động: hiệu ứng viền xoay/thở của Trợ lý tắt khi `prefers-reduced-motion: reduce`.

## 16. Checklist khi thêm màn hoặc component mới

1. Màu chỉ dùng token (`--primary`, `--ink`, `--muted`, `--line`, `--surface`…), kiểm tra sáng và tối.
2. Form dùng `STD_FORM_PROPS`; popup `centered`, đóng được khi bấm ra ngoài, tiêu đề `ModalTitle`.
3. Bảng dùng `ClinicTable`; có icon + tooltip + `aria-label` cho thao tác; cân nhắc sắp xếp, resize, ẩn/hiện cột và phân trang.
4. Ghi chú dùng `Note`, không `Alert` tô màu; nút chính đặt góc phải tiêu đề khối.
5. Ngày giờ dùng helper `src/shared/clinic-date.ts`; không tự dựng `new Date(y, m, d)`.
6. Ô nhập trong bảng/form dùng `variant="underlined"` để khớp style chung.
