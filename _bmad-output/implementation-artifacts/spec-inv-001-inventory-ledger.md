---
title: 'INV-001 Inventory Ledger'
type: 'feature'
created: '2026-09-18'
status: 'done'
route: 'dispatch'
review_loop_iteration: 1
baseline_commit: '43bc1900d264fc41f525dd38d3887ac167c09bf0'
context:
  - '{project-root}/_bmad-output/specs/spec-inv-001-inventory-ledger/SPEC.md'
  - '{project-root}/_bmad-output/specs/spec-inv-001-inventory-ledger/domain-rules.md'
  - '{project-root}/_bmad-output/planning-artifacts/architecture/architecture-inv-001-inventory-ledger/ARCHITECTURE-SPINE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** TH Clinic chưa có lõi Web/SQL đáng tin cậy để ghi lịch sử nhập/xuất và duy trì tồn kho. Nếu ledger và số dư được cập nhật qua các đường khác nhau, retry hoặc concurrent write có thể tạo tồn sai và mất khả năng kiểm toán.

**Approach:** Khởi tạo một Next.js modular monolith tối thiểu, định nghĩa mô hình PostgreSQL cho thuốc, vị trí, lô, ledger và số dư, rồi cung cấp một command/API duy nhất `postLedgerEntry`. Command validation, idempotency và cập nhật số dư chạy atomically trong transaction `Serializable`, có test tích hợp trên PostgreSQL thật.

## Boundaries & Constraints

**Always:** AppSheet/Google Sheets tiếp tục là production source of truth. Ledger là append-only. Mọi biến động tồn đi qua `postLedgerEntry`; ledger và stock cùng commit hoặc rollback. Stock không âm; lô phải thuộc đúng thuốc. Retry cùng idempotency key và payload trả kết quả cũ; cùng key khác payload trả conflict. Database phải có constraint bảo vệ invariant khi adapter bị bypass.

**Never:** Không kết nối hoặc ghi production, không dual-write AppSheet, không làm authentication hoàn chỉnh, UI, receiving session, barcode/QR, FEFO, kê toa hay PDF. Không tạo update/delete API cho ledger. Không dùng SQLite thay PostgreSQL cho acceptance test.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Nhập mới | `NHAP +100`, stock chưa có | Tạo ledger và stock `100` | Trả `201` |
| Xuất hợp lệ | Stock `100`, `XUAT -30` | Tạo ledger và stock `70` | Trả `201` |
| Xuất quá tồn | Stock `70`, `XUAT -71` | Không tạo ledger, stock vẫn `70` | `INSUFFICIENT_STOCK`, HTTP `409` |
| Retry giống nhau | Cùng key và payload gửi hai lần | Một ledger, một biến động; lần sau trả ledger cũ | Trả `200`, `replayed: true` |
| Key bị tái sử dụng | Cùng key, payload khác | Không đổi dữ liệu | `IDEMPOTENCY_CONFLICT`, HTTP `409` |
| Delta sai | `NHAP <= 0`, `XUAT >= 0` hoặc `0` | Không đổi dữ liệu | `VALIDATION_ERROR`, HTTP `400` |
| Lô sai thuốc | `lot.medicineId` khác request | Không đổi dữ liệu | `VALIDATION_ERROR`, HTTP `400` |

</frozen-after-approval>

## Code Map

- `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts` — toolchain ESM, scripts build/lint/test và Prisma generate; Node engine chỉ nhận dòng 24.
- `docker-compose.yml`, `.env.example`, `.env.test.example` — PostgreSQL 18 development và test là hai database/service riêng; test URL phải fail closed nếu không trỏ tới database local tên `thclinic_test`.
- `prisma/schema.prisma`, `prisma.config.ts`, `prisma/migrations/` — nguồn schema và constraint; migration chỉ áp dụng database development.
- `src/server/db/prisma.ts` — nơi duy nhất khởi tạo và giữ singleton Prisma 7 với `@prisma/adapter-pg` trong mọi runtime long-lived.
- `src/server/inventory/domain/ledger-command.ts` — Zod schema, canonical fingerprint và domain errors; không import Prisma.
- `src/server/inventory/application/post-ledger-entry.ts` — mutation path duy nhất và retry hữu hạn cho conflict Prisma/SQLSTATE serialization.
- `src/server/inventory/adapters/prisma-inventory-repository.ts` — transaction `Serializable`, idempotency, referential checks và atomic stock mutation.
- `src/app/api/inventory/ledger/route.ts` — composition root/HTTP boundary; fail closed ở production, parse JSON riêng khỏi transaction, map domain errors, trả explicit public DTO và không chứa business rule.
- `tests/inventory/post-ledger-entry.integration.test.ts` — acceptance matrix, concurrent same-key/successful writes, malformed JSON và persisted ledger fields trên PostgreSQL test thật.
- `tests/inventory/database-constraints.integration.test.ts` — bypass application để chứng minh CHECK, composite FK và unique constraints thật sự chặn dữ liệu sai.
- Không sửa `thclinic.md`, `TH_Clinic_KeHoach_TrienKhai_TonKho.md` hoặc frozen intent sau approval.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, TypeScript/Next/Vitest config, `.nvmrc` — khởi tạo app tối thiểu với Node 24 target và dependency đã pin.
- [x] `docker-compose.yml`, `.env.example`, `.env.test.example`, `prisma.config.ts` — tách PostgreSQL development/test, có lệnh khởi động rõ ràng và safety guard trước mọi destructive test reset.
- [x] `prisma/schema.prisma`, `prisma/migrations/*` — tạo 5 model lõi, enum, foreign key, unique và CHECK constraints cho invariant tồn kho.
- [x] `src/server/db/prisma.ts` — tạo singleton PrismaPg/PrismaClient ESM-safe cho cả development và production mode.
- [x] `src/server/inventory/domain/ledger-command.ts` — validate command, normalize UUID và SHA-256 fingerprint có thứ tự field cố định.
- [x] `src/server/inventory/application/post-ledger-entry.ts` và adapter — triển khai single mutation path, idempotency, transaction Serializable và retry tối đa ba lần.
- [x] `src/app/api/inventory/ledger/route.ts` — expose POST development API, fail closed ở production, error envelope ổn định và không lộ `requestHash`/database detail.
- [x] Integration tests — kiểm tra toàn bộ I/O matrix, concurrent idempotency/update, malformed JSON, persisted ledger fields và trực tiếp exercise database constraints trên dedicated test database.
- [x] `README.md` — ghi chính xác setup, migrate, test và giới hạn development-only.

