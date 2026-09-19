# Đối soát kế hoạch tồn kho với PRD TH Clinic Web

Ngày đối soát: 2026-09-19  
Phạm vi: acceptance case, nghiệp vụ kho, trạng thái và quy tắc migration/cutover.  
Nguyên tắc: tài liệu này chỉ ghi nhận chênh lệch; không sửa `prd.md` hoặc `addendum.md`.

## Input đã đọc

1. `TH_Clinic_KeHoach_TrienKhai_TonKho.md` — kế hoạch triển khai tồn kho ban đầu trên AppSheet/Google Sheets.
2. `prd.md` — yêu cầu sản phẩm TH Clinic Web, trạng thái `draft`.
3. `addendum.md` — guardrail kỹ thuật, state model và ranh giới release downstream.

## Kết luận

Phần lớn invariant quan trọng của kế hoạch tồn kho đã được PRD nâng cấp và bao phủ: ledger append-only, không ghi trực tiếp số dư, nhập kho theo phiên, FEFO, không tồn âm, cảnh báo hạn dùng, kiểm kê và đối soát trước cutover. Tuy nhiên, kế hoạch tồn kho không còn dùng được nguyên trạng như trình tự triển khai vì nó giả định xây các bảng/Bot trên AppSheet rồi mới migrate, còn PRD yêu cầu xây Web đầy đủ để thay AppSheet và chỉ cutover một lần có kiểm soát.

Có 8 nhóm chênh lệch cần được xử lý ở architecture, epic/story và test plan. Bốn nhóm đầu là blocker nếu dùng kế hoạch tồn kho cũ làm backlog triển khai trực tiếp.

## Gap và mâu thuẫn

### GAP-01 — Chiến lược triển khai AppSheet-first mâu thuẫn với Web-first và cutover

**Mức độ:** Critical  
**Loại:** Migration rule / release boundary

**Kế hoạch tồn kho:**

- Giai đoạn 0–5 yêu cầu thêm cột/bảng, View, Action và Bot trực tiếp trong AppSheet/Google Sheets.
- Giai đoạn 6 chỉ bắt đầu chuẩn bị migrate sang Web/SQL sau khi các giai đoạn AppSheet đã chạy ổn định.
- `Bot_CapNhatTon`, `Bot_DongPhien` và `Bot_XuatKho` được xem là đường ghi nghiệp vụ trước khi chuyển sang backend.

**PRD/addendum:**

- Mục tiêu là Web thay thế hoàn toàn AppSheet.
- Release A đã là inventory foundation/pilot trên Web; Release C mới thực hiện import, đối soát và cutover.
- Trước cutover, AppSheet là nguồn production hiện hữu; sau cutover chỉ Web được ghi. Không có giai đoạn ghi kép kéo dài.
- Addendum cấm sửa năm bảng gốc trước giai đoạn migration được duyệt.

**Mâu thuẫn:** Nếu thực hiện P0–P5 nguyên trạng, đội dự án phải xây một hệ thống kho mới trên AppSheet rồi xây lại trên Web, đồng thời làm thay đổi source of truth production trước khi Web sẵn sàng. Điều này trái ranh giới release và tăng nguy cơ cùng một nghiệp vụ được ghi bởi Bot AppSheet lẫn backend Web.

**Cách hòa giải:**

- Xem kế hoạch tồn kho là nguồn yêu cầu nghiệp vụ và acceptance case, không phải kế hoạch triển khai hiện hành.
- Chuyển P0–P5 thành epics Web tương ứng: catalog/barcode, location, lot/ledger, receiving, dispensing, report/alert.
- AppSheet chỉ nhận các thay đổi bắt buộc để làm sạch dữ liệu hoặc xuất dữ liệu migration đã được duyệt; không tạo ba Bot production mới.
- Mọi module Web trước cutover dùng dữ liệu thử hoặc bản sao migration rehearsal. Ngày cutover mới chuyển quyền ghi production sang Web.

### GAP-02 — Cơ chế cập nhật tồn trong kế hoạch không đảm bảo invariant của PRD

**Mức độ:** Critical  
**Loại:** Nghiệp vụ kho / tính nguyên tử

