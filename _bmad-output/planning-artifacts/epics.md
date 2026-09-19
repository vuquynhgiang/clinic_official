---
stepsCompleted: [1, 2, 3, 4]
inputDocuments:
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/prd.md
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/addendum.md
  - _bmad-output/planning-artifacts/prds/prd-THClinic-2026-09-19/appsheet-parity-matrix.md
  - _bmad-output/planning-artifacts/architecture/architecture-THClinic-2026-09-19/ARCHITECTURE-SPINE.md
  - _bmad-output/planning-artifacts/architecture/architecture-inv-001-inventory-ledger/ARCHITECTURE-SPINE.md
  - _bmad-output/planning-artifacts/ux-designs/ux-THClinic-2026-09-19/DESIGN.md
  - _bmad-output/planning-artifacts/ux-designs/ux-THClinic-2026-09-19/EXPERIENCE.md
  - design-system/th-clinic/MASTER.md
  - design-system/th-clinic/pages/dashboard.md
---

# TH Clinic - Product Epics and Stories

## Overview

Tài liệu này phân rã toàn bộ yêu cầu đã thống nhất thành Epic/Story có Acceptance Criteria để đưa vào sprint planning.

## Requirements Inventory

### Functional Requirements

- FR-1: Đăng nhập an toàn.
- FR-2: Nhật ký thao tác quan trọng.
- FR-3: Tìm và quản lý Bệnh nhân.
- FR-4: Xem lịch sử Bệnh nhân.
- FR-5: Quản lý tệp và ảnh y khoa.
- FR-6: Tạo và lưu nháp Lượt khám.
- FR-7: Ghi nội dung khám và siêu âm.
- FR-8: Chốt Lượt khám.
- FR-9: Điều chỉnh hoặc hủy Lượt khám đã chốt.
- FR-10: Tạo phiếu in/in/tải tài liệu; fill template theo yêu cầu, không dùng Bot.
- FR-11–FR-15: Danh mục thuốc, quy cách, barcode, vị trí, lô và hạn dùng.
- FR-16–FR-21: Nhập kho, ledger, tồn, kiểm kê, điều chỉnh, chuyển/hỏng/hết hạn/trả và bảo vệ bất biến.
- FR-22–FR-29: Toa thuốc, xác nhận, FEFO, phát thủ công, ngoại lệ, điều chỉnh và hoàn thuốc.
- FR-30–FR-31: Snapshot giá trị và sổ doanh thu.
- FR-32: Dashboard vận hành gồm lịch tái khám cần nhắc.
- FR-33: Cảnh báo hạn dùng theo chênh lệch ngày và các mức 90/60/30 ngày; tồn thấp.
- FR-34–FR-35: Báo cáo doanh thu và tồn kho.
- FR-36–FR-40: Migration, đối soát, Cutover, lưu trữ AppSheet và baseline parity.

### NonFunctional Requirements

- NFR-1: Hiệu năng với 10.000 lượt khám, 100 thuốc, 100.000 ledger; p95 tải trang ≤2 giây, ghi ≤3 giây.
- NFR-2: Responsive 360px đến desktop; hỗ trợ barcode keyboard flow.
- NFR-3: Keyboard, label rõ, lỗi nêu cách sửa.
- NFR-4: Mutation doanh thu/tồn nguyên tử và idempotent.
- NFR-5: Không tồn âm; ledger/tài chính append-only hoặc versioned.
- NFR-6: Timezone `Asia/Ho_Chi_Minh`, tiền VND, rounding thống nhất.
- NFR-7: Không lưu dữ liệu suy ra làm source-of-truth; lịch sử dùng version/snapshot.
- NFR-8–NFR-11: Mã hóa, secret hygiene, private health data, log tối thiểu và session timeout/audit.
- NFR-12–NFR-14: Backup/restore, RPO/RTO và phát hiện lỗi vận hành.
- NFR-15–NFR-17: Test production-like, test database isolation, release migration checklist/rollback.

### Additional Requirements

- Ports-and-adapters modular monolith; route mỏng, application service điều phối, domain giữ invariant, Prisma chỉ ở adapter.
- Module ownership: `clinical`, `prescription`, `revenue`, `documents`, `reminders`, `inventory`, `migration`, `auth`.
- `INV-001 AD-1` đến `AD-7` là invariant kế thừa; mọi tồn kho đi qua ledger mutation path hiện có.
- Phiếu khám/toa đã chốt là version bất biến; chỉnh sửa tạo version mới và không ghi đè artifact đã sẵn sàng.
- Print là user-initiated command; template renderer là port, artifact có version và idempotency nếu lưu PDF.
- Reminder dùng clinic clock: `days_until_expiry = expiry_date - current_date`; `reminder_date = revisit_date - 2 days`.
- Không sửa cấu trúc production AppSheet/Google Sheets trước giai đoạn migration được duyệt; AppSheet là source-of-truth đến Cutover.

### UX Design Requirements

- UX-DR1: Implement design tokens từ `design-system/th-clinic/MASTER.md`; dashboard dùng override riêng.
- UX-DR2: Dùng shadcn/ui + Tailwind; icon SVG có accessible label, không dùng emoji làm icon.
- UX-DR3: Clinical form có label thật, inline validation, giữ dữ liệu khi lỗi và focus field lỗi đầu tiên.
- UX-DR4: App shell responsive: sidebar ở `lg`, icon rail/sheet ở tablet, sheet + sticky primary action trên mobile.
- UX-DR5: Dashboard cards liên kết tới danh sách chi tiết; số liệu có mốc cập nhật.
- UX-DR6: Print preview fill các placeholder `Revisit`, `Name`, `Gender`, `Address`, `DayofBirth`, `Diagnosis`, `Phone`, `Description`, `Picture`, `Conclusion`, `Date`, `Signature`.
- UX-DR7: Expiry/reminder list hiển thị text chênh lệch (`Còn N ngày`, `Hết hạn hôm nay`) và không chỉ dùng màu.
- UX-DR8: States loading/empty/error/success/print-failed/confirmed-edit có feedback rõ, retry và không mất dữ liệu.
- UX-DR9: WCAG 2.2 AA, keyboard/focus, aria-live cho toast quan trọng, target tối thiểu 44×44px, reduced motion.

### Cross-cutting Definition of Done

