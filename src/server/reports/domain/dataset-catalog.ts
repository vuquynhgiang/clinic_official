import { Prisma } from "@/generated/prisma/client";
import { MEDICINE_BASE_UNIT_LABELS } from "@/shared/medicine-units";

export type FieldKind = "text" | "number" | "enum" | "date" | "datetime";
export type FieldOption = { value: string; label: string };
export type FieldDef = {
  /** Cũng là tên cột trong truy vấn nền: chỉ chữ cái, được kiểm tra khi nạp catalog. */
  key: string;
  label: string;
  kind: FieldKind;
  filterable: boolean;
  sortable: boolean;
  groupable: boolean;
  aggregatable: boolean;
  /** Có danh sách giá trị thật để chọn trong bộ lọc (endpoint values). */
  lookup?: boolean;
  options?: FieldOption[];
};
export type DatasetDef = {
  key: string;
  label: string;
  /** Tăng khi bỏ/đổi nghĩa một trường; báo cáo đã lưu ghi nhận phiên bản này. */
  version: number;
  /** Quyền dataset cần có (xem permissions.ts). */
  permission: string;
  fields: FieldDef[];
  defaultOrder: Array<{ field: string; dir: "asc" | "desc" }>;
  /** Truy vấn nền trả đúng các cột theo `fields[].key` cộng cột `id`. `today` là ngày phòng khám (YYYY-MM-DD). */
  base: (context: { today: string }) => Prisma.Sql;
};

export const STOCK_STATUS_OPTIONS: FieldOption[] = [
  { value: "ACTIVE", label: "Đang dùng" }, { value: "LOW_STOCK", label: "Dưới ngưỡng" }, { value: "EXPIRING", label: "Sắp hết hạn" },
  { value: "EXPIRED", label: "Quá hạn" }, { value: "ZERO_STOCK", label: "Hết tồn" }, { value: "INACTIVE", label: "Không hoạt động" },
];

/**
 * Tồn theo vị trí. Quy tắc `status` phải khớp báo cáo tồn hiện tại (prisma-inventory-report-repository.ts): thuốc/vị trí ngừng dùng →
 * quá hạn → hết tồn → tổng tồn của thuốc dưới ngưỡng → còn ≤ 90 ngày; thứ tự ưu tiên đúng như vậy.
 */
