- source_spec: `_bmad-output/implementation-artifacts/spec-inv-001-inventory-ledger.md`
  summary: Quyết định liệu location có `active = false` phải bị cấm nhập/xuất tồn kho hay không.
  evidence: Model có cờ `active` nhưng frozen intent và domain rules chưa định nghĩa semantics; cần BA/PM xác nhận trước khi thêm guard vì nếu cấm thì đây là lỗi mức medium, còn nếu chỉ dùng cho hiển thị thì mutation hiện tại là hợp lệ.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-update-danh-muc-thuoc.md`
  summary: Chốt mapping nghiệp vụ cho đơn vị legacy ngoài HỘP/CÁI/VỈ trước migration production.
  evidence: Migration hiện fail an toàn khi gặp giá trị không biết để tránh tự quy đổi sai đơn vị; development hiện chỉ có dữ liệu HỘP.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-update-danh-muc-thuoc.md`
  summary: Bổ sung component/browser test và keyboard reorder cho table column preferences.
  evidence: Hiện đã có unit test helper và manual browser check, nhưng repository chưa có UI test harness; keyboard reorder nên đi cùng table component dùng chung.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-xem-ton-va-the-kho.md`
  summary: Bổ sung UI/browser test cho Tồn kho, thẻ kho, submenu và persistence tùy chỉnh bảng.
  evidence: API/integration, typecheck, lint và build đã pass; repository chưa có UI test harness để kiểm chứng rendered interaction và localStorage boundary.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-xem-ton-va-the-kho.md`
  summary: Đánh giá snapshot transaction cho truy vấn tồn và thẻ kho khi hệ thống có nhiều người dùng.
  evidence: Hiện items/count và stock/ledger đọc qua các query riêng; phạm vi hiện tại một bác sĩ và read-only, nhưng workload đồng thời lớn có thể cần RepeatableRead.
