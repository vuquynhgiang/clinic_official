# Domain red-team review — TH Clinic Web PRD

## Verdict

**NOT READY cho architecture/epic baseline hoặc production cutover.** PRD đã xác lập đúng các nguyên tắc lớn — versioning, ledger append-only, xác nhận phát thuốc, FEFO backend và Web là nguồn sự thật sau Cutover — nhưng chưa đóng được các bất biến xuyên domain khi một toa đã phát bị sửa, hoàn một phần, phát thêm, hủy hoặc retry. Ba vùng có thể làm sai dữ liệu thực tế là: thời điểm ghi nhận doanh thu so với fulfillment thuốc, state machine thiếu các trạng thái chờ/partial/failure, và rollback sau Cutover chưa có đường đưa dữ liệu mới từ Web trở lại nguồn cũ.

Review này đối chiếu đầy đủ:

- `prd.md`
- `addendum.md`
- `thclinic.md`
- `TH_Clinic_KeHoach_TrienKhai_TonKho.md`

Không sửa nội dung PRD hoặc addendum.

## Findings

### DR-01 — State machine công bố không chứa chính các trạng thái mà workflow yêu cầu

- **Location:** `addendum.md` — “State model đề xuất cho downstream”, dòng 20–37; `prd.md` — FR-27 đến FR-29.
- **Trigger condition:** Toa `DISPENSED` được điều chỉnh làm phát sinh hoàn thuốc, phát thêm hoặc cả hai.
- **Gap:** State model chỉ công bố `DRAFT → AWAITING_DISPENSE → DISPENSED → ADJUSTED`, nhưng phần mô tả lại dùng `RETURN_PENDING` và `ADDITIONAL_DISPENSE_PENDING` mà không định nghĩa chúng là trạng thái, sub-state hay task độc lập. Không có trạng thái cho hoàn một phần, phát thêm một phần, thất bại, hủy yêu cầu, hoặc hoàn tất cả hai nhánh. `ADJUSTED` vừa giống trạng thái terminal vừa là dấu hiệu “có phiên bản mới”, nên không cho biết phiên bản hiệu lực hiện đang chờ phát, đã phát hay còn nghĩa vụ hoàn.
- **Guard snippet:** Tách ít nhất ba aggregate/state machine: `VisitVersion`, `PrescriptionVersion`, `Fulfillment/AdjustmentCase`; định nghĩa transition table đầy đủ với precondition, command, side effect, terminal state và transition bị cấm. Một adjustment hỗn hợp phải đóng chỉ khi mọi obligation `RETURN`/`ADDITIONAL_DISPENSE` đã được resolve hoặc explicitly waived.
- **Potential consequence:** UI, API và báo cáo có thể cùng diễn giải một toa khác nhau; toa “ADJUSTED” bị bỏ sót khỏi hàng chờ hoàn/phát thêm.

### DR-02 — Doanh thu được điều chỉnh trước khi nghĩa vụ thuốc được thực hiện

- **Location:** `prd.md` dòng 50, 327–333 và 356–360; quyết định nền tảng mục 4; `addendum.md` dòng 35–37.
- **Trigger condition:** Bác sĩ xác nhận giảm hoặc tăng số lượng trên toa đã phát nhưng chưa nhận lại thuốc hoặc chưa phát thêm.
- **Gap:** FR-28 nói doanh thu thay đổi theo chênh lệch ngay khi xác nhận adjustment, trong khi tồn chỉ đổi sau xác nhận hoàn/phát thực tế. Như vậy hệ thống có thể giảm doanh thu dù bệnh nhân chưa trả thuốc, hoặc tăng doanh thu dù chưa giao thêm thuốc. “Doanh thu ghi nhận”, “khoản phải thu”, “đã thu”, “hoàn tiền” và “giá trị toa hiệu lực” đang bị dùng như một khái niệm.
- **Guard snippet:** Chốt rõ accounting event: tách `recognized_amount`, `amount_due`, `cash_collected/refunded` và `fulfillment`; quy định adjustment tài chính có hiệu lực tại lúc duyệt, lúc fulfillment, hay lúc thu/hoàn tiền. Nếu doanh thu vẫn đổi lúc duyệt, báo cáo phải hiển thị obligation chưa hoàn tất và không gọi đó là hoàn tiền thực tế.
- **Potential consequence:** Báo cáo ngày khớp toán học với version nhưng không khớp tiền thực thu hoặc thuốc thực giao.

