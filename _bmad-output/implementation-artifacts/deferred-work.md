- source_spec: `_bmad-output/implementation-artifacts/spec-inv-001-inventory-ledger.md`
  summary: Quyết định liệu location có `active = false` phải bị cấm nhập/xuất tồn kho hay không.
  evidence: Model có cờ `active` nhưng frozen intent và domain rules chưa định nghĩa semantics; cần BA/PM xác nhận trước khi thêm guard vì nếu cấm thì đây là lỗi mức medium, còn nếu chỉ dùng cho hiển thị thì mutation hiện tại là hợp lệ.