**Kế hoạch tồn kho:** `Bot_CapNhatTon` chạy sau khi thêm ledger, sau đó tìm hoặc tạo/cộng dòng `STOCK_BY_LOCATION`; khóa append-only chỉ ở UX AppSheet. `updated_at` còn được mô tả là kiểu Number.

**PRD/addendum:** FR-18 và FR-21 yêu cầu không có đường ghi trực tiếp số dư, kiểm tra đủ tồn, tạo Bút toán kho và cập nhật Số dư tồn trong cùng một giao dịch nguyên tử; NFR-4/NFR-5 yêu cầu idempotent, append-only và không tồn âm. Addendum xác định backend transaction là nơi sở hữu bất biến này.

**Mâu thuẫn:** Bot bất đồng bộ có thể để lại ledger mà chưa cập nhật số dư, chạy trùng khi retry, hoặc cho hai thao tác đồng thời cùng tiêu thụ tồn. Khóa ở giao diện không bảo vệ dữ liệu khỏi API/Bot hoặc chỉnh trực tiếp nguồn.

**Cách hòa giải:**

- Backend Web là đường ghi duy nhất cho mọi biến động tồn.
- Ledger insert, kiểm tra tồn và cập nhật balance phải chung transaction; unique/idempotency constraint phải nằm ở database/application boundary.
- Balance là projection có thể đối soát lại từ ledger; không cung cấp API cập nhật balance trực tiếp.
- Dùng timestamp thực cho `updated_at` và kiểm thử concurrency/rollback ở PostgreSQL.

### GAP-03 — Loại nghiệp vụ ledger trong kế hoạch không đủ cho phạm vi PRD

**Mức độ:** High  
**Loại:** Nghiệp vụ kho / audit model

**Kế hoạch tồn kho:** enum ledger chỉ có `NHẬP`, `XUẤT`, `CHUYỂN`, `KIỂM KÊ`.

**PRD/addendum:** FR-19, FR-20 và FR-28–FR-29 còn yêu cầu điều chỉnh kiểm kê, chuyển vị trí, thuốc hỏng, hết hạn, trả nhà cung cấp, hoàn thuốc đủ điều kiện, thuốc hoàn không đủ điều kiện phải hủy, phát thêm và bút toán bù trừ. Ledger đã xác nhận không được sửa/xóa.

**Thiếu:** Chưa có vocabulary và quy tắc tham chiếu để phân biệt nguyên nhân, ghép hai vế chuyển kho, truy từ hoàn/phát thêm về lần phát gốc, hoặc bù sai mà không sửa lịch sử.

**Cách hòa giải:** Architecture cần định nghĩa tối thiểu:

- `operation_type`/`reason_code` tách khỏi dấu của `qty_delta`;
- `operation_id` chung cho các bút toán của cùng một lệnh;
- tham chiếu nguồn như receiving session, stock count, prescription dispense, return và supplier return;
- `reversal_of` hoặc cơ chế compensating entry;
- quy tắc mỗi loại nghiệp vụ được phép tăng/giảm tồn nào và có cần hai vế nguyên tử hay không.

### GAP-04 — Trạng thái Phiên nhập kho và idempotency còn thiếu

**Mức độ:** High  
**Loại:** State model / acceptance

**Kế hoạch tồn kho:** Phiên chỉ có `Đang mở/Đã đóng`; Bot chạy khi bản ghi được update với trạng thái `Đã đóng` và tạo ledger cho từng detail.

**PRD/addendum:** FR-16–FR-17 yêu cầu dòng nháp không đổi tồn, đóng toàn bộ hoặc không gì cả, retry trả kết quả cũ và không tạo ledger trùng. Addendum yêu cầu close command idempotent.

**Thiếu hoặc chưa rõ:**

- Không có trạng thái/luật cho `CANCELLED`, close đang xử lý, close thất bại hoặc retry sau timeout.
- Không khóa sửa/xóa detail sau khi close.
- Không định nghĩa idempotency key ở cấp phiên/lệnh/dòng.
- Không nói đóng phiên rỗng có hợp lệ không, hay xử lý barcode/lô/hạn dùng xung đột như thế nào.
- Bot theo từng dòng không bảo đảm rollback toàn phiên nếu một dòng lỗi.