- Mỗi story tạo thao tác chốt, phát thuốc, điều chỉnh, hủy, nhập kho, kiểm kê, sửa hồ sơ, xem/tải tài liệu hoặc Cutover phải gọi audit port của Story 1.3 và có test xác nhận actor, thời điểm, action, object ID; không log credential hoặc nội dung y tế nhạy cảm.
- Mỗi mutation ảnh hưởng tồn kho hoặc doanh thu phải có transaction boundary, idempotency behavior và test retry; mutation tồn kho phải đi qua `INVENTORY_LEDGER` và chứng minh không tạo tồn âm.
- Mỗi story có UI phải đáp ứng loading/empty/error/success tương ứng, keyboard/focus và responsive theo UX-DR1–UX-DR9.
- Schema/migration chỉ được thêm cùng story đầu tiên cần entity đó; không tạo trước toàn bộ data model cho Epic tương lai.

### FR Coverage Map

FR-1: Epic 1 - Đăng nhập và phiên làm việc an toàn.
FR-2: Epic 1 - Audit thao tác quan trọng.
FR-3: Epic 3 - Quản lý bệnh nhân.
FR-4: Epic 3 - Lịch sử bệnh nhân.
FR-5: Epic 3 - Ảnh/tệp y khoa.
FR-6: Epic 3 - Lượt khám nháp.
FR-7: Epic 3 - Nội dung khám và siêu âm.
FR-8: Epic 3 - Chốt lượt khám.
FR-9: Epic 4 - Điều chỉnh/hủy lượt khám.
FR-10: Epic 3 - Phiếu in và tài liệu.
FR-11: Epic 2 - Danh mục thuốc.
FR-12: Epic 2 - Quy cách và quy đổi.
FR-13: Epic 2 - Barcode.
FR-14: Epic 2 - Kho/kệ/tầng.
FR-15: Epic 2 - Lô và hạn dùng.
FR-16: Epic 2 - Phiên nhập kho.
FR-17: Epic 2 - Đóng nhập kho idempotent.
FR-18: Epic 2 - Tồn và thẻ kho.
FR-19: Epic 2 - Kiểm kê.
FR-20: Epic 2 - Chuyển/hỏng/hết hạn/trả.
FR-21: Epic 2 - Bảo vệ bất biến tồn kho.
FR-22: Epic 3 - Toa thuốc nháp trong lượt khám.
FR-23: Epic 3 - Xác nhận toa.
FR-24: Epic 3 - Đề xuất FEFO trong luồng lượt khám.
FR-25: Epic 3 - Xác nhận phát thuốc thủ công.
FR-26: Epic 3 - Ngoại lệ FEFO.
FR-27: Epic 4 - Điều chỉnh toa chưa phát.
FR-28: Epic 4 - Điều chỉnh toa đã phát.
FR-29: Epic 4 - Hoàn thuốc.
FR-30: Epic 4 - Snapshot giá trị điều chỉnh.
FR-31: Epic 5 - Sổ doanh thu.
FR-32: Epic 5 - Dashboard và nhắc hẹn.
FR-33: Epic 2 - Cảnh báo hạn dùng và tồn thấp.
FR-34: Epic 5 - Báo cáo doanh thu.
FR-35: Epic 2 - Báo cáo tồn kho.
FR-36: Epic 6 - Nhập dữ liệu.
FR-37: Epic 6 - Đối soát.
FR-38: Epic 6 - Cutover.
FR-39: Epic 6 - Lưu trữ AppSheet.
FR-40: Epic 6 - Baseline parity.

## Summary

### Epic 1: Truy cập và vận hành phòng khám an toàn

Bác sĩ đăng nhập, sử dụng app shell và truy vết các hành động quan trọng.
**FRs covered:** FR-1, FR-2

### Epic 2: Quản lý thuốc và tồn kho

Bác sĩ quản lý thuốc, lô, vị trí, nhập/xuất/kiểm kê và cảnh báo tồn/hạn.
**FRs covered:** FR-11–FR-21, FR-33, FR-35

### Epic 3: Hồ sơ bệnh nhân, khám/siêu âm, toa thuốc và phiếu in

Bác sĩ hoàn tất một lượt khám gồm nội dung lâm sàng, toa thuốc, kiểm tra tồn, phân bổ FEFO, xác nhận phát thuốc và phiếu in.
**FRs covered:** FR-3–FR-8, FR-10, FR-22–FR-26, FR-30

### Epic 4: Điều chỉnh toa và hoàn thuốc sau phát

Bác sĩ điều chỉnh toa trước/sau phát, hoàn thuốc và cập nhật phần chênh lệch mà không mất lịch sử.
**FRs covered:** FR-9, FR-27–FR-30

### Epic 5: Doanh thu, dashboard và nhắc hẹn

Bác sĩ xem doanh thu, dashboard vận hành, lịch tái khám và xuất báo cáo.
**FRs covered:** FR-31, FR-32, FR-34

### Epic 6: Migration và Cutover khỏi AppSheet

Owner di chuyển dữ liệu, đối soát, diễn tập và chuyển Web thành nguồn dữ liệu chính thức.
**FRs covered:** FR-36–FR-40

**Thứ tự triển khai:** Epic 1 → Epic 2 → Epic 3 → Epic 4 → Epic 5 → Epic 6.

## Epic 1: Truy cập và vận hành phòng khám an toàn

Bác sĩ đăng nhập, sử dụng app shell và truy vết các hành động quan trọng.

### Story 1.1: Đăng nhập và quản lý phiên làm việc

**Requirements:** FR-1; NFR-8–NFR-11

As a bác sĩ,
I want đăng nhập và đăng xuất khỏi hệ thống,
So that chỉ người được phép mới truy cập dữ liệu phòng khám.

**Acceptance Criteria:**

**Given** tài khoản hợp lệ
**When** bác sĩ đăng nhập
**Then** hệ thống tạo session và chuyển tới Dashboard.

**Given** thông tin đăng nhập sai
**When** bác sĩ submit form
**Then** hệ thống hiển thị lỗi rõ ràng nhưng không tiết lộ tài khoản nào tồn tại.

**Given** session hết hạn hoặc không hoạt động quá thời gian cho phép
**When** bác sĩ truy cập trang nghiệp vụ
**Then** hệ thống yêu cầu đăng nhập lại.

