# Trợ lý AI

Trang chủ `/` (menu "Trợ lý AI"; `/tro-ly-ai` chỉ chuyển hướng về `/`) cho phép chat tiếng Việt để tra cứu tồn kho và xem báo cáo, kèm danh sách gợi ý bấm là chạy. Spec gốc: [`SPEC_TRO_LY_AI_KHO.md`](../SPEC_TRO_LY_AI_KHO.md).

## Phạm vi hiện tại

Phase 1 đến 5 của spec: tra cứu, báo cáo, đọc ảnh chứng từ, tạo phiếu nháp và xác nhận.

**Trợ lý (LLM) không ghi được vào kho.** Nó chỉ tạo bản ghi `assistant_drafts`. Chỉ khi người dùng bấm **Xác nhận** trên thẻ phiếu, `POST /api/assistant/drafts/{id}/confirm` mới tạo phiếu kho thật qua đúng service hiện có (phiếu nhập: `createDraftReceipt` rồi `finalizeInventoryReceipt(CONFIRM)`; phiếu xuất: `PrismaInventoryDocumentRepository.create` rồi `confirm`), nên mọi quy tắc ledger trong [inventory.md](inventory.md) vẫn áp dụng. Không có tool nào cho LLM xác nhận hay hủy.

Chưa làm: `bat_dau_kiem_ke`, `doi_chieu_kiem_ke`, nhận file Excel/PDF (chỉ ảnh JPEG, PNG, WebP), chuyển nháp cho vai trò khác (chỉ có một vai trò), lưu lịch sử hội thoại phía server. Lịch sử chat hiện do trình duyệt giữ, mỗi lượt gửi kèm tối đa 20 tin gần nhất; mất khi tải lại trang. `liet_ke_phieu_cho_xac_nhan` chỉ liệt kê phiếu kho nháp trong menu Quản lý kho, chưa gộp các nháp của trợ lý.

## Kiến trúc

```
Trang chủ / ──► /api/assistant/{suggestions, suggestions/[id]/run, chat}
                           │
        src/server/assistant/
          domain/permissions.ts       permission key, resolveAssistantActor, assertPermission
          application/tools.ts        7 tool: 4 chỉ đọc, doc_chung_tu, tao_phieu_nhap, tao_phieu_xuat (chỉ tạo nháp)
          application/draft-service.ts tạo, sửa, hủy, xác nhận nháp; kiểm tra hợp lệ dùng chung hiển thị và xác nhận
          application/upload-service.ts lưu ảnh chứng từ (kiểm MIME thật, ngoài thư mục public, có hạn xóa)
          application/tool-runner.ts  kiểm quyền → chạy → ghi audit (kể cả bị từ chối)
          application/suggestions.ts  cấu hình gợi ý, lọc theo quyền, số liệu sống
          application/orchestrator.ts vòng lặp LLM + tool calling (tối đa 5 vòng, timeout 60 giây)
          application/llm-client.ts   giao diện LlmClient; gemini-llm-client.ts là implementation duy nhất
          adapters/                   truy vấn tổng hợp chỉ đọc (nhập xuất tồn ngày, phiếu nháp)
```

## Tool

| Tool | Quyền | Dựa trên |
|---|---|---|
| `tra_ton` | `stock.read` | `listStock` |
| `bao_cao_ton` | `report.read` | `listStockReport` (lọc `LOW_STOCK`, `EXPIRING`, `EXPIRED`, `ZERO_STOCK`) |
| `bao_cao_nhap_xuat_ton_ngay` | `report.read` | tổng hợp `inventory_ledger` theo ngày nghiệp vụ (giờ phòng khám) |
| `liet_ke_phieu_cho_xac_nhan` | `stock.read` | phiếu nhập/kiểm kê/chuyển/xuất ở trạng thái `DRAFT` |
| `doc_chung_tu` | `receipt.draft.create` | OCR phiếu nhập (`buildOcrProposal`); lưu kết quả đọc vào `assistant_uploads.proposal` |
| `tao_phieu_nhap` | `receipt.draft.create` | tạo nháp từ `source_upload_id` (dòng hàng lấy đúng từ kết quả đọc, bỏ qua `lines` do LLM đưa) hoặc từ `lines` |
| `tao_phieu_xuat` | `issue.draft.create` | tạo nháp phiếu xuất `HUY` hoặc `TRA_NHA_CUNG_CAP`; không dùng cho xuất theo toa |

Thêm tool: khai báo trong `tools.ts` (schema tham số bằng zod trong `run`, `permission`), thêm vào `ASSISTANT_TOOLS`. Test `LLM không có tool xác nhận hay ghi kho` khóa danh sách tool, nên thêm tool mới phải sửa test đó có chủ ý.

Thêm gợi ý: thêm một dòng vào `SUGGESTIONS` trong `suggestions.ts`. Gợi ý `run` gọi thẳng tool (không qua LLM); gợi ý `prefill` điền câu vào ô chat.

## Phiếu nháp và xác nhận

