# Spine Pair Review — TH Clinic

## Overall verdict

**Adequate, cần đóng một số gap trước khi final.** Hướng visual, IA chính và các flow rủi ro cao đã rõ; tuy nhiên UJ nhập kho/kiểm kê và dashboard chưa có Key Flow, component contract chưa đối xứng giữa hai spine và chưa có visual reference cho workspace khám–toa–FEFO.

## 1. Flow coverage — thin

UJ khám/phát, điều chỉnh và cảnh báo đã có flow với protagonist/climax. UJ nhập kho–kiểm kê và kiểm soát ngày làm việc còn thiếu.

### Findings

- **high** Thiếu Key Flow cho UJ-4 nhập kho/kiểm kê và UJ-5 dashboard (EXPERIENCE.md §Key Flows). *Fix:* thêm flow có failure path và climax.

## 2. Token completeness — strong

Token được dùng đều có định nghĩa; màu có hex và target WCAG AA được nêu.

### Findings

Không có.

## 3. Component coverage — thin

Nhiều behavioral component trong EXPERIENCE chưa có visual spec tương ứng trong DESIGN; App shell và Dashboard card chưa có behavioral row.

### Findings

- **high** Contract component hai spine chưa đối xứng (§Components / §Component Patterns). *Fix:* bổ sung các component còn thiếu và dùng cùng tên canonical.

## 4. State coverage — adequate

Loading/empty/error/confirmed/FEFO stale đã có. Session expiry và document-type distinction cần nêu rõ hơn.

### Findings

- **medium** Chưa có state hết phiên đăng nhập và preview nhầm/không rõ loại tài liệu (§State Patterns). *Fix:* thêm treatment không mất draft và tiêu đề loại tài liệu/version.

## 5. Visual reference coverage — thin

Chưa có mockup/wireframe được link trong spine.

### Findings

- **high** Workspace khám–toa–FEFO là màn hình load-bearing nhưng chỉ mô tả bằng chữ. *Fix:* render một key-screen HTML offline và link inline; spine thắng khi conflict.

## 6. Bloat & overspecification — strong

Hai spine ngắn, không lặp lại PRD quá mức và giữ đúng ranh giới visual/behavior.

### Findings

Không có.

## 7. Inheritance discipline — adequate

Sources resolve và shadcn inheritance rõ. EXPERIENCE chưa tham chiếu token cụ thể theo cú pháp spine.

### Findings

- **low** Thiếu token cross-reference trong EXPERIENCE. *Fix:* thêm reference cho focus/error/status ở Foundation hoặc Accessibility Floor.

## 8. Shape fit — strong

DESIGN theo đúng canonical order; EXPERIENCE đủ các section bắt buộc và responsive section phù hợp web đa breakpoint.

### Findings

Không có.

## Mechanical notes

- Frontmatter hợp lệ; DESIGN đã có description.
- Không có mock/import orphan tại thời điểm review.