**Given** bác sĩ bấm đăng xuất
**When** session được kết thúc
**Then** các trang nghiệp vụ và tài liệu riêng tư không còn truy cập được.

**Given** bác sĩ đã đăng nhập và nhập đúng mật khẩu hiện tại
**When** bác sĩ đổi sang mật khẩu mới hợp lệ
**Then** hệ thống cập nhật mật khẩu, vô hiệu hóa các session cũ khác và ghi audit mà không lưu mật khẩu hoặc secret.

### Story 1.2: App shell và điều hướng responsive

**Requirements:** FR-1; NFR-2–NFR-3

As a bác sĩ,
I want một app shell nhất quán,
So that tôi chuyển nhanh giữa bệnh nhân, phiếu khám, thuốc, nhắc hẹn và báo cáo.

**Acceptance Criteria:**

**Given** bác sĩ đã đăng nhập
**When** mở ứng dụng
**Then** thấy sidebar trên desktop với các mục Dashboard, Bệnh nhân, Phiếu khám, Thuốc & kho, Nhắc hẹn và Báo cáo.

**Given** viewport tablet hoặc mobile
**When** mở menu
**Then** navigation chuyển thành icon rail hoặc Sheet phù hợp kích thước màn hình.

**Given** bác sĩ đang ở một route nghiệp vụ
**When** điều hướng sang route khác
**Then** mục đang chọn có trạng thái active và URL có thể mở trực tiếp.

**Given** người dùng thao tác bằng keyboard
**When** di chuyển qua navigation
**Then** thứ tự focus hợp lý, focus ring nhìn thấy và không có control icon-only thiếu accessible label.

### Story 1.3: Audit thao tác quan trọng

**Requirements:** FR-2; NFR-11

As a chủ phòng khám,
I want hệ thống ghi lại các thao tác quan trọng,
So that tôi truy được ai đã thay đổi dữ liệu và thay đổi lúc nào.

**Acceptance Criteria:**

**Given** application service hoàn tất một thao tác cần kiểm toán
**When** service gửi audit event qua audit port
**Then** hệ thống ghi actor, thời điểm, action, object type/ID và correlation metadata theo cùng một contract.

**Given** có đăng nhập thất bại, đổi mật khẩu hoặc xem/tải tài liệu riêng tư
**When** sự kiện xảy ra
**Then** hệ thống ghi audit tối thiểu theo chính sách, không ghi credential hoặc nội dung hồ sơ nhạy cảm.

**Given** một story nghiệp vụ sau này thuộc danh sách bắt buộc audit
**When** story đó được nghiệm thu
**Then** Definition of Done yêu cầu story tích hợp audit port và có test; Story 1.3 không phụ thuộc việc nghiệp vụ tương lai đã tồn tại.

**Given** người dùng mở audit log
**When** xem một entry
**Then** thấy thông tin đủ để truy ngược về bệnh nhân, lượt khám, toa hoặc bút toán kho mà không lộ toàn bộ dữ liệu nhạy cảm không cần thiết.

**Given** audit entry đã được ghi
**When** người dùng vận hành thông thường
**Then** không thể sửa hoặc xóa entry đó.

**Given** có lỗi ghi audit
**When** thao tác nhạy cảm được thực hiện
**Then** hệ thống không âm thầm báo thành công nếu audit bắt buộc chưa hoàn tất.

## Epic 2: Quản lý thuốc và tồn kho

Bác sĩ quản lý thuốc, lô, vị trí, nhập/xuất/kiểm kê và cảnh báo tồn/hạn để cung cấp dữ liệu tin cậy cho toa thuốc và FEFO.

### Story 2.1: Quản lý danh mục thuốc

**Requirements:** FR-11

As a bác sĩ,
I want tạo, sửa và ngừng sử dụng thuốc,
So that danh mục thuốc luôn chính xác cho kê toa và tồn kho.

**Acceptance Criteria:**

**Given** bác sĩ có quyền quản lý thuốc
**When** tạo thuốc mới
**Then** hệ thống yêu cầu tên thuốc, đơn vị cơ sở, giá và trạng thái.

**Given** thuốc đã có lịch sử
**When** bác sĩ muốn xóa
**Then** hệ thống không cho xóa cứng, chỉ cho ngừng sử dụng.

**Given** thuốc đã ngừng sử dụng
**When** lập giao dịch mới
**Then** thuốc không xuất hiện trong lựa chọn mới nhưng vẫn xem được lịch sử.

### Story 2.2: Quy cách, đơn vị và barcode

**Requirements:** FR-12–FR-13

As a bác sĩ,
I want cấu hình quy cách và barcode,
So that nhập thuốc và kê toa nhanh, đúng đơn vị.

**Acceptance Criteria:**

**Given** một thuốc có đơn vị cơ sở
**When** bác sĩ thêm quy cách
**Then** hệ số quy đổi phải lớn hơn 0 và được lưu theo thời gian hiệu lực.

**Given** barcode đang thuộc một thuốc
**When** gán lại cho thuốc khác
**Then** hệ thống từ chối nếu barcode còn hiệu lực.

**Given** bác sĩ quét barcode hợp lệ
**When** hệ thống nhận dữ liệu
**Then** chọn đúng thuốc/quy cách tương ứng.

### Story 2.3: Quản lý kho, kệ, tầng và lô thuốc

**Requirements:** FR-14–FR-15

As a bác sĩ,
I want quản lý vị trí và lô thuốc,
So that biết chính xác thuốc đang ở đâu và hạn đến khi nào.

**Acceptance Criteria:**

**Given** phòng khám có một kho, một kệ và bốn tầng
**When** khởi tạo vị trí
**Then** hệ thống tạo cấu trúc vị trí hợp lệ và có mã nhận diện.

**Given** vị trí còn tồn
**When** bác sĩ muốn ngừng sử dụng vị trí
**Then** hệ thống từ chối thao tác.

**Given** thuốc có số lô và hạn dùng
**When** tạo lô
**Then** hệ thống kiểm tra hạn hợp lệ và chặn xung đột số lô không nhất quán.

### Story 2.4: Tạo và đóng phiên nhập kho

**Requirements:** FR-16–FR-17, FR-21

As a bác sĩ,
I want nhập nhiều thuốc/lô/vị trí trong một phiên,
So that tồn kho được cập nhật đúng một lần khi tôi xác nhận.