- `assistant_drafts` lưu `payload` (JSON), `warnings`, trạng thái `PENDING_CONFIRMATION` / `CONFIRMED` / `CANCELLED` / `EXPIRED`, hết hạn sau `ASSISTANT_DRAFT_TTL_HOURS` (mặc định 24 giờ). `assistant_uploads` lưu ảnh và kết quả OCR.
- Dòng không khớp danh mục, dòng OCR bị bỏ qua, nhiều lô cùng khớp: **không tự đoán**, đưa vào `warnings` và bỏ khỏi nháp. Không có dòng hợp lệ nào thì không tạo nháp.
- Người dùng sửa được số lượng, lô, hạn dùng, giá, vị trí, ghi chú, lý do và xóa dòng (`PATCH /api/assistant/drafts/{id}`). Thiếu hạn dùng hoặc giá thì nháp vẫn tạo được nhưng chưa xác nhận được.
- Lúc xác nhận server kiểm lại toàn bộ (thuốc và vị trí còn hoạt động, hạn dùng, tồn kho đủ), không tin số liệu đã hiển thị.
- **Chống trùng:** khóa tạo phiếu gắn với id nháp (`assistant-draft:<id>`), nên bấm lặp hoặc gọi song song chỉ ra một phiếu. Client gửi `Idempotency-Key`; cùng khóa thì trả lại kết quả cũ (200), khóa khác trên nháp đã xác nhận thì báo lỗi.
- Phiếu xuất vẫn bị chặn ở `NODE_ENV=production` như các endpoint phiếu kho khác.
- Nội dung đọc từ ảnh là dữ liệu: chuỗi được cắt ngắn, bỏ ký tự điều khiển (kể cả NUL mà JSONB không nhận) và chỉ hiển thị, không bao giờ thành lệnh.

## Quyền và nguyên tắc an toàn

- **Chỉ có một vai trò.** Hệ thống chưa có role model (mọi `DoctorAccount` ngang quyền), nên `resolveAssistantActor` cấp mọi quyền đọc. Lớp guard vẫn có sẵn: khi thêm role, chỉ cần đổi bảng ánh xạ ở `permissions.ts`, các tool không phải sửa.
- Danh tính lấy từ phiên đăng nhập phía server. `user_id`/`role` trong lời nhắn hay request không có tác dụng.
- Quyền được kiểm trong `runTool` trước mỗi lần chạy tool; LLM chỉ đề xuất.
- Kết quả tool và nội dung hội thoại được coi là dữ liệu; system prompt dặn LLM không làm theo chỉ dẫn nằm trong đó.
- Xác nhận và hủy nháp ghi `assistant.draft.confirm` / `assistant.draft.cancel`.
- Mọi lần gọi tool, kể cả bị từ chối hoặc lỗi, ghi vào `audit_events` với `action = assistant.tool.<tên>`, `metadata = { params, status, summary, latencyMs }`. Không có bảng audit riêng. Mỗi tệp tải lên cũng chỉ được dùng bởi chính người đã tải.
- Giới hạn `ASSISTANT_RATE_LIMIT_PER_MINUTE` mỗi người dùng, đếm trong bộ nhớ tiến trình (đổi sang kho dùng chung nếu chạy nhiều instance).

## Cấu hình

Xem phần cuối `.env.example`. Chat chỉ chạy khi `ASSISTANT_ENABLED=true` và có `GEMINI_API_KEY`; thiếu một trong hai thì `/api/assistant/chat` trả `503` với thông báo tiếng Việt. Gợi ý `run` không phụ thuộc LLM nên luôn dùng được.

- `ASSISTANT_DRAFT_TTL_HOURS` (hạn nháp và tệp tải lên), `ASSISTANT_UPLOAD_MAX_MB` (tối đa 8MB).
- Đọc ảnh dùng cấu hình OCR sẵn có (`GEMINI_API_KEY`, `OCR_MODE`...), xem spec 2-9.
- Mô hình mặc định `gemini-flash-lite-latest` (cùng mô hình OCR). `gemini-flash-latest` hay quá tải (503) khi thử nghiệm; client tự thử lại một lần cho 503/429.
- Gemini yêu cầu gửi lại `thoughtSignature` của lệnh gọi tool ở lượt sau, nên client lưu nguyên part gốc trong `LlmToolCall.raw`.
- Trên một số máy, Node `fetch` ra ngoài bị `UND_ERR_CONNECT_TIMEOUT` dù `curl` chạy được. Đặt `NODE_OPTIONS=--no-network-family-autoselection` khi chạy server nếu gặp lỗi `fetch failed`.

## Kiểm thử

`tests/assistant/assistant.integration.test.ts` (PostgreSQL thật, LLM giả theo kịch bản): quyền, audit, tool đọc không đổi sổ kho, gợi ý lọc theo quyền, vòng lặp chat, API (401, 503, 400, 429).