### DR-03 — Quy tắc “hủy đưa tổng hiệu lực về 0” mâu thuẫn với toa đã phát nhưng không thu hồi được

- **Location:** `addendum.md` dòng 29; `prd.md` FR-9, FR-28, FR-29 và FR-31.
- **Trigger condition:** Hủy Lượt khám sau khi thuốc đã phát, bệnh nhân không trả, trả thiếu hoặc thuốc trả không đủ điều kiện nhập lại.
- **Gap:** Addendum yêu cầu hủy đưa tổng hiệu lực về 0, nhưng FR-29 cho phép không tăng tồn khi thuốc không thể nhập lại. PRD không nói phần thuốc đã giao nhưng không thu hồi sẽ được tính doanh thu, chi phí, công nợ hay khoản miễn giảm thế nào. “Hủy lượt khám” cũng có thể vô tình xóa giá trị dịch vụ đã thực hiện trong khi chỉ toa cần điều chỉnh.
- **Guard snippet:** Tách `cancel clinical record`, `void charge`, `refund`, `waive debt` và `reverse fulfillment`; không cho một lệnh hủy tự động đưa mọi dimension về 0. Yêu cầu policy riêng cho thuốc không thu hồi được và dịch vụ đã cung cấp.
- **Potential consequence:** Doanh thu bị âm/giảm sai trong khi hàng đã rời kho và không thể thu hồi.

### DR-04 — Không có luật cho adjustment mới khi adjustment cũ còn pending

- **Location:** `prd.md` UJ-3, FR-27–FR-29; `addendum.md` dòng 31–37.
- **Trigger condition:** Người dùng sửa toa lần hai khi một yêu cầu hoàn hoặc phát thêm từ lần sửa trước chưa hoàn tất.
- **Gap:** Không quy định có khóa adjustment nối tiếp hay cho phép chồng nhiều adjustment. Nếu cho phép, “số đã phát trừ số đã hoàn trước đó” không đủ để xác định nghĩa vụ còn lại theo từng version; nếu cấm, chưa có transition/UX để hủy hoặc supersede yêu cầu pending.
- **Guard snippet:** Chọn một invariant: mỗi toa chỉ có một `open adjustment case`, hoặc định nghĩa obligation ledger cộng dồn theo prescription line/version. Command tạo adjustment phải kiểm tra optimistic version và trạng thái obligation đang mở.
- **Potential consequence:** Hoàn thừa, phát thêm trùng hoặc không thể xác định phiên bản toa hiệu lực.

### DR-05 — Diff toa chưa có danh tính dòng và quy tắc so sánh chuẩn

- **Location:** `prd.md` FR-12, FR-22, FR-27–FR-29.
- **Trigger condition:** Edit đổi thuốc, quy cách, hệ số, giá, liều dùng hoặc tách/gộp hai dòng cùng thuốc.
- **Gap:** PRD nói tính “phần tăng/giảm” nhưng không định nghĩa identity của prescription line và canonical quantity để diff. So sánh theo vị trí dòng hoặc medicine ID sẽ sai khi đổi quy cách, tách dòng, thay thuốc tương đương hoặc chỉ sửa hướng dẫn dùng. Hệ số được snapshot nhưng chưa nói version mới dùng hệ số cũ hay hiện hành.
- **Guard snippet:** Mỗi dòng có stable lineage ID; diff tồn kho dùng `(medicine_id, qty_base)` và fulfillment thực tế, diff tài chính dùng immutable price snapshot/rule đã chọn; thay thuốc phải là remove-old/add-new, không mutate identity.
- **Potential consequence:** Hệ thống tạo hoàn/phát thêm sai số lượng dù tổng hiển thị có vẻ đúng.

### DR-06 — Hoàn thuốc “không đủ điều kiện” chưa có mô hình vật lý hợp lệ