const stockByLocation: DatasetDef = {
  key: "stock_by_location",
  label: "Tồn theo vị trí",
  version: 1,
  permission: "dataset.inventory",
  defaultOrder: [{ field: "updatedAt", dir: "desc" }],
  fields: [
    { key: "medicineName", label: "Thuốc", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "unitBase", label: "Đơn vị", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: MEDICINE_BASE_UNIT_LABELS.map((unit) => ({ value: unit, label: unit })) },
    { key: "lotNumber", label: "Số lô", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "expiryDate", label: "Hạn dùng", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "daysUntilExpiry", label: "Số ngày còn hạn", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "locationCode", label: "Vị trí", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "locationLevel", label: "Tầng", kind: "number", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "qtyOnHand", label: "Số lượng tồn", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: STOCK_STATUS_OPTIONS },
    { key: "updatedAt", label: "Cập nhật", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: ({ today }) => Prisma.sql`
    SELECT s.id AS "id",
      m.name AS "medicineName",
      m.unit_base::text AS "unitBase",
      l.lot_number AS "lotNumber",
      l.expired_date AS "expiryDate",
      CASE WHEN l.expired_date IS NULL THEN NULL ELSE (l.expired_date - ${today}::date) END AS "daysUntilExpiry",
      loc.code AS "locationCode",
      loc.level AS "locationLevel",
      s.qty_on_hand AS "qtyOnHand",
      CASE
        WHEN NOT m.active OR NOT loc.active THEN 'INACTIVE'
        WHEN l.expired_date IS NOT NULL AND l.expired_date < ${today}::date THEN 'EXPIRED'
        WHEN s.qty_on_hand = 0 THEN 'ZERO_STOCK'
        WHEN COALESCE(mt.total, 0) < m.reorder_threshold THEN 'LOW_STOCK'
        WHEN l.expired_date IS NOT NULL AND (l.expired_date - ${today}::date) <= 90 THEN 'EXPIRING'
        ELSE 'ACTIVE'
      END AS "status",
      s.updated_at AS "updatedAt"
    FROM stock_by_location s
    JOIN lots l ON l.id = s.lot_id
    JOIN medicines m ON m.id = s.medicine_id
    JOIN locations loc ON loc.id = s.location_id
    LEFT JOIN (SELECT medicine_id, SUM(qty_on_hand) AS total FROM stock_by_location GROUP BY medicine_id) mt ON mt.medicine_id = s.medicine_id`,
};

export const LEDGER_TYPE_OPTIONS: FieldOption[] = [
  { value: "NHAP", label: "Nhập" }, { value: "XUAT", label: "Xuất" }, { value: "DIEU_CHINH", label: "Điều chỉnh" },
  { value: "CHUYEN_VI_TRI", label: "Chuyển vị trí" }, { value: "HUY", label: "Hủy" }, { value: "TRA_NHA_CUNG_CAP", label: "Trả nhà cung cấp" },
];

/** Sổ kho (append-only): mỗi dòng là một bút toán. Chỉ đọc. */
const inventoryLedger: DatasetDef = {
  key: "inventory_ledger",
  label: "Sổ kho (bút toán)",
  version: 1,
  permission: "dataset.inventory",
  defaultOrder: [{ field: "performedAt", dir: "desc" }],
  fields: [
    { key: "performedAt", label: "Thời điểm", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "type", label: "Loại bút toán", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: LEDGER_TYPE_OPTIONS },
    { key: "medicineName", label: "Thuốc", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "lotNumber", label: "Số lô", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "locationCode", label: "Vị trí", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "qtyDelta", label: "Số lượng thay đổi", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "reason", label: "Lý do", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "performedBy", label: "Người thực hiện", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "isReversal", label: "Bút toán đảo ngược", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: [{ value: "Có", label: "Có" }, { value: "Không", label: "Không" }] },
  ],
  base: () => Prisma.sql`
    SELECT g.id AS "id",
      g.performed_at AS "performedAt",
      g.type::text AS "type",
      m.name AS "medicineName",
      l.lot_number AS "lotNumber",
      loc.code AS "locationCode",
      g.qty_delta AS "qtyDelta",
      g.reason AS "reason",
      g.performed_by AS "performedBy",
      CASE WHEN g.is_reversal THEN 'Có' ELSE 'Không' END AS "isReversal"
    FROM inventory_ledger g
    JOIN lots l ON l.id = g.lot_id
    JOIN medicines m ON m.id = g.medicine_id
    JOIN locations loc ON loc.id = g.location_id`,
};

export const DOCUMENT_KIND_OPTIONS: FieldOption[] = [
  { value: "NHAP", label: "Phiếu nhập" }, { value: "KIEM_KE", label: "Phiếu kiểm kê" }, { value: "CHUYEN_KHO", label: "Phiếu chuyển kho" }, { value: "XUAT_KHO", label: "Phiếu xuất kho" },
];
export const DOCUMENT_STATUS_OPTIONS: FieldOption[] = [
  { value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Đã xác nhận" }, { value: "CLOSED", label: "Đã khóa" }, { value: "CANCELLED", label: "Đã hủy" },
];

/** Phiếu nhập/kiểm kê/chuyển/xuất gộp ở mức phiếu (không phải từng dòng). Chỉ đọc. */
const inventoryDocuments: DatasetDef = {
  key: "inventory_documents",
  label: "Phiếu kho",
  version: 1,
  permission: "dataset.inventory",
  defaultOrder: [{ field: "createdAt", dir: "desc" }],
  fields: [
    { key: "kind", label: "Loại phiếu", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: DOCUMENT_KIND_OPTIONS },
    { key: "code", label: "Mã phiếu", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "documentDate", label: "Ngày phiếu", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: DOCUMENT_STATUS_OPTIONS },
    { key: "reason", label: "Lý do / ghi chú", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "lineCount", label: "Số dòng", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "totalQty", label: "Tổng số lượng", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "createdAt", label: "Ngày tạo", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: () => Prisma.sql`
    SELECT d.id AS "id", 'NHAP' AS "kind", d.receipt_code AS "code", d.receipt_date AS "documentDate", d.status::text AS "status", COALESCE(d.notes, '') AS "reason",
      COALESCE(x.n, 0) AS "lineCount", COALESCE(x.q, 0) AS "totalQty", d.created_at AS "createdAt"
    FROM inventory_receipts d
    LEFT JOIN (SELECT receipt_id, COUNT(*) AS n, SUM(quantity) AS q FROM inventory_receipt_lines GROUP BY receipt_id) x ON x.receipt_id = d.id
    UNION ALL
    SELECT d.id, 'KIEM_KE', d.count_code, d.count_date, d.status::text, d.reason, COALESCE(x.n, 0), COALESCE(x.q, 0), d.created_at
    FROM inventory_count_documents d
    LEFT JOIN (SELECT document_id, COUNT(*) AS n, SUM(actual_qty) AS q FROM inventory_count_lines GROUP BY document_id) x ON x.document_id = d.id
    UNION ALL
    SELECT d.id, 'CHUYEN_KHO', d.transfer_code, d.transfer_date, d.status::text, d.reason, COALESCE(x.n, 0), COALESCE(x.q, 0), d.created_at
    FROM inventory_transfer_documents d
    LEFT JOIN (SELECT document_id, COUNT(*) AS n, SUM(quantity) AS q FROM inventory_transfer_lines GROUP BY document_id) x ON x.document_id = d.id
    UNION ALL
    SELECT d.id, 'XUAT_KHO', d.dispatch_code, d.dispatch_date, d.status::text, d.reason, COALESCE(x.n, 0), COALESCE(x.q, 0), d.created_at
    FROM inventory_dispatch_documents d
    LEFT JOIN (SELECT document_id, COUNT(*) AS n, SUM(quantity) AS q FROM inventory_dispatch_lines GROUP BY document_id) x ON x.document_id = d.id`,
};

/**
 * Tồn theo thuốc (mỗi thuốc một dòng, gồm cả thuốc chưa có dòng tồn nào). Quy tắc "dưới ngưỡng" khớp cảnh báo tồn thấp cũ:
 * ngưỡng > 0 và tổng tồn mọi lô/vị trí < ngưỡng. Chỉ đọc.
 */
const medicineStock: DatasetDef = {
  key: "medicine_stock",
  label: "Tồn theo thuốc",
  version: 1,
  permission: "dataset.inventory",
  defaultOrder: [{ field: "medicineName", dir: "asc" }],
  fields: [
    { key: "medicineName", label: "Thuốc", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "unitBase", label: "Đơn vị", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: MEDICINE_BASE_UNIT_LABELS.map((unit) => ({ value: unit, label: unit })) },
    { key: "totalQty", label: "Tổng tồn", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "reorderThreshold", label: "Ngưỡng tồn tối thiểu", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "shortage", label: "Còn thiếu", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "lowStock", label: "Dưới ngưỡng", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: [{ value: "Có", label: "Có" }, { value: "Không", label: "Không" }] },
    { key: "active", label: "Đang dùng", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: [{ value: "Có", label: "Có" }, { value: "Không", label: "Không" }] },
  ],
  base: () => Prisma.sql`
    SELECT m.id AS "id",
      m.name AS "medicineName",
      m.unit_base::text AS "unitBase",
      COALESCE(mt.total, 0) AS "totalQty",
      m.reorder_threshold AS "reorderThreshold",
      GREATEST(m.reorder_threshold - COALESCE(mt.total, 0), 0) AS "shortage",
      CASE WHEN m.reorder_threshold > 0 AND COALESCE(mt.total, 0) < m.reorder_threshold THEN 'Có' ELSE 'Không' END AS "lowStock",
      CASE WHEN m.active THEN 'Có' ELSE 'Không' END AS "active"
    FROM medicines m
    LEFT JOIN (SELECT medicine_id, SUM(qty_on_hand) AS total FROM stock_by_location GROUP BY medicine_id) mt ON mt.medicine_id = m.id`,
};

const YES_NO: FieldOption[] = [{ value: "Có", label: "Có" }, { value: "Không", label: "Không" }];
const GENDER_OPTIONS: FieldOption[] = [{ value: "MALE", label: "Nam" }, { value: "FEMALE", label: "Nữ" }, { value: "OTHER", label: "Khác" }, { value: "UNKNOWN", label: "Chưa rõ" }];
const VISIT_STATUS_OPTIONS: FieldOption[] = [{ value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Hoàn thành" }, { value: "CANCELLED", label: "Đã hủy" }];

/**
 * Hồ sơ bệnh nhân (mỗi bệnh nhân một dòng). "Số lượt khám" và "Lần khám gần nhất" chỉ tính phiếu đã hoàn thành.
 * Tuổi tính theo ngày sinh, thiếu ngày sinh thì theo năm sinh. Có số điện thoại nên chỉ cấp cho người có quyền dữ liệu lâm sàng.
 */
const patients: DatasetDef = {
  key: "patients",
  label: "Bệnh nhân",
  version: 1,
  permission: "dataset.clinical",
  defaultOrder: [{ field: "createdAt", dir: "desc" }],
  fields: [
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "fullName", label: "Họ tên", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "gender", label: "Giới tính", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: GENDER_OPTIONS },
    { key: "age", label: "Tuổi", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "phone", label: "Số điện thoại", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "provinceName", label: "Tỉnh/Thành", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "wardName", label: "Phường/Xã", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "visitCount", label: "Số lượt khám", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "lastVisitDate", label: "Lần khám gần nhất", kind: "date", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "active", label: "Đang theo dõi", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: YES_NO },
    { key: "createdAt", label: "Ngày tạo hồ sơ", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: ({ today }) => Prisma.sql`
    SELECT p.id AS "id",
      p.patient_code AS "patientCode",
      p.full_name AS "fullName",
      p.gender::text AS "gender",
      CASE WHEN p.birth_date IS NOT NULL THEN EXTRACT(YEAR FROM age(${today}::date, p.birth_date))::int
           WHEN p.birth_year IS NOT NULL THEN EXTRACT(YEAR FROM ${today}::date)::int - p.birth_year
           ELSE NULL END AS "age",
      p.phone_raw AS "phone",
      pr.name AS "provinceName",
      w.name AS "wardName",
      COALESCE(v.n, 0) AS "visitCount",
      v.last_date AS "lastVisitDate",
      CASE WHEN p.active THEN 'Có' ELSE 'Không' END AS "active",
      p.created_at AS "createdAt"
    FROM patients p
    LEFT JOIN provinces pr ON pr.id = p.province_id
    LEFT JOIN wards w ON w.id = p.ward_id
    LEFT JOIN (SELECT patient_id, COUNT(*) AS n, MAX(visit_date) AS last_date FROM clinical_visits WHERE status = 'CONFIRMED' GROUP BY patient_id) v ON v.patient_id = p.id`,
};

/**
 * Phiếu khám (mỗi phiếu một dòng). Doanh thu = "Tổng tiền" của phiếu **Hoàn thành**; phiếu nháp và đã hủy không phải doanh thu nên
 * lọc theo trạng thái. Tiền toa đọc từ `prescriptions.total_amount` (nguồn tính tiền của màn khám, đã bỏ dòng mua ngoài).
 */
const visits: DatasetDef = {
  key: "visits",
  label: "Phiếu khám",
  version: 1,
  permission: "dataset.clinical",
  defaultOrder: [{ field: "visitDate", dir: "desc" }],
  fields: [
    { key: "visitCode", label: "Mã phiếu", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "visitDate", label: "Ngày khám", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: VISIT_STATUS_OPTIONS },
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "gender", label: "Giới tính", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: GENDER_OPTIONS },
    { key: "provinceName", label: "Tỉnh/Thành", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "reasonForVisit", label: "Lý do khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "diagnosis", label: "Chẩn đoán", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "doctorName", label: "Người lập phiếu", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "serviceFee", label: "Phí dịch vụ", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "prescriptionAmount", label: "Tiền toa", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "paraclinicalAmount", label: "Tiền cận lâm sàng", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "totalAmount", label: "Tổng tiền", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "revisitDate", label: "Ngày hẹn tái khám", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "createdAt", label: "Ngày tạo", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: () => Prisma.sql`
    SELECT v.id AS "id",
      v.visit_code AS "visitCode",
      v.visit_date AS "visitDate",
      v.status::text AS "status",
      p.patient_code AS "patientCode",
      p.full_name AS "patientName",
      p.gender::text AS "gender",
      pr.name AS "provinceName",
      v.reason_for_visit AS "reasonForVisit",
      v.diagnosis AS "diagnosis",
      d.display_name AS "doctorName",
      v.service_fee AS "serviceFee",
      va.prescription_amount AS "prescriptionAmount",
      va.paraclinical_amount AS "paraclinicalAmount",
      va.amount_due AS "totalAmount",
      v.revisit_date AS "revisitDate",
      v.created_at AS "createdAt"
    FROM clinical_visits v
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN provinces pr ON pr.id = p.province_id
    LEFT JOIN doctor_accounts d ON d.id = v.created_by
    JOIN visit_amounts va ON va.visit_id = v.id`,
};

const PAYMENT_STATUS_OPTIONS: FieldOption[] = [{ value: "PAID", label: "Đã thu" }, { value: "VOIDED", label: "Đã hủy" }];
const PAYMENT_METHOD_OPTIONS: FieldOption[] = [{ value: "CASH", label: "Tiền mặt" }, { value: "TRANSFER", label: "Chuyển khoản" }, { value: "CARD", label: "Thẻ" }];

/** Khoản thu tại quầy thu ngân (chỉ có dữ liệu khi quy trình dùng chặng Thu ngân). `paidDate` là ngày thu theo giờ phòng khám. */
const payments: DatasetDef = {
  key: "payments",
  label: "Thu ngân",
  version: 1,
  permission: "dataset.payment",
  defaultOrder: [{ field: "paidAt", dir: "desc" }],
  fields: [
    { key: "receiptCode", label: "Số phiếu thu", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "paidDate", label: "Ngày thu", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "paidAt", label: "Giờ thu", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PAYMENT_STATUS_OPTIONS },
    { key: "method", label: "Hình thức", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PAYMENT_METHOD_OPTIONS },
    { key: "kind", label: "Loại khoản thu", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: [{ value: "REGULAR", label: "Thu ngân" }, { value: "PARACLINICAL_PREPAY", label: "Thu trước cận lâm sàng" }] },
    { key: "visitCode", label: "Mã phiếu khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "receivedByName", label: "Người thu", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "amount", label: "Số tiền", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "voidReason", label: "Lý do hủy", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "note", label: "Ghi chú", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: () => Prisma.sql`
    SELECT vp.id AS "id",
      vp.receipt_code AS "receiptCode",
      (vp.paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "paidDate",
      vp.paid_at AS "paidAt",
      vp.status::text AS "status",
      vp.method::text AS "method",
      vp.kind::text AS "kind",
      v.visit_code AS "visitCode",
      p.patient_code AS "patientCode",
      p.full_name AS "patientName",
      d.display_name AS "receivedByName",
      vp.amount AS "amount",
      vp.void_reason AS "voidReason",
      vp.note AS "note"
    FROM visit_payments vp
    JOIN clinical_visits v ON v.id = vp.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN doctor_accounts d ON d.id = vp.received_by`,
};

/** Công nợ theo lượt khám: lượt khám đã hoàn thành có khoản thu đang hiệu lực (kể cả ghi nợ 0 đồng). Còn nợ = phải thu trừ đã thu, tính ra mỗi lần chạy. */
const receivables: DatasetDef = {
  key: "receivables",
  label: "Công nợ",
  version: 1,
  permission: "dataset.payment",
  defaultOrder: [{ field: "visitDate", dir: "asc" }],
  fields: [
    { key: "visitCode", label: "Mã phiếu khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "visitDate", label: "Ngày khám", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "dueAmount", label: "Phải thu", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "paidAmount", label: "Đã thu", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "outstanding", label: "Còn nợ", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "lastPaidAt", label: "Thu gần nhất", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: () => Prisma.sql`
    SELECT d.id AS "id", d."visitCode", d."visitDate", d."patientCode", d."patientName", d."dueAmount", d."paidAmount", d."dueAmount" - d."paidAmount" AS "outstanding", d."lastPaidAt"
    FROM (
      SELECT v.id AS "id", v.visit_code AS "visitCode", v.visit_date AS "visitDate", p.patient_code AS "patientCode", p.full_name AS "patientName",
        va.amount_due::int AS "dueAmount", SUM(vp.amount)::int AS "paidAmount", MAX(vp.paid_at) AS "lastPaidAt"
      FROM clinical_visits v
      JOIN patients p ON p.id = v.patient_id
      JOIN visit_amounts va ON va.visit_id = v.id
      JOIN visit_payments vp ON vp.visit_id = v.id AND vp.status = 'PAID'
      WHERE v.status = 'CONFIRMED'
      GROUP BY v.id, p.id, va.amount_due
      HAVING BOOL_OR(vp.kind = 'REGULAR')
    ) d`,
};

const PHARMACY_SALE_STATUS_OPTIONS: FieldOption[] = [{ value: "ACTIVE", label: "Đã bán" }, { value: "VOID", label: "Đã hủy" }];

/** Phiếu bán thuốc ở quầy dược (Q1, D50). `total` = Σ số lượng × đơn giá chụp lúc kê, tính ra mỗi lần chạy; phiếu hủy giữ dòng với trạng thái VOID. */
const pharmacySales: DatasetDef = {
  key: "pharmacy_sales",
  label: "Bán thuốc",
  version: 1,
  permission: "dataset.payment",
  defaultOrder: [{ field: "soldAt", dir: "desc" }],
  fields: [
    { key: "saleCode", label: "Mã phiếu bán", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "soldDate", label: "Ngày bán", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "soldAt", label: "Giờ bán", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PHARMACY_SALE_STATUS_OPTIONS },
    { key: "method", label: "Hình thức", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PAYMENT_METHOD_OPTIONS },
    { key: "visitCode", label: "Mã phiếu khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "soldByName", label: "Người bán", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "lineCount", label: "Số dòng thuốc", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "total", label: "Tiền thuốc", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "voidReason", label: "Lý do hủy", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false },
  ],
  base: () => Prisma.sql`
    SELECT s.id AS "id",
      s.sale_code AS "saleCode",
      (s.sold_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "soldDate",
      s.sold_at AS "soldAt",
      s.status AS "status",
      s.payment_method::text AS "method",
      v.visit_code AS "visitCode",
      p.patient_code AS "patientCode",
      p.full_name AS "patientName",
      d.display_name AS "soldByName",
      (SELECT COUNT(*)::int FROM pharmacy_sale_lines l WHERE l.sale_id = s.id) AS "lineCount",
      (SELECT COALESCE(SUM(l.quantity * l.unit_price_snapshot), 0)::int FROM pharmacy_sale_lines l WHERE l.sale_id = s.id) AS "total",
      s.void_reason AS "voidReason"
    FROM pharmacy_sales s
    JOIN clinical_visits v ON v.id = s.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN doctor_accounts d ON d.id = s.sold_by`,
};

const RECEIPT_SOURCE_OPTIONS: FieldOption[] = [{ value: "CASHIER", label: "Thu ngân" }, { value: "PARACLINICAL_PREPAY", label: "Thu trước cận lâm sàng" }, { value: "PHARMACY", label: "Quầy dược" }];

/**
 * Thực thu tổng hợp để đối soát quỹ (Q1, D50): mọi khoản tiền thật đã nhận và còn hiệu lực, gồm khoản thu của phiếu khám (bỏ ghi nợ 0 đồng)
 * và phiếu bán thuốc chưa hủy. Hủy sau đó thì khoản đó rời báo cáo, giống báo cáo Thu ngân.
 */
const cashReceipts: DatasetDef = {
  key: "cash_receipts",
  label: "Thực thu tổng hợp",
  version: 1,
  permission: "dataset.payment",
  defaultOrder: [{ field: "paidAt", dir: "desc" }],
  fields: [
    { key: "source", label: "Nguồn thu", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: RECEIPT_SOURCE_OPTIONS },
    { key: "documentCode", label: "Số chứng từ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "paidDate", label: "Ngày thu", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "paidAt", label: "Giờ thu", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "method", label: "Hình thức", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PAYMENT_METHOD_OPTIONS },
    { key: "visitCode", label: "Mã phiếu khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "receivedByName", label: "Người thu", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "amount", label: "Số tiền", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
  ],
  base: () => Prisma.sql`
    SELECT vp.id AS "id",
      CASE WHEN vp.kind = 'PARACLINICAL_PREPAY' THEN 'PARACLINICAL_PREPAY' ELSE 'CASHIER' END AS "source",
      vp.receipt_code AS "documentCode",
      (vp.paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "paidDate",
      vp.paid_at AS "paidAt",
      vp.method::text AS "method",
      v.visit_code AS "visitCode",
      p.full_name AS "patientName",
      d.display_name AS "receivedByName",
      vp.amount AS "amount"
    FROM visit_payments vp
    JOIN clinical_visits v ON v.id = vp.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN doctor_accounts d ON d.id = vp.received_by
    WHERE vp.status = 'PAID' AND vp.amount > 0
    UNION ALL
    SELECT s.id AS "id",
      'PHARMACY' AS "source",
      s.sale_code AS "documentCode",
      (s.sold_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "paidDate",
      s.sold_at AS "paidAt",
      s.payment_method::text AS "method",
      v.visit_code AS "visitCode",
      p.full_name AS "patientName",
      d.display_name AS "receivedByName",
      (SELECT COALESCE(SUM(l.quantity * l.unit_price_snapshot), 0)::int FROM pharmacy_sale_lines l WHERE l.sale_id = s.id) AS "amount"
    FROM pharmacy_sales s
    JOIN clinical_visits v ON v.id = s.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN doctor_accounts d ON d.id = s.sold_by
    WHERE s.status = 'ACTIVE'`,
};

const PARACLINICAL_STATUS_OPTIONS: FieldOption[] = [{ value: "ORDERED", label: "Chờ thực hiện" }, { value: "IN_PROGRESS", label: "Đang thực hiện" }, { value: "RESULTED", label: "Có kết quả" }, { value: "CANCELLED", label: "Đã hủy" }];

/** Chỉ định cận lâm sàng. `orderedDate` là ngày chỉ định theo giờ phòng khám; `turnaroundMinutes` là số phút từ chỉ định đến lúc ghi kết quả (chỉ có khi đã có kết quả). */
const paraclinicalOrders: DatasetDef = {
  key: "paraclinical_orders",
  label: "Chỉ định cận lâm sàng",
  version: 1,
  permission: "dataset.clinical",
  defaultOrder: [{ field: "orderedAt", dir: "desc" }],
  fields: [
    { key: "orderedDate", label: "Ngày chỉ định", kind: "date", filterable: true, sortable: true, groupable: true, aggregatable: false },
    { key: "orderedAt", label: "Giờ chỉ định", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "status", label: "Trạng thái", kind: "enum", filterable: true, sortable: true, groupable: true, aggregatable: false, options: PARACLINICAL_STATUS_OPTIONS },
    { key: "serviceCode", label: "Mã dịch vụ", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "serviceName", label: "Dịch vụ", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "visitCode", label: "Mã phiếu khám", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientCode", label: "Mã hồ sơ", kind: "text", filterable: true, sortable: true, groupable: false, aggregatable: false, lookup: true },
    { key: "patientName", label: "Bệnh nhân", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "orderedByName", label: "Người chỉ định", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "resultedByName", label: "Người ghi kết quả", kind: "text", filterable: true, sortable: true, groupable: true, aggregatable: false, lookup: true },
    { key: "resultedAt", label: "Giờ có kết quả", kind: "datetime", filterable: true, sortable: true, groupable: false, aggregatable: false },
    { key: "price", label: "Giá", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
    { key: "turnaroundMinutes", label: "Phút từ chỉ định đến có kết quả", kind: "number", filterable: true, sortable: true, groupable: false, aggregatable: true },
  ],
  base: () => Prisma.sql`
    SELECT o.id AS "id",
      (o.ordered_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "orderedDate",
      o.ordered_at AS "orderedAt",
      o.status::text AS "status",
      o.service_code AS "serviceCode",
      o.service_name AS "serviceName",
      v.visit_code AS "visitCode",
      p.patient_code AS "patientCode",
      p.full_name AS "patientName",
      ob.display_name AS "orderedByName",
      rb.display_name AS "resultedByName",
      o.resulted_at AS "resultedAt",
      o.price AS "price",
      CASE WHEN o.status = 'RESULTED' THEN ROUND(EXTRACT(EPOCH FROM (o.resulted_at - o.ordered_at)) / 60)::int END AS "turnaroundMinutes"
    FROM paraclinical_orders o
    JOIN clinical_visits v ON v.id = o.visit_id
    JOIN patients p ON p.id = v.patient_id
    LEFT JOIN doctor_accounts ob ON ob.id = o.ordered_by
    LEFT JOIN doctor_accounts rb ON rb.id = o.resulted_by`,
};

const DATASETS: DatasetDef[] = [stockByLocation, inventoryLedger, inventoryDocuments, medicineStock, patients, visits, payments, receivables, pharmacySales, cashReceipts, paraclinicalOrders];
for (const dataset of DATASETS) for (const field of dataset.fields) if (!/^[A-Za-z]+$/.test(field.key)) throw new Error(`Tên trường không hợp lệ: ${field.key}`);

export function listDatasets(): DatasetDef[] { return DATASETS; }
export function getDataset(key: string): DatasetDef | undefined { return DATASETS.find((dataset) => dataset.key === key); }
