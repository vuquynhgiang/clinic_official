ACCEPTANCE AUDITOR REVIEW PROMPT
Review the unified diff below against _bmad-output/implementation-artifacts/spec-2-1-form-layout-barcode.md. Check acceptance criteria and constraints. Return Markdown findings only with evidence.
diff --git a/AGENTS.md b/AGENTS.md
index d58c2da..31433fe 100644
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -1,5 +1,5 @@
 <!-- bmad:context -->
-<!-- Verified 2026-09-19 against b55c8a7. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->
+<!-- Verified 2026-09-20 against 2db24ae. Managed by bmad-project-context; edits inside this block are replaced on refresh. -->
 
 ## TH Clinic
 
@@ -35,7 +35,15 @@ Hệ thống quản lý phòng khám đang chuyển dần từ AppSheet/Google S
 - Mỗi lần đóng phiên nhập kho phải idempotent, không được phát sinh ledger trùng khi retry.
 - Chọn lô xuất kho theo FEFO và kiểm tra đủ tồn tại vị trí trước khi ghi ledger.
 - Thay đổi tồn kho và cập nhật số dư phải nằm trong cùng database transaction.
-- Với các bảng dữ liệu có thể tùy chỉnh hiển thị, ưu tiên hỗ trợ kéo thả và đổi vị trí cột; thứ tự hiển thị không được làm thay đổi contract dữ liệu backend.
+- Áp dụng cùng design token và component behavior cho toàn hệ thống: màu chủ đạo xanh, theme sáng/tối phải có parity, màu nền/chữ/border/control phải đi qua token; không hardcode màu làm hỏng một theme.
+- Form theo nhóm phải chiếm toàn bộ chiều ngang; các field trong cùng nhóm dùng grid có cột thẳng hàng, responsive và không làm lệch layout.
+- Với list dạng bảng, ưu tiên card full-width có scroll ngang khi cần; hỗ trợ kéo thả đổi vị trí cột, kéo mép để resize, lưu preference phía client, và pagination khi danh sách có thể tăng.
+- Action trong bảng dùng icon có tooltip và `aria-label`; nút tạo mới đặt ngoài card danh sách khi việc đó giúp card dữ liệu giữ trọn chiều rộng; nút primary/search dùng style xanh thống nhất.
+- Thứ tự và độ rộng cột chỉ là presentation preference, không được làm thay đổi contract dữ liệu backend.
+
+## Known pitfalls
+
+- Không đọc preference từ `localStorage` trực tiếp trong render client component nếu làm HTML server/client khác nhau; dùng snapshot được cache và cơ chế subscription/hydration phù hợp để tránh hydration mismatch.
 
 <!-- /bmad:context -->
 