- **Location:** `prd.md` FR-29; `addendum.md` dòng 37.
- **Trigger condition:** Bệnh nhân giao thuốc trả lại nhưng thuốc đã mở, hỏng, không rõ lô hoặc không thể bán lại.
- **Gap:** “Ghi nhận hủy thay vì tăng tồn khả dụng” chưa nói thuốc có được nhận vào khu quarantine/non-sellable hay chỉ ghi sự kiện. Nếu tạo ledger hủy trực tiếp từ kho hiện tại, tồn sẽ bị giảm lần hai; nếu không tạo ledger, không có chain of custody cho vật phẩm thực nhận. Không có policy xác thực đúng lô khi bệnh nhân không biết lô.
- **Guard snippet:** Định nghĩa rõ `RETURN_RECEIVED_NONSELLABLE` vào vị trí/quỹ tồn không khả dụng rồi `DISPOSAL`, hoặc event audit không tác động tồn nếu vật phẩm không được nhận quản lý. Cấm bút toán hủy trừ từ sellable stock nếu chưa có bút toán nhận tương ứng.
- **Potential consequence:** Tồn bị giảm kép hoặc thuốc trả lại tồn tại vật lý nhưng biến mất khỏi hệ thống.

### DR-07 — FEFO preview có thể hết hiệu lực trước lúc xác nhận phát

- **Location:** `prd.md` FR-24–FR-26; `addendum.md` dòng 17; kế hoạch tồn kho dòng 89–96.
- **Trigger condition:** Tồn/lô thay đổi giữa lúc hiển thị đề xuất và lúc người dùng bấm xác nhận, hoặc lô hết hạn qua ranh giới ngày.
- **Gap:** Addendum yêu cầu chọn FEFO trong backend transaction, nhưng UX/FR dùng ngôn ngữ “xem phân bổ rồi xác nhận” mà không nói backend phải recompute hay validate allocation version. Tie-break chỉ có hạn dùng rồi ngày nhập; vẫn có thể hòa hoàn toàn. Ngoại lệ FEFO cũng chưa nói lý do còn hợp lệ nếu allocation chuẩn đã đổi.
- **Guard snippet:** Confirmation phải khóa/đọc lại candidate rows, kiểm tra expiry theo ngày nghiệp vụ, recompute deterministic order `(expiry, first_received_at, lot_id, location_id)`, rồi yêu cầu reconfirm nếu allocation khác preview. Override phải tham chiếu allocation chuẩn tại thời điểm commit.
- **Potential consequence:** Xuất sai lô, vượt tồn hoặc log “ngoại lệ” sai vì đề xuất đã stale.

### DR-08 — Kiểm kê dùng “chênh lệch” nhưng thiếu cutoff khi có giao dịch đồng thời

- **Location:** `prd.md` FR-19 và FR-21.
- **Trigger condition:** Có nhập, phát, chuyển hoặc hoàn thuốc sau khi đếm thực tế nhưng trước khi xác nhận kiểm kê.
- **Gap:** PRD không định nghĩa số hệ thống dùng để tính chênh lệch là số tại lúc bắt đầu đếm, lúc lưu dòng hay lúc confirm. Nếu lấy số hiện tại khi confirm, chuyển động hợp lệ sau lần đếm sẽ bị biến thành chênh lệch; nếu lấy snapshot cũ mà không replay movement, balance mới cũng sai.
- **Guard snippet:** Gắn `counted_at/cutoff ledger sequence` cho từng stock key; khi confirm, hoặc khóa giao dịch trong phạm vi đếm, hoặc tính expected-at-count rồi replay ledger sau cutoff trước khi ghi correction. Reject/recount khi lineage không còn xác định.
- **Potential consequence:** Kiểm kê tạo bút toán điều chỉnh sai và che mất giao dịch kho hợp lệ.

### DR-09 — “Bút toán bù trừ” chưa có contract cho sửa sai từng loại nghiệp vụ

- **Location:** `prd.md` quyết định 6, FR-19–FR-21; `addendum.md` dòng 14–16.
- **Trigger condition:** Nhập nhầm lô/vị trí/số lượng, transfer ghi sai, phát nhầm hoặc cần reverse một command đã post.
- **Gap:** PRD có nghiệp vụ kiểm kê và hủy/hỏng nhưng chưa định nghĩa correction/reversal của một ledger entry hoặc business command. Một transfer có hai legs, một dispense có nhiều allocations; đảo từng dòng độc lập có thể phá tính nguyên tử và lineage. Không có giới hạn “một reversal hiệu lực” hay quy tắc reverse-of-reverse.
- **Guard snippet:** Định nghĩa correction command theo aggregate gốc, tạo đủ compensating legs trong một transaction, có `reverses_command_id`, reason và uniqueness constraint; sửa lô/vị trí là reverse + repost, không update ledger.
- **Potential consequence:** Lịch sử append-only nhưng số dư và audit chain vẫn sai hoặc không giải thích được.