**Acceptance Criteria:**

**Given** phiên nhập kho đang `DRAFT`
**When** thêm dòng thuốc
**Then** hệ thống lưu thuốc, lô, hạn, vị trí, quy cách và số lượng.

**Given** phiên có dòng không hợp lệ
**When** bác sĩ đóng phiên
**Then** toàn bộ thao tác thất bại và tồn kho không thay đổi một phần.

**Given** phiên đã đóng
**When** retry lệnh đóng
**Then** hệ thống trả kết quả cũ và không tạo ledger trùng.

### Story 2.5: Xem tồn và thẻ kho

**Requirements:** FR-18, FR-21

As a bác sĩ,
I want xem tồn theo thuốc, lô và vị trí,
So that kiểm tra được số lượng thực tế và nguồn gốc biến động.

**Acceptance Criteria:**

**Given** có các bút toán kho hợp lệ
**When** mở màn hình tồn
**Then** hệ thống hiển thị số dư theo thuốc/lô/vị trí.

**Given** bác sĩ mở một số dư
**When** chọn xem thẻ kho
**Then** thấy các bút toán tạo ra số dư đó.

**Given** người dùng thao tác từ UI hoặc API nghiệp vụ
**When** cố sửa số dư trực tiếp
**Then** hệ thống từ chối.

### Story 2.6: Kiểm kê và điều chỉnh tồn

**Requirements:** FR-19, FR-21

As a bác sĩ,
I want kiểm kê và ghi nhận chênh lệch,
So that tồn hệ thống khớp tồn thực tế mà vẫn giữ audit trail.

**Acceptance Criteria:**

**Given** bác sĩ bắt đầu một đợt kiểm kê
**When** nhập số lượng thực tế và lý do
**Then** hệ thống hiển thị chênh lệch trước khi xác nhận.

**Given** bác sĩ xác nhận chênh lệch
**When** mutation hoàn tất
**Then** hệ thống tạo bút toán điều chỉnh append-only.

**Given** retry cùng lệnh điều chỉnh
**When** server nhận request trùng
**Then** không tạo điều chỉnh thứ hai.

### Story 2.7: Chuyển vị trí, hủy thuốc và trả nhà cung cấp

**Requirements:** FR-20–FR-21

As a bác sĩ,
I want ghi nhận chuyển vị trí, thuốc hỏng/hết hạn và trả nhà cung cấp,
So that tồn thực tế được phản ánh đúng mà vẫn truy vết đầy đủ.

**Acceptance Criteria:**

**Given** lô nguồn có đủ tồn hợp lệ
**When** bác sĩ xác nhận chuyển vị trí
**Then** hệ thống ghi vế giảm và tăng có cùng tham chiếu trong một transaction, và tổng tồn toàn kho không đổi.

**Given** thuốc hỏng, hết hạn hoặc cần trả nhà cung cấp
**When** bác sĩ xác nhận số lượng và lý do
**Then** hệ thống kiểm tra đủ tồn nguồn và tạo bút toán giảm append-only đúng loại nghiệp vụ.

**Given** lệnh đã post cần sửa sai
**When** bác sĩ xác nhận sửa
**Then** hệ thống reverse đầy đủ các vế của lệnh gốc rồi post lệnh đúng, không sửa hoặc xóa ledger cũ.

**Given** request bị retry hoặc hai thao tác đồng thời dùng cùng tồn nguồn
**When** server xử lý mutation
**Then** mỗi lệnh chỉ có hiệu lực đúng một lần, không để lại bút toán đơn lẻ và không tạo tồn âm.

### Story 2.8: Cảnh báo hạn dùng, tồn thấp và báo cáo tồn

**Requirements:** FR-33, FR-35

As a bác sĩ,
I want xem cảnh báo hạn thuốc, tồn thấp và báo cáo tồn kho,
So that xử lý thuốc kịp thời.

**Acceptance Criteria:**

**Given** hệ thống có ngày hiện tại theo timezone phòng khám
**When** tính hạn thuốc
**Then** hiển thị `days_until_expiry = expiry_date - current_date`.

**Given** thuốc còn 90, 60 hoặc 30 ngày đến hạn
**When** mở danh sách cảnh báo tồn kho
**Then** thuốc xuất hiện ở mức cảnh báo phù hợp; Dashboard sẽ tổng hợp lại dữ liệu này ở Epic 5.

**Given** thuốc hết hạn hoặc dưới ngưỡng tồn
**When** xem danh sách cảnh báo
**Then** hiển thị text rõ ràng như `Đã hết hạn`, `Còn 12 ngày` hoặc `Tồn thấp`.

**Given** bác sĩ lọc báo cáo tồn
**When** xuất báo cáo
**Then** file ghi điều kiện lọc, thời điểm tạo và khớp số liệu trên màn hình.

## Epic 3: Hồ sơ bệnh nhân, khám/siêu âm, toa thuốc và phiếu in

Bác sĩ tạo bệnh nhân, ghi lượt khám/siêu âm, lập toa thuốc thuộc đúng lượt khám, chốt hồ sơ và tạo phiếu in.

### Story 3.1: Tìm và tạo hồ sơ bệnh nhân

**Requirements:** FR-3

As a bác sĩ,
I want tìm hoặc tạo hồ sơ bệnh nhân,
So that tôi không tạo trùng và luôn mở đúng lịch sử bệnh.

**Acceptance Criteria:**

**Given** bác sĩ nhập tên, số điện thoại hoặc mã hồ sơ
**When** thực hiện tìm kiếm
**Then** hệ thống trả về danh sách có đủ thông tin nhận diện.

**Given** không tìm thấy bệnh nhân
**When** bác sĩ chọn tạo mới
**Then** hệ thống hiển thị form gồm họ tên, giới tính, ngày/năm sinh, điện thoại, địa chỉ và ghi chú.

**Given** dữ liệu có dấu hiệu trùng
**When** bác sĩ submit form
**Then** hệ thống cảnh báo trước khi cho lưu.

### Story 3.2: Tạo workspace lượt khám và toa thuốc thuộc lượt khám

**Requirements:** FR-4, FR-6, FR-22

As a bác sĩ,
I want tạo một lượt khám có khu vực toa thuốc gắn trực tiếp với lượt đó,
So that nội dung khám, toa, doanh thu và phiếu in không bị trộn giữa các lần khám.