**Acceptance cần bổ sung vào test plan:**

1. Đóng phiên có ba dòng hợp lệ tạo đủ ba ledger/balance trong một transaction.
2. Một dòng sai làm cả phiên thất bại, tồn và ledger không đổi.
3. Gửi lại cùng close command trả cùng kết quả và cùng ledger IDs.
4. Không thể thêm/sửa/xóa detail sau khi đóng.
5. Hai close command đồng thời chỉ có một lệnh thắng.
6. Phiên bị hủy không tạo biến động tồn và không thể đóng lại.

### GAP-05 — Luồng xuất kho tự động trong kế hoạch mâu thuẫn với xác nhận phát thuốc thủ công

**Mức độ:** Critical  
**Loại:** State model / nghiệp vụ phát thuốc

**Kế hoạch tồn kho:** P4-3 chạy xác nhận tay 2–4 tuần; P4-4 tạo `Bot_XuatKho` ngay khi thêm `MEDICINE_TRANS`; P4-5 bỏ xác nhận tay và tự động hoàn toàn. Suggested Values chỉ chọn một `lot_id` mặc định.

**PRD/addendum:** FR-23–FR-26 quy định chốt toa chỉ chuyển sang chờ phát; V1 luôn có lệnh xác nhận Phát thuốc riêng; không tự xuất chỉ vì toa được tạo/chốt. FEFO phải có thể phân bổ qua nhiều lô/vị trí và kiểm tra đủ tồn trong transaction backend.

**Mâu thuẫn:** Bot theo sự kiện Add có thể xuất toa nháp/sửa lại, không xử lý nhiều lô, và có thể ghi trùng với thao tác xác nhận tay. P4-5 còn trái trực tiếp với phạm vi V1.

**Cách hòa giải:**

- Loại P4-4/P4-5 khỏi kế hoạch V1; chỉ cân nhắc tự động hóa ở phiên bản sau bằng quyết định sản phẩm riêng.
- Dùng state transition rõ ràng: toa đã chốt `AWAITING_DISPENSE`; chỉ command `ConfirmDispense` mới tạo ledger và chuyển trạng thái.
- FEFO là allocation backend có thể tạo nhiều dòng xuất, không phải một giá trị gợi ý ở UI.
- Khóa idempotency theo lần phát/toa-version; không dùng sự kiện “row added” làm trigger nghiệp vụ.

### GAP-06 — State model sau phát chưa khép kín cho edit/hủy/hoàn một phần

**Mức độ:** High  
**Loại:** State model

**PRD:** FR-27–FR-29 đã xác định đúng nguyên tắc: không sửa lần phát cũ; phiên bản mới tạo phần phát thêm hoặc yêu cầu hoàn; chỉ thuốc thực nhận lại và đủ điều kiện mới tăng tồn.

**Addendum:** state chính ghi `DRAFT → AWAITING_DISPENSE → DISPENSED → ADJUSTED`, nhưng phần mô tả lại dùng thêm `RETURN_PENDING` và `ADDITIONAL_DISPENSE_PENDING` mà chưa xác định đây là trạng thái toa, trạng thái fulfillment hay work item riêng.

**Kế hoạch tồn kho:** Không có nghiệp vụ edit sau phát, hoàn một phần, phát thêm, hủy toa, thuốc trả không đạt chất lượng hoặc chống hoàn vượt số đã phát.

**Thiếu hoặc chưa rõ:**

- Một toa có thể có nhiều lần phát/hoàn hay không và trạng thái được tính từ các lần fulfillment thế nào.
- Xử lý phát một phần, hủy phần còn chờ, return pending bị từ chối, hoặc phát thêm thất bại.
- Doanh thu điều chỉnh tại lúc xác nhận phiên bản mới hay sau khi hoàn/phát thêm thực tế.
- Trạng thái hoàn tất cuối cùng sau khi mọi yêu cầu chênh lệch đã xử lý.

**Cách hòa giải:** Giữ `PrescriptionVersion` bất biến và mô hình hóa `Dispense`/`Return` như các nghiệp vụ con có trạng thái riêng. Architecture/epic phải định nghĩa transition hợp lệ, invariant số lượng và hiệu lực doanh thu/tồn cho từng transition.