### DR-10 — Idempotency mới là khẩu hiệu, chưa đủ để các team triển khai giống nhau

- **Location:** `prd.md` FR-8, FR-17, FR-19, FR-25, FR-35 và NFR-4; `addendum.md` dòng 16 và 58.
- **Trigger condition:** Retry đồng thời, reuse cùng key với payload khác, timeout sau commit, hoặc retry sau nhiều ngày.
- **Gap:** PRD chưa chốt scope của key theo actor/command/aggregate, retention, payload fingerprint, response replay, xử lý concurrent in-flight và lỗi khi cùng key khác payload. Addendum hoãn toàn bộ cách tổ chức key cho architecture, nhưng đây là semantic product contract cần thống nhất trước khi tách stories.
- **Guard snippet:** Bổ sung contract chung: key duy nhất theo command type + aggregate; same key/same payload trả original result; same key/different payload bị reject; concurrent duplicates chỉ một commit; lưu key ít nhất bằng vòng đời retry/migration đã định nghĩa.
- **Potential consequence:** Mỗi module “idempotent” theo cách khác nhau và vẫn sinh doanh thu/ledger/import trùng.

### DR-11 — Migration số dư đầu kỳ chưa bắt buộc đi qua ledger

- **Location:** `prd.md` FR-35–FR-36; `addendum.md` dòng 14–16 và 45–51; kế hoạch tồn kho dòng 49–63.
- **Trigger condition:** Import tồn đầu kỳ vào Web trong rehearsal hoặc Cutover.
- **Gap:** Guardrail nói mọi biến động phải qua `INVENTORY_LEDGER`, nhưng FR-35 chỉ nói nhập “số dư đầu kỳ” và không cấm ghi trực tiếp `STOCK_BY_LOCATION`. Không định nghĩa một opening-balance command/batch, ngày hiệu lực, source manifest hay cách thay thế batch rehearsal bằng batch final mà không cộng đôi.
- **Guard snippet:** Tồn migration phải tạo immutable `OPENING_BALANCE` ledger batch liên kết manifest/cutover ID; projection balance chỉ cập nhật trong cùng transaction. Re-import phải replace một batch chưa activated hoặc dùng idempotent manifest, tuyệt đối không cộng chồng.
- **Potential consequence:** Web bắt đầu với số dư không truy ngược được hoặc tồn bị nhân đôi sau chạy lại migration.

### DR-12 — Delta cuối không có watermark và thứ tự đóng băng có thể làm mất hoặc nhập trùng dữ liệu

- **Location:** `prd.md` FR-35–FR-37; `addendum.md` dòng 13 và 45–51.
- **Trigger condition:** AppSheet/Sheets có cập nhật trong lúc export, import delta cuối, đối soát và chuyển quyền ghi.
- **Gap:** Checklist nói “đóng băng AppSheet, nhập delta cuối” nhưng không định nghĩa authoritative timestamp/row version, timezone, cách chụp nhiều Sheet nhất quán, xử lý Bot chạy trễ, hay bằng chứng mọi write path/Bot/API đã bị tắt. Google Sheets/AppSheet không cung cấp transaction snapshot xuyên bảng mặc định.
- **Guard snippet:** Cutover runbook phải có thứ tự: stop UI writes → disable/settle Bots → record per-table watermark/export checksum → export all sources → import manifest → reconcile → open Web writes. Mọi source row cần stable source ID và changed marker đáng tin cậy hoặc full deterministic re-import.
- **Potential consequence:** Bệnh nhân, toa, PDF hoặc doanh thu ở sát thời điểm Cutover bị mất hay nhân đôi.

### DR-13 — Rollback sau khi Web mở ghi là không khả thi theo tài liệu hiện tại