**Acceptance Criteria:**

**Given** một bệnh nhân đã tồn tại
**When** bác sĩ chọn `Lượt khám mới`
**Then** hệ thống tạo lượt khám trạng thái `DRAFT` và hiển thị các section Khám/siêu âm, Toa thuốc, Tổng tiền và Phiếu in.

**Given** lượt khám đang nháp
**When** bác sĩ mở section Toa thuốc
**Then** toa thuốc được liên kết với `visit_id`/phiên bản lượt khám hiện tại, không chỉ liên kết với bệnh nhân.

**Given** bệnh nhân có nhiều lần khám
**When** bác sĩ mở lịch sử
**Then** mỗi lần khám hiển thị đúng toa thuốc và tổng tiền của lần đó.

### Story 3.3: Ghi nội dung khám và toa thuốc nháp

**Requirements:** FR-7, FR-22

As a bác sĩ,
I want nhập nội dung khám/siêu âm và các dòng toa trong cùng lượt khám,
So that tôi hoàn tất hồ sơ mà không nhập lại dữ liệu ở màn hình khác.

**Acceptance Criteria:**

**Given** lượt khám ở trạng thái `DRAFT`
**When** bác sĩ nhập nội dung khám/siêu âm
**Then** form có label rõ, inline validation và giữ dữ liệu khi lỗi.

**Given** bác sĩ thêm thuốc vào section Toa thuốc
**When** chọn thuốc và nhập số lượng
**Then** dòng thuốc được lưu vào toa nháp của đúng lượt khám và hiển thị đơn giá/tạm tính.

**Given** bác sĩ đổi sang lượt khám khác
**When** xem section Toa thuốc
**Then** chỉ thấy các dòng thuốc thuộc lượt khám đang mở.

**Given** dữ liệu chưa đủ để chốt
**When** bác sĩ lưu nháp
**Then** hệ thống giữ toa ở trạng thái nháp và chưa tạo biến động tồn kho hoặc doanh thu.

### Story 3.4: Kiểm tra tồn và đề xuất FEFO trong toa thuốc

**Requirements:** FR-24, FR-26

As a bác sĩ,
I want thấy tồn khả dụng và phân bổ FEFO ngay trong lượt khám,
So that tôi biết toa có thể phát đủ thuốc nào trước khi xác nhận.

**Acceptance Criteria:**

**Given** toa nháp có một hoặc nhiều dòng thuốc
**When** bác sĩ yêu cầu kiểm tra khả dụng
**Then** hệ thống đọc tồn theo thuốc/lô/vị trí và đề xuất lô còn hạn theo thứ tự hạn dùng gần nhất.

**Given** một lô không đủ số lượng
**When** hệ thống tạo phân bổ
**Then** có thể chia qua nhiều lô/vị trí và hiển thị rõ số lượng từng phần.

**Given** lô hết hạn, không hợp lệ hoặc không đủ tồn
**When** hệ thống tính FEFO
**Then** lô đó không được đưa vào phân bổ và lý do được hiển thị.

**Given** bác sĩ chỉ đang xem preview FEFO
**When** chưa bấm `Xác nhận phát thuốc`
**Then** hệ thống không ghi ledger và không trừ tồn.

### Story 3.5: Gắn ảnh và chốt phiên bản lượt khám

**Requirements:** FR-5, FR-8, FR-23, FR-30

As a bác sĩ,
I want đính kèm ảnh và chốt lượt khám thành một phiên bản,
So that nội dung khám và toa thuốc được lưu thành lịch sử bất biến.

**Acceptance Criteria:**

**Given** bác sĩ đính kèm ảnh hợp lệ
**When** file được tải lên
**Then** ảnh hiển thị trong lượt khám và có quyền truy cập riêng tư.

**Given** lượt khám và toa có đủ trường bắt buộc
**When** bác sĩ bấm `Chốt lượt khám`
**Then** hệ thống tạo version `CONFIRMED`, snapshot nội dung, toa và giá trị tại thời điểm chốt.

**Given** lượt khám thiếu trường bắt buộc
**When** bác sĩ chốt
**Then** hệ thống focus lỗi đầu tiên, không chốt và không ghi một phần dữ liệu.

**Given** lượt khám đã `CONFIRMED`
**When** bác sĩ muốn sửa
**Then** hệ thống không cho sửa trực tiếp mà yêu cầu tạo version mới; version cũ và toa cũ vẫn xem được.

### Story 3.6: Xác nhận phát thuốc thủ công từ toa đã chốt

**Requirements:** FR-25–FR-26

As a bác sĩ,
I want xác nhận phân bổ FEFO và phát thuốc thủ công từ toa đã chốt,
So that tồn kho chỉ thay đổi sau khi tôi thực sự giao thuốc.

**Acceptance Criteria:**

**Given** toa thuộc phiên bản lượt khám `CONFIRMED` và có phân bổ FEFO hợp lệ
**When** bác sĩ bấm `Xác nhận phát thuốc`
**Then** hệ thống đọc lại tồn, xác nhận đủ số lượng và ghi bút toán xuất cùng cập nhật số dư trong một transaction.

**Given** lượt khám hoặc toa còn ở trạng thái nháp
**When** bác sĩ yêu cầu phát thuốc
**Then** hệ thống từ chối và không tạo bút toán kho.

**Given** tồn đã thay đổi sau khi preview
**When** bác sĩ xác nhận phát
**Then** backend tính lại FEFO; nếu phân bổ thay đổi, bác sĩ phải xem và xác nhận lại.

**Given** request phát thuốc được retry
**When** server nhận cùng idempotency key/payload
**Then** trả kết quả phát ban đầu và không tạo ledger trùng.

**Given** không đủ tồn hợp lệ hoặc có thao tác đồng thời tiêu thụ cùng số dư
**When** bác sĩ xác nhận phát
**Then** toàn bộ thao tác thất bại, không trừ một phần, không tạo tồn âm và hiển thị ngoại lệ FEFO.

### Story 3.7: Tạo preview và in phiếu khám/toa thuốc

**Requirements:** FR-10

As a bác sĩ,
I want tạo preview phiếu khám hoặc toa thuốc từ phiên bản đã chốt,
So that tôi kiểm tra đúng tài liệu trước khi in.

**Acceptance Criteria:**