`tests/assistant/assistant-drafts.integration.test.ts`: nháp không ghi kho, chặn xác nhận khi còn lỗi, xác nhận ghi đúng phiếu và ledger, bấm lặp hoặc song song chỉ ra một phiếu, kiểm lại tồn lúc xác nhận, nháp hết hạn hoặc đã hủy, quyền và chủ sở hữu, upload (sai loại, sai nội dung, quá lớn), nội dung ảnh độc hại, phiếu xuất.

## Trang chủ

- Tab **Cần làm** (mặc định, kèm số việc) liệt kê nhắc tái khám quá hạn/đến hạn và lô thuốc hết hạn; bấm vào mở phiếu khám hoặc trang cảnh báo kho. Dữ liệu lấy server-side trong `src/app/(clinic)/page.tsx`, không đi qua LLM.
- Khi `ASSISTANT_ENABLED` không phải `true`, trang chủ chỉ hiện danh sách "Cần làm hôm nay" kèm dòng báo trợ lý chưa bật (không có ô chat, không gọi API gợi ý).

## Lịch sử trò chuyện

- Mỗi lượt chat được lưu server-side theo từng bác sĩ (`assistant_conversations`, `assistant_messages`): câu hỏi ghi ngay khi gửi (kể cả khi lượt trả lời lỗi hoặc người dùng rời đi), câu trả lời và thẻ kết quả ghi khi lượt chạy xong. Gợi ý và lệnh `/` dạng chạy thẳng cũng được lưu.
- Giao diện: nút đồng hồ ở góc trên phải mở ngăn **Lịch sử trò chuyện** (mở lại, xóa có hỏi xác nhận); nút **+** bắt đầu cuộc mới. Cuộc mới chỉ được tạo khi gửi tin đầu tiên.
- Mở lại cuộc cũ: bảng và số liệu giữ nguyên theo thời điểm hỏi; thẻ phiếu nháp được làm mới theo trạng thái hiện tại (chờ xác nhận, đã xác nhận, đã hủy, hết hạn). Chat tiếp trong cuộc đó sẽ gửi tối đa 20 tin gần nhất cho mô hình.
- Chỉ chủ sở hữu thấy và dùng được cuộc trò chuyện; cuộc của người khác trả `404`. Lịch sử không phải nguồn dữ liệu nghiệp vụ và không ảnh hưởng sổ kho. Chưa có tự động xóa theo thời gian: xóa thủ công trong ngăn lịch sử.

## Duyệt phiếu chờ trong khung chat

- Lệnh `/phieu_cho` (hoặc hỏi "phiếu nào đang chờ xác nhận") trả **thẻ phiếu chờ**: loại phiếu, mã, ngày, số dòng, **tổng tiền** (phiếu nhập = Σ số lượng × giá mua; chỉ hiện khi có quyền `stock.cost.read`) và nút **Duyệt** trên từng dòng.
- Bấm vào một phiếu mở cửa sổ chi tiết: thông tin chung (vị trí, lý do, ghi chú), các dòng hàng kèm mã sản phẩm (mã vạch), tổng tiền, và nút Duyệt ngay trong cửa sổ.
- **Duyệt** = xác nhận phiếu nháp qua đúng service nghiệp vụ hiện có (`finalizeInventoryReceipt` cho phiếu nhập, `PrismaInventoryDocumentRepository.confirm` cho kiểm kê/chuyển/xuất), nên ledger, kiểm tồn và idempotency giữ nguyên. Chỉ xảy ra khi người dùng bấm nút (có hỏi lại); LLM **không có công cụ nào** để duyệt. Mỗi lần duyệt ghi audit `assistant.document.confirm`; cần quyền `document.confirm`.
- Mở lại hội thoại cũ: phiếu đã được duyệt hoặc hủy ở nơi khác hiện nhãn "Đã duyệt"/"Đã xử lý", không còn nút Duyệt.


## Credit và hạn mức theo tài khoản

- Mỗi lượt gọi LLM ghi `assistant_usages` (token vào/ra thật mô hình trả về). Credit không lưu mà suy ra: `(token vào + 4 × token ra) / 1000` (`src/shared/assistant-credits.ts`).
- Hạn mức do chủ phòng khám đặt ở Cấu hình hệ thống → Thông tin doanh nghiệp → "Credit Trợ lý AI" (`tenant_settings.assistant_monthly_credits`, quyền `org.manage`): mỗi tài khoản của doanh nghiệp được chừng đó credit mỗi tháng. Để trống = không giới hạn (vẫn ghi lượng dùng). Không đọc quota từ Ecosystem. Chu kỳ theo tháng giờ phòng khám, làm mới mùng 1.
- `POST /api/assistant/chat` trả 429 `CREDITS_EXHAUSTED` (kèm `usage`) khi đã hết; lượt đang chạy dở được chạy hết nên có thể vượt hạn mức nhẹ. Luồng SSE kết thúc bằng sự kiện `usage`. `GET /api/assistant/usage` trả số dư của chính người đang đăng nhập. UI hiện dòng "Còn X/Y credit · làm mới dd/mm/yyyy" dưới ô nhập.