- **Location:** `prd.md` FR-37, rủi ro mục 10 và điều kiện Cutover mục 11; addendum dòng 43.
- **Trigger condition:** Web đã nhận lượt khám/phát thuốc/nhập kho mới rồi tiêu chí Cutover thất bại.
- **Gap:** PRD yêu cầu “quyết định rollback” nhưng đồng thời không duy trì ghi kép và không có export/replay Web → AppSheet. Sau write đầu tiên trên Web, quay AppSheet lại làm source sẽ bỏ mất hồ sơ, doanh thu và ledger mới hoặc buộc nhập tay không có contract. Không định nghĩa cửa sổ rollback kết thúc trước hay sau khi mở Web cho production.
- **Guard snippet:** Chọn rõ một trong hai: rollback kỹ thuật chỉ trước `go-live writes`, sau đó forward-fix; hoặc xây verified reverse migration cho mọi entity/ledger phát sinh. Runbook phải có point-of-no-return và cách xử lý giao dịch đang mở.
- **Potential consequence:** Sự cố ngày Cutover buộc chọn giữa downtime kéo dài và mất dữ liệu phát sinh.

### DR-14 — Migration chưa bao phủ file/ảnh/PDF và tính bất biến của tài liệu lịch sử

- **Location:** `thclinic.md` dòng 10 và 55–63; `prd.md` FR-4, FR-5, FR-10, FR-35, FR-38 và câu hỏi mở 4.
- **Trigger condition:** Sau khi AppSheet/Google Drive bị decommission, người dùng mở lại ảnh siêu âm hoặc in lại PDF cũ.
- **Gap:** FR-35 liệt kê dữ liệu bảng chung chung nhưng không yêu cầu migrate file Drive, PDF đã phát hành, template/version, checksum và quyền truy cập. FR-10 yêu cầu in lại phiên bản cũ giống bản đã phát hành, điều không đảm bảo nếu chỉ render lại bằng template mới hoặc chỉ giữ đường dẫn Drive. FR-38 giữ AppSheet tham chiếu cũng mâu thuẫn với mục tiêu không còn phụ thuộc AppSheet nếu lịch sử vẫn chỉ mở được ở đó.
- **Guard snippet:** Lập manifest asset riêng: source ID/path, owner record/version, MIME, size, checksum, migration status; lưu bản PDF đã phát hành như immutable artifact hoặc snapshot template+renderer version có kiểm chứng. Acceptance phải mở được mẫu lịch sử sau khi revoke quyền AppSheet/Drive cũ.
- **Potential consequence:** Web thay được nhập liệu mới nhưng không thay được AppSheet/Drive cho hồ sơ lịch sử.

### DR-15 — Bỏ dereference bệnh nhân làm lịch sử/PDF thay đổi nếu không snapshot nhân khẩu học

- **Location:** `thclinic.md` dòng 31–40; `prd.md` FR-3, FR-4, FR-8 và FR-10.
- **Trigger condition:** Bệnh nhân đổi tên, địa chỉ, số điện thoại hoặc ngày sinh sau một lượt khám đã chốt.
- **Gap:** Kiến trúc hiện trạng đề xuất bỏ các cột dereference và dùng JOIN với `Patients`; PRD chỉ nói snapshot “nội dung, giá và tổng tiền”, chưa nói snapshot identity/demographics dùng trên chứng từ. JOIN dữ liệu bệnh nhân hiện hành sẽ làm màn hình/PDF lịch sử khác bản đã phát hành, trái FR-10.
- **Guard snippet:** Chốt danh sách patient facts phải snapshot trên mỗi confirmed visit/document version; hồ sơ Patient hiện hành vẫn là master để tìm kiếm, nhưng tài liệu lịch sử đọc snapshot hoặc immutable issued PDF.
- **Potential consequence:** In lại kết quả cũ hiển thị thông tin bệnh nhân mới và không còn giống bản gốc.

### DR-16 — Ngày ghi nhận doanh thu và ngày adjustment chưa có quy tắc báo cáo