**Given** lượt khám có version hợp lệ
**When** bác sĩ bấm `Tạo phiếu khám`
**Then** Web fill Google Docs template đã duyệt bằng các trường `Revisit`, `Name`, `Gender`, `Address`, `DayofBirth`, `Diagnosis`, `Phone`, `Description`, `Picture`, `Conclusion`, `Date`, `Signature` của đúng phiên bản lượt khám.

**Given** toa thuốc thuộc phiên bản lượt khám đã chốt
**When** bác sĩ bấm `Tạo toa thuốc`
**Then** Web render mẫu toa riêng gồm thông tin bệnh nhân, ngày khám và các dòng thuốc, số lượng, đơn vị, liều dùng, hướng dẫn từ đúng phiên bản toa.

**Given** preview được tạo
**When** bác sĩ xem preview
**Then** bố cục phiếu khám hoặc toa thuốc không lấy dữ liệu từ lượt khám khác và hiển thị rõ loại tài liệu đang xem.

**Given** bác sĩ bấm `In`
**When** trình duyệt mở print flow
**Then** phiếu được in mà không cần AppSheet Bot.

**Given** preview/PDF lỗi
**When** hệ thống không render được
**Then** hiển thị lỗi, giữ nguyên lượt khám và cho phép retry.

## Epic 4: Điều chỉnh toa và hoàn thuốc sau phát

Bác sĩ điều chỉnh toa trước/sau phát, hoàn thuốc và cập nhật phần chênh lệch mà không mất lịch sử.

### Story 4.1: Điều chỉnh hoặc hủy lượt khám đã chốt

**Requirements:** FR-9, FR-30

As a bác sĩ,
I want điều chỉnh hoặc hủy một lượt khám đã chốt có lý do,
So that sửa được sai sót mà không làm mất lịch sử lâm sàng và tài chính.

**Acceptance Criteria:**

**Given** lượt khám đã `CONFIRMED`
**When** bác sĩ chọn điều chỉnh và nhập lý do
**Then** hệ thống tạo bản nháp kế nhiệm từ version hiện tại, giữ nguyên version cũ và không ghi đè artifact cũ.

**Given** bản điều chỉnh không thay đổi toa đã phát và có dữ liệu hợp lệ
**When** bác sĩ xác nhận version mới
**Then** hệ thống snapshot version mới và ghi delta doanh thu idempotent thay vì sửa posting cũ.

**Given** lượt khám đã có thuốc được phát
**When** bác sĩ cố thay đổi số lượng hoặc giá thuốc trong luồng điều chỉnh lượt khám
**Then** hệ thống từ chối thay đổi trực tiếp, giữ nguyên dữ liệu và hướng dẫn dùng luồng `Điều chỉnh toa đã phát`.

**Given** bác sĩ hủy lượt khám đã chốt và cung cấp lý do
**When** lượt khám chưa có nghĩa vụ thuốc chưa giải quyết
**Then** hệ thống tạo trạng thái/version hủy và posting đảo phù hợp; không xóa cứng lượt khám, toa, tài liệu hoặc lịch sử audit.

**Given** lệnh điều chỉnh hoặc hủy được retry
**When** server nhận cùng idempotency key/payload
**Then** trả kết quả cũ và không tạo version hoặc posting trùng.

### Story 4.2: Điều chỉnh toa đã chốt nhưng chưa phát

**Requirements:** FR-27, FR-30

As a bác sĩ,
I want sửa toa đã chốt nhưng chưa phát,
So that tôi sửa sai trước khi thuốc thực sự rời kho.

**Acceptance Criteria:**

**Given** toa đã chốt nhưng chưa phát
**When** bác sĩ chọn `Điều chỉnh toa` và nhập lý do
**Then** hệ thống tạo phiên bản toa mới và giữ nguyên phiên bản cũ.

**Given** chưa có thuốc nào được phát
**When** phiên bản mới được xác nhận
**Then** không tạo hoàn thuốc hoặc bút toán kho bù trừ.

**Given** toa đã bắt đầu phát
**When** bác sĩ cố dùng luồng điều chỉnh trước phát
**Then** hệ thống từ chối và chuyển sang luồng điều chỉnh sau phát.

### Story 4.3: Tạo hồ sơ điều chỉnh toa đã phát

**Requirements:** FR-28, FR-30

As a bác sĩ,
I want xem chênh lệch giữa toa cũ và toa mới,
So that biết cần phát thêm hay nhận hoàn bao nhiêu thuốc.

**Acceptance Criteria:**

**Given** toa đã `DISPENSED`
**When** bác sĩ tạo phiên bản điều chỉnh
**Then** hệ thống hiển thị chênh lệch theo từng thuốc, số lượng và tiền.

**Given** chênh lệch tăng
**When** hồ sơ điều chỉnh được xác nhận
**Then** hệ thống tạo nghĩa vụ `ADDITIONAL_DISPENSE`.

**Given** chênh lệch giảm
**When** hồ sơ điều chỉnh được xác nhận
**Then** hệ thống tạo nghĩa vụ `RETURN`.

**Given** toa đang có hồ sơ điều chỉnh mở
**When** bác sĩ tạo hồ sơ mới
**Then** hệ thống từ chối cho tới khi hồ sơ hiện tại hoàn tất hoặc bị hủy có lý do.

### Story 4.4: Phát thêm thuốc theo hồ sơ điều chỉnh

**Requirements:** FR-28, FR-30

As a bác sĩ,
I want phát thêm thuốc cho phần toa tăng,
So that tồn kho và doanh thu chỉ thay đổi theo số thực tế đã giao.

**Acceptance Criteria:**

**Given** nghĩa vụ `ADDITIONAL_DISPENSE` còn số lượng chờ
**When** bác sĩ yêu cầu phát thêm
**Then** hệ thống tạo lại preview FEFO từ tồn hiện tại.

**Given** bác sĩ xác nhận phát một phần
**When** transaction thành công
**Then** ledger giảm theo số thực phát và hồ sơ chuyển `PARTIALLY_COMPLETED`.

**Given** phát đủ phần còn lại
**When** transaction thành công
**Then** nghĩa vụ hoàn tất và doanh thu tăng đúng phần đã phát.

**Given** request được retry
**When** dùng cùng idempotency key
**Then** không tạo lần phát hoặc doanh thu trùng.