diff --git a/src/app/globals.css b/src/app/globals.css
index ce208cb..92bf68b 100644
--- a/src/app/globals.css
+++ b/src/app/globals.css
@@ -82,17 +82,20 @@ h2 { margin-bottom: 8px; font-size: 20px; }
 /* Placeholder sections */
 .empty-workspace { min-height: 300px; display: grid; place-items: center; align-content: center; border: 1px dashed #91caff; border-radius: 8px; background: #ffffffaa; padding: 40px; text-align: center; }
 .empty-icon { display: grid; width: 52px; height: 52px; place-items: center; margin-bottom: 16px; border-radius: 14px; background: #e0f2fe; color: var(--primary); font-size: 26px; }.empty-workspace h2 { margin-bottom: 4px; }.empty-workspace p { max-width: 480px; margin-bottom: 0; color: var(--muted); font-size: 14px; }
-.medicine-page { max-width: 1400px; }
+.medicine-page { width: 100%; max-width: none; }
+.medicine-page-actions { display: flex; align-items: center; justify-content: flex-end; gap: 12px; margin-bottom: 16px; }
 .heading-actions { display: flex; align-items: center; gap: 12px; }
-.primary-button { min-height: 38px; border: 0; border-radius: 6px; background: var(--primary); color: #fff; padding: 8px 15px; font-weight: 600; }.primary-button:hover { background: var(--primary-dark); }
+.primary-button, .search-button { min-height: 42px; border: 0; border-radius: 10px; background: var(--primary); color: #fff; padding: 10px 18px; font-weight: 700; box-shadow: 0 8px 18px #1677ff2e; transition: background 160ms ease, box-shadow 160ms ease, transform 160ms ease; }.primary-button:hover, .search-button:hover { background: var(--primary-dark); box-shadow: 0 10px 22px #1677ff3d; transform: translateY(-1px); }
 .medicine-form-panel, .medicine-table-panel { border: 1px solid var(--line); border-radius: 8px; background: #fff; padding: 24px; box-shadow: var(--shadow-sm); }
 .medicine-form-panel { margin-bottom: 20px; }
 .medicine-form-panel .panel-heading { align-items: center; }
 .medicine-form { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-top: 20px; }
+.medicine-form > .form-group, .medicine-form > .form-actions { grid-column: 1 / -1; }
 .form-group { min-width: 0; border: 1px solid #f0f0f0; border-radius: 6px; padding: 18px; }.form-group legend { padding: 0 8px; color: var(--ink); font-size: 15px; font-weight: 700; }.form-group-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }.form-group-grid .field-wide { grid-column: 1 / -1; }
+.form-group-grid { align-items: start; }.form-group-grid > label { min-width: 0; }
 .medicine-form label { display: grid; gap: 7px; color: var(--ink); font-size: 13px; font-weight: 600; }
-.medicine-form input, .medicine-form textarea, .table-filters input, .table-filters select { width: 100%; border: 1px solid var(--line); border-radius: 6px; background: #fff; color: var(--ink); padding: 9px 11px; transition: border-color 160ms ease, box-shadow 160ms ease; }
-.medicine-form select { width: 100%; border: 1px solid var(--line); border-radius: 6px; background: #fff; color: var(--ink); padding: 9px 11px; }
+.medicine-form input, .medicine-form textarea, .table-filters input, .table-filters select { width: 100%; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--ink); padding: 9px 11px; transition: border-color 160ms ease, box-shadow 160ms ease; }
+.medicine-form select { width: 100%; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--ink); padding: 9px 11px; }
 .medicine-form input:disabled { background: #f5f5f5; color: var(--muted); cursor: not-allowed; }
 .medicine-form textarea { resize: vertical; }
 .medicine-form input:focus, .medicine-form textarea:focus, .table-filters input:focus, .table-filters select:focus { border-color: var(--primary); box-shadow: 0 0 0 2px #1677ff33; outline: 0; }
@@ -109,21 +112,21 @@ h2 { margin-bottom: 8px; font-size: 20px; }
 .inline-error { margin: 0 0 20px; border: 1px solid #ffccc7; border-radius: 6px; background: #fff2f0; color: #a8071a; padding: 10px 12px; font-size: 13px; }
 .field-hint { color: var(--muted); font-size: 12px; font-weight: 400; }
 .modal-backdrop { position: fixed; z-index: 50; inset: 0; display: grid; place-items: center; background: #00152973; padding: 20px; }
-.medicine-modal { width: min(760px, 100%); max-height: min(90vh, 720px); overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; background: #fff; padding: 24px; box-shadow: 0 20px 60px #00152933; }.medicine-modal .panel-heading { align-items: flex-start; }.modal-close { border: 0; background: transparent; color: var(--muted); font-size: 26px; line-height: 1; padding: 0 4px; }.modal-close:hover { color: var(--ink); }
+.medicine-modal { width: min(960px, 100%); max-height: min(90vh, 720px); overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; background: #fff; padding: 24px; box-shadow: 0 20px 60px #00152933; }.medicine-modal .panel-heading { align-items: flex-start; }.modal-close { border: 0; background: transparent; color: var(--muted); font-size: 26px; line-height: 1; padding: 0 4px; }.modal-close:hover { color: var(--ink); }
 .table-toolbar { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 20px; }
 .table-toolbar h2 { margin-bottom: 0; }
 .table-toolbar .eyebrow { margin-bottom: 5px; }
 .table-filters { display: flex; align-items: center; gap: 8px; }
 .table-filters input { width: 220px; }.table-filters select { width: 130px; }
 .table-wrap { overflow-x: auto; }
-table { width: 100%; border-collapse: collapse; font-size: 13px; }
+table { width: 100%; min-width: 1070px; border-collapse: collapse; table-layout: fixed; font-size: 13px; }
 th { background: #fafafa; color: var(--muted); font-size: 12px; font-weight: 600; text-align: left; }
 th, td { border-bottom: 1px solid #f0f0f0; padding: 13px 12px; vertical-align: middle; }
 tbody tr:hover { background: #fafafa; }
 td strong, td small { display: block; } td small { max-width: 300px; margin-top: 4px; overflow: hidden; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
 .status-badge { display: inline-flex; border-radius: 4px; padding: 3px 8px; font-size: 12px; font-weight: 600; }.status-badge.is-active { background: #f6ffed; color: #389e0d; }.status-badge.is-inactive { background: #fff1f0; color: #cf1322; }
-.row-actions { white-space: nowrap; }.row-actions .text-button + .text-button { margin-left: 12px; }
-.table-empty { display: grid; min-height: 170px; place-items: center; align-content: center; gap: 6px; color: var(--muted); font-size: 13px; text-align: center; }.table-empty strong { color: var(--ink); font-size: 15px; }.table-hint { margin: 12px 0 0; color: var(--muted); font-size: 12px; }.table-wrap th { cursor: grab; user-select: none; }.table-wrap th:active, .table-wrap th.is-dragging { background: #e6f4ff; color: var(--primary-dark); cursor: grabbing; }
+.row-actions { white-space: nowrap; }.icon-button { display: inline-grid; width: 30px; height: 30px; place-items: center; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--primary-dark); }.icon-button + .icon-button { margin-left: 5px; }.icon-button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }.icon-button:hover { border-color: var(--line); background: var(--surface); color: var(--primary); }.icon-button.danger-button { color: var(--danger); }.icon-button.danger-button:hover { color: var(--danger); }
+.table-empty { display: grid; min-height: 170px; place-items: center; align-content: center; gap: 6px; color: var(--muted); font-size: 13px; text-align: center; }.table-empty strong { color: var(--ink); font-size: 15px; }.table-hint { margin: 12px 0 0; color: var(--muted); font-size: 12px; }.table-wrap th { position: relative; cursor: grab; user-select: none; }.table-wrap th:active, .table-wrap th.is-dragging { background: #e6f4ff; color: var(--primary-dark); cursor: grabbing; }.column-resizer { position: absolute; z-index: 1; top: 0; right: -5px; bottom: 0; width: 10px; cursor: col-resize; }.column-resizer:hover { background: var(--primary); opacity: .45; }.table-pagination { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 16px; color: var(--muted); font-size: 13px; }.table-pagination > div { display: flex; align-items: center; gap: 10px; }.page-indicator { min-width: 92px; color: var(--ink); text-align: center; font-weight: 600; }
 .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
 .mobile-navigation, .mobile-nav-backdrop { display: none; }
 .mobile-navigation .nav-item { color: var(--muted); }
@@ -131,7 +134,7 @@ td strong, td small { display: block; } td small { max-width: 300px; margin-top:
 
 @media (max-width: 1199px) { .dashboard-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }.medicine-form { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
 @media (max-width: 1023px) { .clinic-sidebar { width: 76px; padding: 20px 10px; }.clinic-brand { justify-content: center; padding: 0 0 24px; }.clinic-brand > span:last-child, .nav-section-label, .nav-item span, .sidebar-footer > div, .logout-icon-button { display: none; }.nav-item { justify-content: center; padding: 12px; }.sidebar-footer { justify-content: center; padding: 16px 0 0; }.clinic-main { width: calc(100% - 76px); margin-left: 76px; }.clinic-topbar { padding: 0 28px; } }
-@media (max-width: 767px) { .clinic-sidebar { display: none; }.clinic-main { width: 100%; margin-left: 0; }.clinic-topbar { height: 60px; padding: 0 16px; }.menu-trigger { display: grid; width: 36px; height: 36px; place-items: center; padding: 0; }.topbar-user span:last-child { display: none; }.clinic-content { padding: 28px 16px 40px; }.section-heading { flex-direction: column; gap: 12px; margin-bottom: 24px; }.dashboard-grid { grid-template-columns: 1fr; gap: 12px; }.dashboard-lower { grid-template-columns: 1fr; }.medicine-form { grid-template-columns: 1fr; }.form-group-grid { grid-template-columns: 1fr; }.field-wide { grid-column: 1 / -1; }.table-toolbar { align-items: stretch; flex-direction: column; }.table-filters { flex-wrap: wrap; }.table-filters input { flex: 1 1 180px; }.table-filters select { flex: 0 1 130px; }.mobile-nav-backdrop { position: fixed; z-index: 30; inset: 60px 0 0; display: block; background: #00000038; }.mobile-navigation { position: fixed; z-index: 40; inset: 60px auto 0 0; display: flex; width: min(84vw, 300px); flex-direction: column; border-right: 1px solid var(--line); background: #fff; padding: 24px 14px; transform: translateX(-105%); transition: transform 200ms ease; box-shadow: 10px 0 24px #00000016; }.mobile-navigation.is-open { transform: translateX(0); }.mobile-logout { margin-top: auto; border: 1px solid #ffccc7; border-radius: 6px; background: #fff; color: var(--danger); padding: 11px; font-weight: 600; }.mobile-logout:hover { background: #fff1f0; } }
+@media (max-width: 767px) { .clinic-sidebar { display: none; }.clinic-main { width: 100%; margin-left: 0; }.clinic-topbar { height: 60px; padding: 0 16px; }.menu-trigger { display: grid; width: 36px; height: 36px; place-items: center; padding: 0; }.topbar-user span:last-child { display: none; }.clinic-content { padding: 28px 16px 40px; }.section-heading { flex-direction: column; gap: 12px; margin-bottom: 24px; }.dashboard-grid { grid-template-columns: 1fr; gap: 12px; }.dashboard-lower { grid-template-columns: 1fr; }.medicine-form { grid-template-columns: 1fr; }.form-group-grid { grid-template-columns: 1fr; }.field-wide { grid-column: 1 / -1; }.table-toolbar { align-items: stretch; flex-direction: column; }.table-filters { flex: 1 1 100%; flex-wrap: wrap; }.table-filters input { flex: 1 1 180px; }.table-filters select { flex: 0 1 130px; }.table-pagination { align-items: stretch; flex-direction: column; }.table-pagination > div { justify-content: space-between; }.mobile-nav-backdrop { position: fixed; z-index: 30; inset: 60px 0 0; display: block; background: #00000038; }.mobile-navigation { position: fixed; z-index: 40; inset: 60px auto 0 0; display: flex; width: min(84vw, 300px); flex-direction: column; border-right: 1px solid var(--line); background: #fff; padding: 24px 14px; transform: translateX(-105%); transition: transform 200ms ease; box-shadow: 10px 0 24px #00000016; }.mobile-navigation.is-open { transform: translateX(0); }.mobile-logout { margin-top: auto; border: 1px solid #ffccc7; border-radius: 6px; background: #fff; color: var(--danger); padding: 11px; font-weight: 600; }.mobile-logout:hover { background: #fff1f0; } }
 @media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; animation-duration: .01ms !important; } }
 @media (max-width: 420px) { .login-card { padding: 28px 22px; }.topbar-context { font-size: 12px; }.clinic-content { padding-top: 24px; } }
 
@@ -147,7 +150,7 @@ td strong, td small { display: block; } td small { max-width: 300px; margin-top:
 [data-theme="dark"] .overview-card, [data-theme="dark"] .panel, [data-theme="dark"] .medicine-form-panel, [data-theme="dark"] .medicine-table-panel, [data-theme="dark"] .medicine-modal { border-color: #30343b; background: #151719; }.overview-card-primary { border-top-color: var(--primary); }
 [data-theme="dark"] .card-icon { background: #122e5e; color: #8fb4ff; }.date-chip, [data-theme="dark"] .coming-badge, [data-theme="dark"] .neutral-badge { border-color: var(--line); background: #1b1e23; color: var(--muted); }.coming-badge { border-color: #315da5; background: #10274f; color: #a9c5ff; }
 [data-theme="dark"] .clinic-note { background: linear-gradient(135deg, #10274f, #102f3b); }.clinic-note p:not(.eyebrow) { color: #a6bad3; }.empty-workspace { border-color: #315da5; background: #11151b; }.empty-icon { background: #122e5e; }
-[data-theme="dark"] .form-group { border-color: #30343b; }.medicine-form input, .medicine-form textarea, .medicine-form select, .table-filters input, .table-filters select, [data-theme="dark"] .secondary-button { border-color: #3a4049; background: #0f1114; color: var(--ink); }.medicine-form input:disabled { background: #22262c; color: #7d8796; }.medicine-form input:focus, .medicine-form textarea:focus, .table-filters input:focus, .table-filters select:focus { box-shadow: 0 0 0 3px #4f8cff38; }
+[data-theme="dark"] .form-group { border-color: #30343b; }[data-theme="dark"] .medicine-form input, [data-theme="dark"] .medicine-form textarea, [data-theme="dark"] .medicine-form select, [data-theme="dark"] .table-filters input, [data-theme="dark"] .table-filters select, [data-theme="dark"] .secondary-button { border-color: #3a4049; background: #0f1114; color: var(--ink); }.medicine-form input:disabled { background: #22262c; color: #7d8796; }.medicine-form input:focus, .medicine-form textarea:focus, .table-filters input:focus, .table-filters select:focus { box-shadow: 0 0 0 3px #4f8cff38; }
 [data-theme="dark"] th { background: #1b1e23; color: #98a2b3; }[data-theme="dark"] th, [data-theme="dark"] td { border-color: #292d33; }[data-theme="dark"] tbody tr:hover { background: #1b1e23; }[data-theme="dark"] .table-hint, [data-theme="dark"] .field-hint { color: #7f8b9c; }
 [data-theme="dark"] .status-badge.is-active { background: #123b28; color: #8de1ac; }[data-theme="dark"] .status-badge.is-inactive { background: #4c2024; color: #ffaaa7; }[data-theme="dark"] .inline-error { border-color: #6e2d31; background: #35191d; color: #ffaaa7; }[data-theme="dark"] .table-wrap th:active, [data-theme="dark"] .table-wrap th.is-dragging { background: #123a77; color: #b9d0ff; }
 [data-theme="dark"] .login-page { background: radial-gradient(circle at 20% 10%, #10274f, #08090b 50%); }.login-card { border-radius: 18px; }.login-card input { background: var(--surface); color: var(--ink); }
diff --git a/src/app/inventory/medicine-catalog.tsx b/src/app/inventory/medicine-catalog.tsx
index 6068253..66d41fe 100644
--- a/src/app/inventory/medicine-catalog.tsx
+++ b/src/app/inventory/medicine-catalog.tsx
@@ -1,26 +1,38 @@
 "use client";
 
-import { FormEvent, Fragment, useSyncExternalStore, useState } from "react";
+import { FormEvent, Fragment, useEffect, useRef, useSyncExternalStore, useState, type DragEvent, type PointerEvent } from "react";
 import { useRouter } from "next/navigation";
 import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
 import { defaultMedicineColumns, parseMedicineColumnOrder, reorderMedicineColumns, type MedicineColumnKey } from "./medicine-table-columns";
 
 type Medicine = { id: string; barcode: string | null; name: string; unitBase: "Hộp" | "Cái" | "Vỉ"; description: string | null; priceVnd: number; purchasePriceVnd: number; conversionUnit: number; reorderThreshold: number; active: boolean };
 type FormState = { barcode: string; name: string; unitBase: Medicine["unitBase"]; description: string; priceVnd: string; purchasePriceVnd: string; conversionUnit: string; reorderThreshold: string };
-const columnLabels: Record<MedicineColumnKey, string> = { name: "Tên thuốc", unit: "Đơn vị", conversion: "Đơn vị quy đổi", purchase: "Giá mua", sale: "Giá bán", reorder: "Ngưỡng tồn", status: "Trạng thái", actions: "Thao tác" };
+const columnLabels: Record<MedicineColumnKey, string> = { barcode: "Mã thuốc", name: "Tên thuốc", unit: "Đơn vị", conversion: "Đơn vị quy đổi", purchase: "Giá mua", sale: "Giá bán", reorder: "Ngưỡng tồn", status: "Trạng thái", actions: "Thao tác" };
 const columnStorageKey = "thclinic.medicine-catalog.columns";
+const columnWidthStorageKey = "thclinic.medicine-catalog.column-widths";
+const defaultColumnWidths: Record<MedicineColumnKey, number> = { barcode: 150, name: 180, unit: 100, conversion: 150, purchase: 120, sale: 120, reorder: 110, status: 120, actions: 120 };
 const emptyForm: FormState = { barcode: "", name: "", unitBase: "Hộp", description: "", priceVnd: "0", purchasePriceVnd: "0", conversionUnit: "1", reorderThreshold: "0" };
+let columnsSnapshot = defaultMedicineColumns;
+let columnsSnapshotRaw: string | null = null;
+let columnWidthsSnapshot = defaultColumnWidths;
+let columnWidthsSnapshotRaw: string | null = null;
 
 function formatVnd(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
-function readColumns() { if (typeof window === "undefined") return defaultMedicineColumns; return parseMedicineColumnOrder(window.localStorage.getItem(columnStorageKey)); }
+function readColumns() { if (typeof window === "undefined") return defaultMedicineColumns; const raw = window.localStorage.getItem(columnStorageKey); if (raw === columnsSnapshotRaw) return columnsSnapshot; columnsSnapshotRaw = raw; columnsSnapshot = parseMedicineColumnOrder(raw); return columnsSnapshot; }
 function subscribeColumns(callback: () => void) { window.addEventListener("thclinic-columns-change", callback); return () => window.removeEventListener("thclinic-columns-change", callback); }
+function readColumnWidths(): Record<MedicineColumnKey, number> { if (typeof window === "undefined") return defaultColumnWidths; const raw = window.localStorage.getItem(columnWidthStorageKey); if (raw === columnWidthsSnapshotRaw) return columnWidthsSnapshot; columnWidthsSnapshotRaw = raw; try { const parsed = JSON.parse(raw ?? "null") as Partial<Record<MedicineColumnKey, number>> | null; columnWidthsSnapshot = Object.fromEntries(Object.keys(defaultColumnWidths).map((key) => [key, typeof parsed?.[key as MedicineColumnKey] === "number" ? parsed[key as MedicineColumnKey] : defaultColumnWidths[key as MedicineColumnKey]])) as Record<MedicineColumnKey, number>; } catch { columnWidthsSnapshot = defaultColumnWidths; } return columnWidthsSnapshot; }
+function subscribeColumnWidths(callback: () => void) { window.addEventListener("thclinic-column-widths-change", callback); return () => window.removeEventListener("thclinic-column-widths-change", callback); }
 
-export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] }) {
+export function MedicineCatalog({ initialItems, initialTotal, initialTotalPages }: { initialItems: Medicine[]; initialTotal: number; initialTotalPages: number }) {
   const router = useRouter();
   const columns = useSyncExternalStore(subscribeColumns, readColumns, () => defaultMedicineColumns);
+  const savedColumnWidths = useSyncExternalStore(subscribeColumnWidths, readColumnWidths, () => defaultColumnWidths);
   const [items, setItems] = useState<Medicine[]>(initialItems);
   const [search, setSearch] = useState("");
   const [active, setActive] = useState("all");
+  const [page, setPage] = useState(1);
+  const [total, setTotal] = useState(initialTotal);
+  const [totalPages, setTotalPages] = useState(initialTotalPages);
   const [form, setForm] = useState<FormState>(emptyForm);
   const [editingId, setEditingId] = useState<string | null>(null);
   const [modalOpen, setModalOpen] = useState(false);
@@ -29,17 +41,30 @@ export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] })
   const [error, setError] = useState("");
   const [saleTouched, setSaleTouched] = useState(false);
   const [draggedColumn, setDraggedColumn] = useState<MedicineColumnKey | null>(null);
+  const [liveColumnWidths, setLiveColumnWidths] = useState<Record<MedicineColumnKey, number> | null>(null);
+  const [resizingColumn, setResizingColumn] = useState<{ column: MedicineColumnKey; startX: number; startWidth: number } | null>(null);
+  const columnWidths = liveColumnWidths ?? savedColumnWidths;
+  const columnWidthsRef = useRef(columnWidths);
+  useEffect(() => { columnWidthsRef.current = columnWidths; }, [columnWidths]);
+  useEffect(() => {
+    if (!resizingColumn) return;
+    const resize = resizingColumn;
+    function move(event: globalThis.PointerEvent) { const nextWidth = Math.max(96, Math.min(480, resize.startWidth + event.clientX - resize.startX)); setLiveColumnWidths((current) => ({ ...(current ?? columnWidthsRef.current), [resize.column]: nextWidth })); }
+    function stop() { window.localStorage.setItem(columnWidthStorageKey, JSON.stringify(columnWidthsRef.current)); window.dispatchEvent(new Event("thclinic-column-widths-change")); setLiveColumnWidths(null); setResizingColumn(null); }
+    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop);
+    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
+  }, [resizingColumn]);
 
-  async function load() {
+  async function load(targetPage = page) {
     setLoading(true);
     try {
-      const params = new URLSearchParams({ active, pageSize: "100" });
+      const params = new URLSearchParams({ active, page: String(targetPage), pageSize: "10" });
       if (search.trim()) params.set("search", search.trim());
       const response = await fetch(`/api/medicines?${params}`);
       if (response.status === 401) { setLoading(false); router.push("/login"); return; }
-      const body = await response.json() as { items?: Medicine[]; error?: { message?: string } };
+      const body = await response.json() as { items?: Medicine[]; page?: number; total?: number; totalPages?: number; error?: { message?: string } };
       if (!response.ok) setError(body.error?.message ?? "Không thể tải danh mục thuốc.");
-      else { setItems(body.items ?? []); setError(""); }
+      else { setItems(body.items ?? []); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(body.totalPages ?? 1); setError(""); }
     } catch { setError("Không thể kết nối để tải danh mục thuốc."); }
     finally { setLoading(false); }
   }
@@ -77,7 +102,20 @@ export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] })
     catch { setError("Không thể lưu thứ tự cột trên trình duyệt này."); }
   }
 
+  function startColumnDrag(event: DragEvent<HTMLTableCellElement>, column: MedicineColumnKey) {
+    event.dataTransfer.effectAllowed = "move";
+    event.dataTransfer.setData("text/plain", column);
+    setDraggedColumn(column);
+  }
+
+  function startColumnResize(event: PointerEvent<HTMLSpanElement>, column: MedicineColumnKey) {
+    event.preventDefault(); event.stopPropagation();
+    setLiveColumnWidths({ ...columnWidths });
+    setResizingColumn({ column, startX: event.clientX, startWidth: columnWidths[column] });
+  }
+
   function renderCell(item: Medicine, column: MedicineColumnKey) {
+    if (column === "barcode") return <td>{item.barcode ?? "—"}</td>;
     if (column === "name") return <td><strong>{item.name}</strong>{item.description ? <small>{item.description}</small> : null}</td>;
     if (column === "unit") return <td>{item.unitBase}</td>;
     if (column === "conversion") return <td>1 {item.unitBase} = {item.conversionUnit} cái</td>;
@@ -85,13 +123,13 @@ export function MedicineCatalog({ initialItems }: { initialItems: Medicine[] })
     if (column === "sale") return <td>{formatVnd(item.priceVnd)} ₫</td>;
     if (column === "reorder") return <td>{item.reorderThreshold}</td>;
     if (column === "status") return <td><span className={`status-badge ${item.active ? "is-active" : "is-inactive"}`}>{item.active ? "Đang dùng" : "Ngừng dùng"}</span></td>;
-    return <td className="row-actions"><button type="button" className="text-button" onClick={() => edit(item)}>Sửa</button>{item.active ? <button type="button" className="text-button danger-button" onClick={() => void deactivate(item)}>Ngừng dùng</button> : null}</td>;
+    return <td className="row-actions"><button type="button" className="icon-button" aria-label={`Sửa ${item.name}`} title={`Sửa ${item.name}`} onClick={() => edit(item)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 16.5-.7 3.7 3.7-.7L18.5 8a2.1 2.1 0 0 0-3-3L4 16.5Z"/><path d="m14 6 4 4M13 20h7"/></svg></button>{item.active ? <button type="button" className="icon-button danger-button" aria-label={`Ngừng dùng ${item.name}`} title={`Ngừng dùng ${item.name}`} onClick={() => void deactivate(item)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v8M6.7 6.7a7.5 7.5 0 1 0 10.6 0"/></svg></button> : null}</td>;
   }
 
   return <div className="medicine-page">
-    <div className="section-heading"><div><p className="eyebrow">THUỐC & KHO</p><h1>Danh mục thuốc</h1><p className="muted">Quản lý thuốc dùng cho nhập kho, kê toa và cảnh báo tồn.</p></div><div className="heading-actions"><span className="coming-badge">{items.length} thuốc hiển thị</span><button type="button" className="primary-button" onClick={openCreate}>Thêm mới</button></div></div>
     {error ? <p className="inline-error" role="alert">{error}</p> : null}
     {modalOpen ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) resetForm(); }}><section className="medicine-modal" role="dialog" aria-modal="true" aria-labelledby="medicine-form-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") resetForm(); }}><div className="panel-heading"><div><p className="eyebrow">{editingId ? "CẬP NHẬT" : "THÊM MỚI"}</p><h2 id="medicine-form-title">{editingId ? "Sửa thông tin thuốc" : "Thêm thuốc vào danh mục"}</h2></div><button type="button" className="modal-close" aria-label="Đóng" onClick={resetForm}>×</button></div><form className="medicine-form" onSubmit={submit}><fieldset className="form-group"><legend>Thông tin chung</legend><div className="form-group-grid"><label>Mã thuốc<input value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} maxLength={100} placeholder="Quét barcode hoặc nhập tay" /></label><label>Tên thuốc<input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required maxLength={200} /></label><label className="field-wide">Hoạt chất / Mô tả<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={2000} rows={2} /></label><label>Đơn vị cơ sở<select value={form.unitBase} onChange={(event) => setForm({ ...form, unitBase: event.target.value as Medicine["unitBase"], conversionUnit: event.target.value === "Cái" ? "1" : form.conversionUnit })}><option>Hộp</option><option>Cái</option><option>Vỉ</option></select></label><label>Đơn vị quy đổi<input type="number" min="1" step="1" value={form.conversionUnit} disabled={form.unitBase === "Cái"} onChange={(event) => setForm({ ...form, conversionUnit: event.target.value })} /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin giá</legend><div className="form-group-grid"><label>Giá mua (VND)<input type="number" min="0" step="1000" value={form.purchasePriceVnd} onChange={(event) => updatePurchasePrice(event.target.value)} required /></label><label>Giá bán (VND)<input type="number" min="0" step="1" value={form.priceVnd} onChange={(event) => { setSaleTouched(true); setForm({ ...form, priceVnd: event.target.value }); }} required /></label></div></fieldset><fieldset className="form-group"><legend>Thông tin kho</legend><div className="form-group-grid"><label>Ngưỡng tồn<input type="number" min="0" step="1" value={form.reorderThreshold} onChange={(event) => setForm({ ...form, reorderThreshold: event.target.value })} required /></label></div></fieldset><div className="form-actions"><button type="submit" disabled={saving}>{saving ? "Đang lưu…" : editingId ? "Lưu thay đổi" : "Thêm thuốc"}</button><button type="button" className="secondary-button" onClick={resetForm}>Hủy</button></div></form></section></div> : null}
-    <section className="medicine-table-panel" aria-labelledby="medicine-list-title"><div className="table-toolbar"><div><p className="eyebrow">DANH SÁCH</p><h2 id="medicine-list-title">Thuốc đang quản lý</h2></div><div className="table-filters"><label className="sr-only" htmlFor="medicine-search">Tìm thuốc</label><input id="medicine-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(); }} placeholder="Tìm theo tên thuốc" /><select aria-label="Lọc trạng thái" value={active} onChange={(event) => setActive(event.target.value)}><option value="all">Tất cả</option><option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option></select><button type="button" className="secondary-button compact-button" onClick={() => void load()}>Tìm kiếm</button></div></div>{loading ? <div className="table-empty">Đang tải danh mục thuốc…</div> : items.length === 0 ? <div className="table-empty"><strong>Chưa có thuốc phù hợp</strong><span>Thử đổi bộ lọc hoặc thêm thuốc mới.</span></div> : <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column} draggable onDragStart={() => setDraggedColumn(column)} onDragOver={(event) => event.preventDefault()} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""}>{columnLabels[column]}</th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>{columns.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Kéo thả tiêu đề cột để đổi vị trí.</p></div>}</section>
+    <div className="medicine-page-actions"><span className="coming-badge">{total} thuốc đang quản lý</span><button type="button" className="primary-button" onClick={openCreate}>Thêm mới</button></div>
+    <section className="medicine-table-panel" aria-labelledby="medicine-list-title"><div className="table-toolbar"><div><p className="eyebrow">DANH SÁCH</p><h2 id="medicine-list-title">Thuốc đang quản lý</h2></div><div className="table-filters"><label className="sr-only" htmlFor="medicine-search">Tìm thuốc</label><input id="medicine-search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void load(1); }} placeholder="Tìm theo tên thuốc" /><select aria-label="Lọc trạng thái" value={active} onChange={(event) => setActive(event.target.value)}><option value="all">Tất cả</option><option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option></select><button type="button" className="search-button" onClick={() => void load(1)}>Tìm kiếm</button></div></div>{loading ? <div className="table-empty">Đang tải danh mục thuốc…</div> : items.length === 0 ? <div className="table-empty"><strong>Chưa có thuốc phù hợp</strong><span>Thử đổi bộ lọc hoặc thêm thuốc mới.</span></div> : <div className="table-wrap"><table><colgroup>{columns.map((column) => <col key={column} style={{ width: columnWidths[column] }} />)}</colgroup><thead><tr>{columns.map((column) => <th key={column} draggable onDragStart={(event) => startColumnDrag(event, column)} onDragEnd={() => setDraggedColumn(null)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={() => reorderColumn(column)} className={draggedColumn === column ? "is-dragging" : ""} title="Kéo để đổi vị trí cột">{columnLabels[column]}<span className="column-resizer" role="separator" aria-label={`Điều chỉnh độ rộng cột ${columnLabels[column]}`} onPointerDown={(event) => startColumnResize(event, column)} /></th>)}</tr></thead><tbody>{items.map((item) => <tr key={item.id}>{columns.map((column) => <Fragment key={column}>{renderCell(item, column)}</Fragment>)}</tr>)}</tbody></table><p className="table-hint">Kéo tiêu đề để đổi vị trí; kéo mép phải tiêu đề để chỉnh độ rộng.</p><div className="table-pagination" aria-label="Phân trang danh sách thuốc"><span>Hiển thị {items.length} / {total} thuốc</span><div><button type="button" className="secondary-button compact-button" onClick={() => void load(page - 1)} disabled={page <= 1 || loading}>Trước</button><span className="page-indicator">Trang {page} / {totalPages}</span><button type="button" className="secondary-button compact-button" onClick={() => void load(page + 1)} disabled={page >= totalPages || loading}>Sau</button></div></div></div>}</section>
   </div>;
 }
diff --git a/src/app/inventory/medicine-table-columns.ts b/src/app/inventory/medicine-table-columns.ts
index 30783e6..0c6ea7b 100644
--- a/src/app/inventory/medicine-table-columns.ts
+++ b/src/app/inventory/medicine-table-columns.ts
@@ -1,11 +1,13 @@
-export type MedicineColumnKey = "name" | "unit" | "conversion" | "purchase" | "sale" | "reorder" | "status" | "actions";
-export const defaultMedicineColumns: MedicineColumnKey[] = ["name", "unit", "conversion", "purchase", "sale", "reorder", "status", "actions"];
+export type MedicineColumnKey = "barcode" | "name" | "unit" | "conversion" | "purchase" | "sale" | "reorder" | "status" | "actions";
+export const defaultMedicineColumns: MedicineColumnKey[] = ["barcode", "name", "unit", "conversion", "purchase", "sale", "reorder", "status", "actions"];
+const legacyMedicineColumns: MedicineColumnKey[] = ["name", "unit", "conversion", "purchase", "sale", "reorder", "status", "actions"];
 
 export function parseMedicineColumnOrder(value: string | null): MedicineColumnKey[] {
   if (!value) return defaultMedicineColumns;
   try {
     const parsed = JSON.parse(value) as unknown;
     if (Array.isArray(parsed) && parsed.length === defaultMedicineColumns.length && new Set(parsed).size === defaultMedicineColumns.length && parsed.every((key) => defaultMedicineColumns.includes(key as MedicineColumnKey))) return parsed as MedicineColumnKey[];
+    if (Array.isArray(parsed) && parsed.length === legacyMedicineColumns.length && new Set(parsed).size === legacyMedicineColumns.length && parsed.every((key) => legacyMedicineColumns.includes(key as MedicineColumnKey))) return ["barcode", ...parsed] as MedicineColumnKey[];
   } catch { /* corrupted preference falls back to default */ }
   return defaultMedicineColumns;
 }
diff --git a/src/app/inventory/page.tsx b/src/app/inventory/page.tsx
index 7c85063..86d70b9 100644
--- a/src/app/inventory/page.tsx
+++ b/src/app/inventory/page.tsx
@@ -9,6 +9,6 @@ import { MedicineCatalog } from "./medicine-catalog";
 export default async function InventoryPage() {
   const doctor = await getCurrentDoctor();
   if (!doctor) redirect("/login");
-  const initial = await listMedicines({ active: "all", page: 1, pageSize: 100 }, new PrismaMedicineRepository(getPrismaClient()));
-  return <ClinicShell displayName={doctor.displayName}><MedicineCatalog initialItems={initial.items} /></ClinicShell>;
+  const initial = await listMedicines({ active: "all", page: 1, pageSize: 10 }, new PrismaMedicineRepository(getPrismaClient()));
+  return <ClinicShell displayName={doctor.displayName}><MedicineCatalog initialItems={initial.items} initialTotal={initial.total} initialTotalPages={initial.totalPages} /></ClinicShell>;
 }
diff --git a/tests/medicine/medicine-catalog.integration.test.ts b/tests/medicine/medicine-catalog.integration.test.ts
index f1612b9..44754cf 100644
--- a/tests/medicine/medicine-catalog.integration.test.ts
+++ b/tests/medicine/medicine-catalog.integration.test.ts
@@ -39,7 +39,8 @@ describe("Medicine catalog", () => {
   it("tính giá bán mặc định và giữ thứ tự cột hợp lệ", () => {
     expect(calculateDefaultSalePrice(10000)).toBe(12000);
     const reordered = reorderMedicineColumns(defaultMedicineColumns, "purchase", "name");
-    expect(reordered[0]).toBe("purchase");
+    expect(reordered[0]).toBe("barcode");
+    expect(reordered[1]).toBe("purchase");
     expect(parseMedicineColumnOrder(JSON.stringify(reordered))).toEqual(reordered);
     expect(parseMedicineColumnOrder("broken-json")).toEqual(defaultMedicineColumns);
   });
@@ -59,7 +60,7 @@ describe("Medicine catalog", () => {
 
   it("sửa metadata nhưng giữ id và quan hệ", async () => {
     const medicine = await createMedicine(valid, doctorId, repository);
-    const updated = await updateMedicine(medicine.id, { ...valid, name: "Paracetamol 650mg", priceVnd: 1500 }, doctorId, repository);
+    const updated = await updateMedicine(medicine.id, { ...valid, barcode: null, name: "Paracetamol 650mg", priceVnd: 1500 }, doctorId, repository);
     expect(updated.id).toBe(medicine.id);
     expect(updated.name).toBe("Paracetamol 650mg");
     await expect(prisma.medicine.count()).resolves.toBe(1);