**Acceptance Criteria:**
- Given database sạch, when chạy migration và test suite, then mọi schema constraint và integration test đều pass.
- Given hai request đồng thời có thể tranh chấp cùng stock key, when transaction conflict xảy ra, then retry hữu hạn không làm mất update hoặc cho tồn âm.
- Given project ở nhánh feature, when chạy lint, typecheck, test và production build, then tất cả command kết thúc thành công.
- Given Node 24.11+ thực tế, when chạy verification suite, then các command được hỗ trợ trên đúng runtime đã khai báo.
- Given không có authentication production, when đọc README và route code, then development-only boundary và rủi ro `performedBy` được nêu rõ.

## Implementation Notes

- Reality-check toolchain: TypeScript 7.0.2 làm `eslint-config-next` dừng vì `typescript-eslint` chưa hỗ trợ; pin TypeScript 6.0.3 để giữ lint hoạt động.
- Pin ESLint 9.39.5 vì các plugin của `eslint-config-next` 16.3.5 chưa khai báo hỗ trợ ESLint 10.
- PostgreSQL 18 yêu cầu volume mount tại `/var/lib/postgresql`; mount cũ `/var/lib/postgresql/data` làm container dừng trước khi khởi tạo database.
- Prisma 7 với `@prisma/adapter-pg` bọc SQLSTATE `40001` thành `P2010` với `TransactionWriteConflict`; retry nhận diện cả dạng này bên cạnh `P2034`/`P2002` và vẫn giới hạn ba lần.
- `npm audit` báo 4 cảnh báo high nằm trong Prisma tooling transitives (`deepmerge-ts`, `mysql2`). Runtime của slice dùng PostgreSQL, không dùng MySQL và không merge cấu hình từ input không tin cậy; không áp dụng downgrade Prisma 6 được npm đề xuất vì trái stack đã phê duyệt.
- Engine và typings khóa ở Node 24 (`>=24.11 <25`, `@types/node` 24.13.5); toàn bộ lint, typecheck, test và build đã pass bằng binary Node 24.11.0 tạm qua `npx`.
- PostgreSQL test tách riêng thành `thclinic_test` trên cổng 5434; guard kiểm tra protocol, local host và tên database trước migration lẫn destructive reset.

## Spec Change Log

- Iteration 1 — Review phát hiện test reset dùng chung `DATABASE_URL` và AD-1 mô tả dependency direction không chừa composition root. Spec được sửa để bắt buộc PostgreSQL test riêng có destructive-reset guard, mở rộng test evidence cho DB constraints/concurrency, và xác định route là composition root hợp lệ nhưng phải fail closed ở production. Known-bad state cần tránh: test có thể xóa dữ liệu dev/prod; route serialize raw Prisma record; pool bị tạo lại; coverage xanh dù constraint hoặc same-key race hỏng. KEEP: transaction Serializable, single mutation path, idempotency fingerprint, conditional nonnegative update, stable domain errors, PostgreSQL 18 migration và toàn bộ test matrix đã pass trước review.

## Review Triage Log