### Story 4.5: Nhận hoàn thuốc sau phát

**Requirements:** FR-29–FR-30

As a bác sĩ,
I want ghi nhận thuốc bệnh nhân thực tế trả lại,
So that hoàn tiền và tồn kho phản ánh đúng tình trạng thuốc.

**Acceptance Criteria:**

**Given** nghĩa vụ `RETURN` còn số lượng chờ
**When** bác sĩ nhập số lượng nhận lại
**Then** số lượng không được vượt quá phần còn phải hoàn.

**Given** thuốc đủ điều kiện bán lại
**When** bác sĩ xác nhận nhận hoàn
**Then** hệ thống tạo ledger tăng vào tồn khả dụng và giảm doanh thu tương ứng.

**Given** thuốc không đủ điều kiện bán lại
**When** bác sĩ xác nhận nhận hoàn
**Then** thuốc đi vào tồn không khả dụng/hủy và không quay vào tồn bán được.

**Given** bệnh nhân chưa trả thuốc
**When** chỉ sửa toa trên hệ thống
**Then** hệ thống không tự động tăng tồn hoặc giảm doanh thu.

### Story 4.6: Theo dõi và hoàn tất hồ sơ điều chỉnh

**Requirements:** FR-28–FR-30

As a bác sĩ,
I want theo dõi trạng thái phát thêm và nhận hoàn,
So that biết chính xác nghĩa vụ nào còn chưa xử lý.

**Acceptance Criteria:**

**Given** hồ sơ có nghĩa vụ chưa hoàn tất
**When** mở chi tiết
**Then** hiển thị số yêu cầu, đã thực hiện và còn lại cho từng thuốc.

**Given** có ít nhất một phần đã hoàn tất nhưng vẫn còn nghĩa vụ
**When** hệ thống tổng hợp trạng thái
**Then** hồ sơ là `PARTIALLY_COMPLETED`.

**Given** mọi nghĩa vụ đã xử lý hoặc phần còn lại bị hủy có lý do
**When** hệ thống tổng hợp trạng thái
**Then** hồ sơ là `COMPLETED`.

**Given** chỉ thay đổi liều dùng/hướng dẫn và không đổi số lượng hoặc giá
**When** xác nhận phiên bản mới
**Then** không tạo nghĩa vụ kho hoặc delta doanh thu.

## Epic 5: Doanh thu, dashboard và nhắc hẹn

Bác sĩ kiểm soát hoạt động phòng khám theo ngày, xem doanh thu và biết bệnh nhân nào cần được nhắc tái khám.

### Story 5.1: Xem sổ doanh thu

**Requirements:** FR-31

As a chủ phòng khám,
I want xem doanh thu theo ngày và khoảng thời gian,
So that biết doanh thu thực tế đến từ lượt khám hoặc điều chỉnh nào.

**Acceptance Criteria:**

**Given** có lượt khám hoặc điều chỉnh đã ghi nhận
**When** bác sĩ mở sổ doanh thu
**Then** hệ thống hiển thị từng khoản thu/hoàn với ngày ghi nhận, loại khoản và số tiền.

**Given** lượt khám còn nháp hoặc đã hủy
**When** tính doanh thu
**Then** không tính lượt đó như doanh thu dương.

**Given** có điều chỉnh hoặc hoàn tiền
**When** xem sổ
**Then** hiển thị thành dòng riêng và tổng ròng khớp các posting hợp lệ.

**Given** bác sĩ chọn một dòng
**When** mở chi tiết
**Then** truy được về lượt khám, phiên bản toa hoặc hồ sơ điều chỉnh nguồn.

### Story 5.2: Dashboard vận hành hằng ngày

**Requirements:** FR-32

As a bác sĩ,
I want xem các việc và số liệu quan trọng trên một Dashboard,
So that biết ngay việc cần xử lý trong ngày.

**Acceptance Criteria:**

**Given** bác sĩ đăng nhập
**When** mở Dashboard
**Then** thấy số lượt khám, doanh thu ròng, toa chờ phát, phiên nhập nháp, thuốc tồn thấp, thuốc sắp hết hạn và lịch tái khám cần nhắc.

**Given** một card có dữ liệu
**When** bác sĩ chọn card
**Then** hệ thống mở danh sách chi tiết với cùng điều kiện lọc.

**Given** dữ liệu được tổng hợp
**When** hiển thị card
**Then** có mốc cập nhật và không tính giao dịch nháp như đã hoàn tất.

**Given** Dashboard đang tải hoặc lỗi
**When** render giao diện
**Then** hiển thị skeleton/error state ổn định và cho phép retry.

### Story 5.3: Nhắc lịch tái khám trước hai ngày

**Requirements:** FR-32

As a bác sĩ,
I want thấy bệnh nhân cần được nhắc trước ngày tái khám hai ngày,
So that tôi chủ động liên hệ đúng thời điểm.

**Acceptance Criteria:**

**Given** một lượt khám có `revisit_date`
**When** ngày phòng khám bằng `revisit_date - 2 ngày`
**Then** bệnh nhân xuất hiện trong danh sách `Cần nhắc hôm nay`.

**Given** chưa đến ngày nhắc
**When** mở danh sách
**Then** lịch không xuất hiện trong nhóm cần nhắc hôm nay.

**Given** đã quá ngày tái khám
**When** bệnh nhân chưa có lượt khám tiếp theo
**Then** lịch được chuyển sang nhóm `Quá hạn`.

**Given** hệ thống tính ngày nhắc
**When** chạy ở bất kỳ server timezone nào
**Then** kết quả vẫn dựa trên timezone `Asia/Ho_Chi_Minh`.

**Given** danh sách hiển thị bệnh nhân
**When** bác sĩ chọn một dòng
**Then** mở đúng bệnh nhân và lượt khám tạo lịch tái khám đó.

### Story 5.4: Lọc, in và xuất báo cáo doanh thu

**Requirements:** FR-34

As a chủ phòng khám,
I want lọc và xuất báo cáo doanh thu,
So that có thể đối chiếu số liệu theo khoảng thời gian.

**Acceptance Criteria:**

**Given** bác sĩ chọn khoảng ngày và loại khoản thu
**When** áp dụng bộ lọc
**Then** màn hình hiển thị đúng các posting và tổng ròng tương ứng.