- **Location:** `prd.md` định nghĩa “Doanh thu ghi nhận”, FR-30–FR-31, SM-3 và NFR-6.
- **Trigger condition:** Lượt khám ngày A được hủy/điều chỉnh/hoàn tiền ngày B hoặc backdate ngày khám.
- **Gap:** SM-3 yêu cầu doanh thu ngày khớp các lượt khám “đã chốt và điều chỉnh trong cùng ngày”, nhưng không nói adjustment restate ngày A hay ghi delta ngày B. Chỉ định timezone không giải quyết business date, posted_at và service date. Không có khóa kỳ/ngăn backdate.
- **Guard snippet:** Sổ doanh thu cần immutable posting với `effective/service date`, `posted_at`, `source version` và policy báo cáo: delta vào ngày post hoặc restatement có audit. Chọn một policy và áp dụng cho dashboard, export và migration history.
- **Potential consequence:** Hai báo cáo cùng khoảng ngày cho tổng khác nhau và đối soát lịch sử Cutover thất bại.

### DR-17 — Phạm vi “thay hoàn toàn AppSheet” chưa có feature/data parity inventory

- **Location:** `prd.md` mục 0–1, FR-35–FR-38, điều kiện Cutover; `thclinic.md` toàn bộ mục 3–4; kế hoạch tồn kho các giai đoạn 0–6.
- **Trigger condition:** Chuẩn bị tắt AppSheet sau khi các FR được đánh dấu nghiệm thu.
- **Gap:** Chưa có inventory chính thức của mọi view, action, formula, Bot, report template, Config behavior, scheduled job và file path hiện có; FR-35 dùng “dữ liệu liên quan” thay vì danh sách entity/field. Vì vậy có thể đạt FR-1–FR-38 nhưng vẫn thiếu một thao tác AppSheet mà bác sĩ đang dùng. Waiver ở điều kiện Cutover còn cho phép bỏ FR mà không bắt buộc giải pháp vận hành thay thế.
- **Guard snippet:** Tạo AppSheet parity matrix có từng bảng/cột/formula/view/action/Bot/template/file/report, quyết định `migrate/replace/archive/retire`, owner và acceptance evidence. Mọi waiver phải ghi workflow thay thế và xác nhận không còn write dependency.
- **Potential consequence:** AppSheet bị đóng băng rồi mới phát hiện một workflow production không tồn tại trên Web.

### DR-18 — Tiêu chí pilot không chứng minh được readiness cho một cutover không ghi kép

- **Location:** `prd.md` Release A–C và điều kiện Cutover 6; SM-C2.
- **Trigger condition:** Năm ngày chạy thử trên môi trường gần production thành công nhưng chưa dùng dữ liệu và đường vận hành production thực.
- **Gap:** PRD cấm ghi kép kéo dài, hợp lý, nhưng không định nghĩa shadow-read/reconciliation hoặc dress rehearsal nào kiểm chứng migration, file, PDF, barcode, FEFO và hiệu năng trên bản sao production. “Không có lỗi P0/P1” cũng dùng phân loại chưa được định nghĩa trong PRD.
- **Guard snippet:** Định nghĩa rehearsal bằng sanitized/full-copy snapshot, scripted day-in-the-life và cutover dry-run; quy định defect taxonomy, exit criteria, reconciliation tolerance bằng 0 cho money/stock và evidence owner. Cho phép shadow comparison read-only, không phải dual write.
- **Potential consequence:** Cutover là lần đầu toàn bộ pipeline chạy cùng nhau với dữ liệu thật.

## Các quyết định bắt buộc trước khi baseline PRD

1. Mô hình trạng thái chính thức cho Visit, Prescription, Fulfillment và Adjustment Case, gồm partial/pending/failure/cancel/retry.
2. Thời điểm thay đổi doanh thu, tiền phải thu/thực thu và tồn kho khi edit toa đã phát.
3. Policy hủy khi thuốc không được trả hoặc không đủ điều kiện nhập lại.
4. Contract dùng chung cho idempotency và compensating command.
5. Cutover protocol có watermark, disable Bots, asset migration, point-of-no-return và chiến lược forward-fix/rollback.
6. AppSheet parity matrix và acceptance evidence để chứng minh thay thế hoàn toàn.

## Kết luận

PRD có nền tảng domain tốt nhưng chưa đủ kín để các nhóm UX, architecture và engineering tự suy ra cùng một hệ thống. Nếu triển khai ngay, phần “happy path” chốt → phát sẽ tương đối rõ, còn các nhánh edit sau phát, hoàn không đủ điều kiện, correction đồng thời và rollback Cutover sẽ buộc team tự đặt luật trong lúc code. Những luật này phải được nâng lên thành product contract trước khi chia epics cuối cùng.