### GAP-07 — Định danh Lô thuốc và dữ liệu xung đột chưa có quy tắc giải quyết

**Mức độ:** High  
**Loại:** Data rule / acceptance

**Kế hoạch tồn kho:** `LOTS.id = medicine_id + lot_number`; khi đóng nhập, nếu chưa có ID thì tạo mới. Không nêu cách xử lý cùng thuốc+số lô nhưng hạn dùng khác, số lô rỗng, hoặc thay đổi hạn dùng sau khi đã có tồn.

**PRD:** FR-15 yêu cầu cảnh báo số lô trùng với dữ liệu không tương thích, không phát lô thiếu hạn hợp lệ và audit khi sửa lô đã có giao dịch. Migration còn phải xử lý lô thiếu số lô/hạn dùng.

**Thiếu:** “Cảnh báo” chưa quyết định thao tác phải bị chặn hay cho phép override; chưa có canonical identity của lot và acceptance cho conflict. Khóa ghép hiện tại cũng có nguy cơ va chạm nếu lot number chỉ duy nhất theo nhà cung cấp hoặc theo đợt.

**Acceptance cần bổ sung vào test plan:**

- Cùng thuốc+số lô+cùng hạn dùng dùng lại đúng lot hiện hữu.
- Cùng thuốc+số lô nhưng khác hạn dùng bị chặn và đưa vào luồng xử lý xung đột có audit.
- Lot thiếu/đã hết hạn không thể được phát.
- Sửa hạn dùng của lot đã có ledger không làm thay đổi lịch sử âm thầm.

### GAP-08 — Kế hoạch migration chưa đủ để đáp ứng Release C

**Mức độ:** High  
**Loại:** Migration rule / acceptance

**Kế hoạch tồn kho:** Giai đoạn 6 chỉ yêu cầu bỏ dereference/virtual columns, viết DDL 12 bảng và map ba Bot sang backend transaction.

**PRD/addendum:** FR-35–FR-38 và điều kiện nghiệm thu Cutover yêu cầu mapping nguồn, import idempotent, kết quả từng dòng, giữ mã nguồn, số dư đầu kỳ, snapshot doanh thu, manifest/checksum, freeze, delta cuối, đối soát sai lệch, backup/restore drill, rollback window, sign-off và đưa AppSheet về chỉ đọc.

**Thiếu:** Phạm vi dữ liệu lịch sử, quy tắc mở sổ kho Web, tolerance đối soát, owner phê duyệt, rehearsal và cách chứng minh không còn đường ghi AppSheet.

**Cách hòa giải:** Thay P6 bằng migration runbook độc lập gồm inventory opening balance và clinical/history import. Số dư đầu kỳ phải tạo dấu vết có thể audit (opening-balance operation hoặc import ledger được kiểm soát), không chèn trực tiếp vào balance mà bỏ qua ledger.

## Acceptance case từ kế hoạch cần giữ lại

Các hành vi dưới đây được PRD bao phủ về ý nghĩa nhưng chưa được giữ nguyên thành test case cụ thể. Nên đưa vào acceptance suite của epic/story để tránh mất chi tiết khi chia nhỏ backlog:

| ID đề xuất | Acceptance case | Nguồn | Liên hệ PRD |
|---|---|---|---|
| INV-AC-01 | Quét một barcode bất kỳ, trả đúng thuốc, quy cách và `qty_base`; barcode lạ không tự chọn thuốc. | P0 DoD | FR-12, FR-13 |
| INV-AC-02 | Quét QR vị trí trả đúng định danh `LOC:<id>` và chỉ chọn được vị trí đang hoạt động. | P1 DoD | FR-14 |
| INV-AC-03 | Ghi nhập `+100`, sau đó xuất `-30`, số dư đúng `70`; không có thao tác trực tiếp vào balance. | P2-6 | FR-18, FR-21 |
| INV-AC-04 | Phiên nhập có ba barcode khác nhau, đóng một lần làm tăng đúng cả ba; retry không nhân đôi. | P3-6 + PRD | FR-16, FR-17 |
| INV-AC-05 | FEFO chọn lô hết hạn sớm nhất còn hợp lệ; nếu một lô thiếu thì chia nhiều lô/vị trí; thiếu tổng tồn thì không phát. | P4-2 + PRD mở rộng | FR-24, FR-25 |
| INV-AC-06 | Tạo/chốt/sửa dòng toa không tự trừ tồn; chỉ xác nhận phát mới trừ đúng một lần. | Mâu thuẫn P4-4/P4-5 | FR-23, FR-25 |
| INV-AC-07 | Edit toa đã phát không sửa ledger cũ: tăng tạo phát thêm, giảm tạo chờ hoàn; chỉ xác nhận nhận lại đủ điều kiện mới tăng tồn. | Thiếu trong kế hoạch | FR-28, FR-29 |
| INV-AC-08 | Một lần chuyển vị trí tạo cặp giảm/tăng nguyên tử, tổng tồn toàn kho không đổi; retry không tạo cặp thứ hai. | Enum P2 + PRD mở rộng | FR-20, FR-21 |
| INV-AC-09 | Kiểm kê nháp không đổi tồn; xác nhận chỉ ghi chênh lệch, có lý do, không âm và idempotent. | Enum P2 + PRD mở rộng | FR-19, FR-21 |
| INV-AC-10 | Cảnh báo 90/60/30 ngày không lặp ở nhiều mức, bỏ lô hết tồn và tái cảnh báo khi tăng mức nghiêm trọng. | P5-1 | FR-33 |
| INV-AC-11 | Tổng tồn thấp được tính trên mọi lô/vị trí theo thuốc và so với ngưỡng; drill-down khớp thẻ kho. | P5-2/P5-3 | FR-18, FR-33, FR-34 |
| INV-AC-12 | Import/cutover chạy lại không trùng; opening balance đối soát với AppSheet; sau cutover AppSheet chỉ đọc và Web là đường ghi duy nhất. | P6 còn thiếu chi tiết | FR-35–FR-38 |

## Các điểm đã nhất quán, không phải gap

- `INVENTORY_LEDGER`/Bút toán kho là append-only; sửa sai dùng bút toán chênh lệch hoặc bù trừ.
- Không cho phép ghi trực tiếp vào `STOCK_BY_LOCATION`/Số dư tồn.
- Receiving detail chỉ là nháp; tồn chỉ thay đổi khi đóng phiên.
- Vị trí còn tồn không được ngừng sử dụng; vị trí ngừng sử dụng không nhận giao dịch mới.
- Mọi lượng tồn dùng đơn vị cơ sở và quy đổi của giao dịch lịch sử phải được snapshot.
- Không phát lô hết hạn; FEFO phải kiểm tra đủ tồn.
- Không cho tồn âm và các nghiệp vụ nhiều bút toán phải nguyên tử.
- Cảnh báo hạn dùng 90/60/30 ngày và tồn dưới ngưỡng vẫn thuộc V1.

## Quyết định dùng cho planning tiếp theo

1. PRD và addendum là nguồn yêu cầu có ưu tiên cao hơn kế hoạch tồn kho cũ khi có mâu thuẫn.
2. Không triển khai Bot AppSheet mới cho ledger, receiving hoặc dispense; các mô tả Bot chỉ dùng để trích xuất hành vi nghiệp vụ.
3. Release A cần story riêng cho operation taxonomy, receiving state/idempotency, stock count/correction, transfer/disposal/supplier return và bộ acceptance case INV-AC-01–INV-AC-05, INV-AC-08–INV-AC-11.
4. Release B cần state model fulfillment đầy đủ và acceptance case INV-AC-06–INV-AC-07 trước khi thiết kế UI edit toa sau phát.
5. Release C cần migration runbook và acceptance case INV-AC-12; DDL hoặc mapping Bot riêng lẻ không đủ để đạt cutover gate.

## Đánh giá cuối

**Verdict:** Có thể tiếp tục sang architecture/epics nếu coi kế hoạch tồn kho là tài liệu legacy để khai thác nghiệp vụ và test case, đồng thời đưa GAP-01 đến GAP-06 thành quyết định bắt buộc trong architecture hoặc acceptance criteria của epic. Không nên dùng thứ tự P0–P6 hoặc các Bot AppSheet làm implementation plan cho Web.