| ID | Verdict | Evidence / route |
| --- | --- | --- |
| B1 | medium | `getPrismaClient` chỉ cache ngoài production nên production mode tạo pool mới mỗi request; đưa vào vòng re-derive. |
| B2 | high | `npm test` dùng `DATABASE_URL` và `resetDatabase` xóa toàn bộ 5 bảng; bad_spec: thiếu test database riêng và safety guard. |
| B3 | high | Route không chặn production dù frozen boundary chỉ cho development; patch bằng fail-closed environment gate. |
| B4 | false | AD-6 chỉ yêu cầu không có update/delete API hoặc repository method; spec không yêu cầu trigger/permission DB cho ledger immutability. |
| B5 | low | Direct SQL cùng DB role có thể sửa stock, nhưng application không có đường gọi đó; DB-only enforcement cần redesign phức tạp và không phải invariant AD-7 đã cam kết, reject. |
| B6 | maybe-false | Model có `active` nhưng frozen intent không định nghĩa inactive location có cấm mutation hay không; defer để quyết định nghiệp vụ sau. |
| B7 | low | `SyntaxError` từ downstream có thể bị map nhầm 400; fix trực tiếp bằng tách JSON parse khỏi transaction. |
| B8 | medium | Test idempotency hiện tuần tự, chưa chứng minh race cùng key; thêm concurrent same-key test. |
| B9 | medium | Test concurrent chỉ có một withdrawal thành công, chưa chứng minh hai mutation hợp lệ cùng commit không lost update; thêm test. |
| B10 | false | Test concurrent withdrawal trên PostgreSQL 18 thực tế đã phát sinh `P2010/40001` trước khi matcher được sửa, nên wrapped serialization retry đang được exercise; P2002 sẽ được phủ bởi same-key race. |
| B11 | medium | Các case hiện bị application chặn trước DB, nên CHECK/FK/unique có thể mất mà suite vẫn xanh; thêm direct constraint tests. |
| B12 | medium | Test chỉ đếm ledger, chưa assert toàn bộ field CAP-1; thêm persisted-record assertions. |
| B13 | low | INTEGER chỉ overflow khi tồn vượt 2.147 tỷ đơn vị; outcome có thật nhưng không thực tế với clinic và fix cần quyết định kiểu dữ liệu/error mới, reject trong slice này. |
| B14 | medium | Verification chạy Node 26 trong khi supported engine là Node 24; cần chạy suite trên Node 24 thật. |
| E1 | high | Cùng lỗi B3: production endpoint unauthenticated vẫn hoạt động; patch fail-closed. |
| E2 | maybe-false | Cùng khoảng trống nghiệp vụ B6 về inactive location; defer. |
| E3 | low | Cùng overflow B13; xác suất vận hành không đáng kể và fix không còn là direct correction, reject. |
| E4 | medium | Zod UUID giữ nguyên casing nên fingerprint của UUID tương đương có thể khác; canonicalize UUID trước hash. |
| E5 | medium | Cùng lỗi B1: production mode không giữ singleton; sửa trong re-derive. |
| E6 | high | Cùng lỗi B2: test có thể xóa database không dành cho test; bad_spec. |
| E7 | medium | Claim singleton sai trong production mode; cùng lỗi B1. |
| E8 | low | Matrix ghi `XUAT >= 0`, nhưng table test thiếu riêng `XUAT 0`; thêm case trực tiếp. |
| E9 | high | README cảnh báo nhưng route không enforce development-only; cùng lỗi B3. |
| E10 | medium | Prisma record có `requestHash` dù `LedgerRecord` không khai báo; structural typing không strip field và route serialize raw object; trả explicit DTO. |
| V1 | medium | Pre-verified: không test trực tiếp CHECK/FK/unique constraints; patch test bypass application. |
| V2 | medium | Pre-verified: không test concurrent same idempotency key; patch race test. |
| V3 | low | Pre-verified: helper luôn JSON.stringify nên malformed JSON branch chưa được test; patch raw-body test. |
| V4 | medium | Pre-verified: không có Node 24 execution/CI evidence; chạy suite trong Node 24 environment. |
| VO1 | medium | Đã xác minh raw Prisma object làm lộ `requestHash`; cùng lỗi E10. |
| VO2 | medium | Route import DB, adapter và domain trực tiếp, trái AD-1; bad_spec: Code Map thiếu composition root rõ ràng. |

Review iteration 2: cả ba reviewer phụ được khởi chạy nhưng đều dừng với lỗi workspace hết credit; không có finding mới để triage. Diff và acceptance đã được kiểm tra thủ công sau re-derive, với 20/20 integration test và full Node 24.11 verification pass.

## Verification

**Commands:**
- `docker compose up -d db db-test` — PostgreSQL development và test healthcheck chuyển healthy.
- `npm run db:deploy` — migration development áp dụng thành công.
- `npm run db:generate` — Prisma Client sinh thành công.
- `npm run lint` — không có lỗi lint.
- `npm run typecheck` — TypeScript không có lỗi.
- `npm test` — 20/20 test trong 2 file pass trên PostgreSQL 18 test database riêng.
- `npm run build` — Next.js production build thành công.
- `npx --yes --package=node@24.11.0 --call 'npm run lint'` — pass trên Node 24.11.0.
- `npx --yes --package=node@24.11.0 --call 'npm run typecheck'` — pass trên Node 24.11.0.
- `npx --yes --package=node@24.11.0 --call 'npm test'` — 20/20 pass trên Node 24.11.0 và PostgreSQL 18.
- `npx --yes --package=node@24.11.0 --call 'npm run build'` — pass trên Node 24.11.0.
- `node --env-file=.env scripts/assert-test-database.mjs` — fail như thiết kế, chặn URL database development trước destructive test.
