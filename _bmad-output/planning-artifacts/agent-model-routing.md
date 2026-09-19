# TH Clinic — Agent Model Routing

Updated: 2026-09-19

Mục tiêu là dùng model mạnh ở điểm có rủi ro quyết định, dùng model nhanh ở việc đọc, kiểm tra lặp lại và tạo artifact cơ học. Đây là routing khuyến nghị cho Antigravity; nếu model không có trong plan hiện tại, dùng fallback ở cùng hàng.

## Routing theo role và bước BMAD

| Role / bước | Công việc | Model mặc định | Fallback | Lý do |
|---|---|---|---|---|
| Orchestrator | Đọc trạng thái, chia phạm vi, hợp nhất output | Gemini Flash Medium | Gemini Pro | Context routing, không cần suy luận sâu |
| PM — `bmad-prd` | Elicit, cập nhật FR/NFR, triage open items | Gemini Flash Medium | Sonnet Thinking khi có xung đột scope | PRD đã có nguồn; chỉ nâng model ở quyết định sản phẩm |
| BA — `bmad-agent-analyst` | Traceability, parity AppSheet, acceptance criteria | Gemini Flash Medium | Gemini Pro | Nhiều việc đối chiếu có cấu trúc |
| UX chính — `bmad-ux` | Tổng hợp DESIGN/EXPERIENCE và key flows | Claude Sonnet Thinking | Gemini Pro High | Cần cân bằng hành vi, accessibility và visual contract |
| UX reviewer | Coverage, state, component, accessibility | Gemini Flash Medium | Gemini Pro | Review độc lập, bounded theo checklist |
| Architect — `bmad-architecture` | Boundary, state, transaction, deployment contract | Gemini Pro High | Claude Sonnet Thinking | Điểm có nguy cơ tạo divergence giữa nhiều module |
| Architect reviewer | Lint, adversarial seams, technology reality-check | Gemini Flash Medium | Gemini Pro | Chạy checklist và đối chiếu code/docs |
| Epic/story planner — `bmad-create-epics-and-stories` | FR coverage, dependency, AC | Gemini Flash Medium | Gemini Pro | Nội dung đã có PRD/UX/architecture làm nguồn |
| Sprint planner — `bmad-sprint-planning` | PASS/CONCERNS/FAIL, tạo sprint status | Gemini Flash Medium | Gemini Pro | Chủ yếu là kiểm tra readiness và sắp thứ tự |
| Dev — `bmad-build` | UI, CRUD, adapter, test thông thường | Gemini Flash Medium | Sonnet Thinking cho slice lớn | Tiết kiệm token ở code lặp |
| Dev — inventory/clinical transaction | FEFO, ledger, idempotency, versioning | Claude Sonnet Thinking | Gemini Pro High | Sai logic có thể sai tồn/doanh thu |
| QA — `bmad-qa-generate-e2e-tests` | Sinh test API/E2E từ AC | Gemini Flash Medium | Gemini Pro | Test được dẫn bởi acceptance criteria |
| Code reviewer — `bmad-code-review` | Review diff độc lập | Gemini Flash Medium | Sonnet Thinking khi có finding nghiêm trọng | Reviewer rẻ; adjudication mới cần model mạnh |
| Migration/cutover reviewer | Checksum, source-of-truth, rollback, parity | Gemini Pro High | Claude Sonnet Thinking | Rủi ro mất dữ liệu và không thể quay lại |

## Quy tắc chạy

1. Không dùng Opus/Sol mặc định. Chỉ nâng lên model cấp cao khi có mâu thuẫn unresolved, transaction/migration risk hoặc reviewer findings trái nhau.
2. Với một bước có nhiều lens, dùng Flash cho các reviewer độc lập; dùng một lần Pro/Sonnet để tổng hợp, không dùng model mạnh cho từng lens.
3. Không đổi model giữa lúc một lượt agent đang chạy; đổi trước lượt tiếp theo.
4. Nếu model selector không hỗ trợ model routing riêng cho từng role, giữ một model cho lượt orchestrator và ghi role trong prompt; chất lượng vẫn được kiểm soát bằng artifact, checklist và review gate.
5. Sau mỗi role, chỉ truyền summary + đường dẫn artifact cho role kế tiếp; không nhồi lại toàn bộ tài liệu nếu agent có thể đọc file trực tiếp.
6. Model routing không được thay thế human gate cho quyết định nghiệp vụ, owner sign-off template, parity audit hoặc Cutover.

## Mapping pipeline hiện tại

`PRD (Flash → reviewer Flash)` → `UX (Sonnet chính → reviewer Flash)` → `Architecture (Pro High → reviewer Flash)` → `Epics/Stories (Flash)` → `Sprint Planning (Flash)` → `Build (Flash; Sonnet cho inventory/clinical)` → `QA/Code Review (Flash; escalate khi cần)`.

Tên model là cấu hình vận hành, không phải contract sản phẩm. Trước mỗi chu kỳ cần kiểm tra model catalog/plan hiện tại của Antigravity; nếu không có model được chỉ định, dùng fallback và ghi lại trong handoff.