**Given** bộ lọc đang áp dụng
**When** bác sĩ xuất báo cáo
**Then** file ghi rõ điều kiện lọc, timezone và thời điểm tạo.

**Given** file được xuất
**When** đối chiếu với màn hình cùng điều kiện
**Then** số dòng và tổng tiền phải khớp.

**Given** không có dữ liệu
**When** xuất báo cáo
**Then** hệ thống hiển thị empty state rõ ràng và không tạo file gây hiểu nhầm.

## Epic 6: Migration và Cutover khỏi AppSheet

Owner di chuyển đầy đủ dữ liệu, đối soát sai lệch bằng 0 và chuyển Web thành nguồn vận hành duy nhất.

### Story 6.1: Hoàn tất ma trận tương đương AppSheet

**Requirements:** FR-40

As a chủ phòng khám,
I want mọi bảng, view, action, bot và báo cáo AppSheet được phân loại,
So that Web không bỏ sót chức năng đang sử dụng.

**Acceptance Criteria:**

**Given** năm bảng AppSheet và các cấu hình đã audit
**When** hoàn thiện parity matrix
**Then** mỗi mục được map sang FR Web, lưu trữ chỉ đọc hoặc loại bỏ có phê duyệt.

**Given** còn mục `TO_AUDIT`
**When** kiểm tra readiness
**Then** hệ thống/tài liệu không cho ký duyệt Cutover.

**Given** một capability bị loại bỏ
**When** đóng mục parity
**Then** có lý do và xác nhận của chủ phòng khám.

### Story 6.2: Tạo export manifest và mapping dữ liệu

**Requirements:** FR-36

As a người thực hiện migration,
I want quản lý mỗi lần export bằng manifest,
So that biết chính xác nguồn dữ liệu nào đã được nhập.

**Acceptance Criteria:**

**Given** export từ AppSheet/Google Sheets
**When** tạo manifest
**Then** ghi source revision/file ID, checksum, thời điểm và record count của từng bảng.

**Given** asset Google Drive
**When** lập manifest
**Then** ghi source path/ID, MIME, size, checksum và owner record.

**Given** một source ID đã được import
**When** retry cùng manifest
**Then** không tạo bản ghi hoặc opening balance trùng.

### Story 6.3: Import dữ liệu và tài sản vào Web

**Requirements:** FR-36

As a chủ phòng khám,
I want dữ liệu lịch sử được nhập đầy đủ vào Web,
So that có thể tra cứu sau khi ngừng AppSheet.

**Acceptance Criteria:**

**Given** manifest hợp lệ
**When** chạy import
**Then** nhập đủ `PATIENTS`, `TRANSACTIONS`, `MEDICINE_TRANS`, `MEDICINES`, `CONFIG` theo mapping đã duyệt.

**Given** ảnh/PDF có checksum hợp lệ
**When** import asset
**Then** asset được gắn đúng bệnh nhân/lượt khám và vẫn mở được sau migration.

**Given** số dư đầu kỳ
**When** import tồn kho
**Then** tạo batch ledger `OPENING_BALANCE`, không ghi trực tiếp vào số dư tồn.

**Given** một dòng không thể map
**When** import
**Then** đưa vào reconciliation queue với lý do, không âm thầm bỏ qua.

### Story 6.4: Đối soát migration

**Requirements:** FR-37

As a chủ phòng khám,
I want so sánh dữ liệu nguồn và Web,
So that chỉ Cutover khi dữ liệu khớp.

**Acceptance Criteria:**

**Given** import đã hoàn tất
**When** chạy đối soát
**Then** record count và ID cốt lõi của bệnh nhân, lượt khám, toa và thuốc phải khớp.

**Given** dữ liệu doanh thu và tồn kho
**When** đối soát
**Then** sai lệch tổng tiền và số dư phải bằng 0.

**Given** asset được migrate
**When** kiểm tra manifest
**Then** checksum phải khớp và các asset trong mẫu UAT mở được.

**Given** còn sai lệch chưa xử lý
**When** kiểm tra readiness
**Then** Cutover bị chặn.

### Story 6.5: Diễn tập backup, restore và Cutover

**Requirements:** FR-38

As a chủ phòng khám,
I want diễn tập và thực hiện Cutover có checklist,
So that có thể chuyển hệ thống mà không mất dữ liệu.

**Acceptance Criteria:**

**Given** trước cửa sổ Cutover
**When** chạy readiness gate
**Then** backup/restore drill, parity matrix, migration rehearsal và UAT phải đạt.

**Given** bắt đầu Cutover
**When** freeze nguồn
**Then** AppSheet/Sheets bị khóa ghi, Bot dừng và các job đang chạy được kiểm tra hoàn tất.

**Given** hai lần export sau freeze
**When** revision, record count hoặc checksum khác nhau
**Then** Cutover bị hủy để tìm write path còn hoạt động.

**Given** chưa mở ghi Web production
**When** gate thất bại
**Then** có thể hủy Cutover và mở lại AppSheet.

**Given** Web đã thực hiện lần ghi production đầu tiên
**When** xảy ra sự cố
**Then** xử lý bằng restore/forward-fix trên Web, không quay lại AppSheet nếu chưa có reverse migration đã diễn tập.

### Story 6.6: Lưu trữ AppSheet chỉ đọc sau Cutover

**Requirements:** FR-39

As a chủ phòng khám,
I want giữ AppSheet ở chế độ tham chiếu,
So that có thể tra cứu lịch sử mà không tiếp tục vận hành nhầm hệ thống cũ.

**Acceptance Criteria:**

**Given** Cutover đã ký duyệt
**When** Web mở quyền ghi production
**Then** AppSheet không còn action/bot/write path vận hành.

**Given** cần tra cứu dữ liệu cũ
**When** mở AppSheet archive
**Then** người dùng chỉ có thể xem theo chính sách lưu trữ.

**Given** hướng dẫn vận hành sau Cutover
**When** bác sĩ thực hiện một ngày làm việc mẫu
**Then** không cần mở AppSheet để hoàn tất nghiệp vụ mới.

## Open Verification Items

- Xác nhận mọi mẫu siêu âm AppSheet ngoài template hiện đã mở.
- Xác nhận ngưỡng tồn thấp và cách đánh dấu đã nhắc/đã xem cảnh báo.
- Xác nhận renderer cụ thể cho template Google Docs/PDF trong architecture spike.
