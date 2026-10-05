-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('NHAP', 'XUAT', 'DIEU_CHINH', 'CHUYEN_VI_TRI', 'HUY', 'TRA_NHA_CUNG_CAP');

-- CreateEnum
CREATE TYPE "InventoryOperationType" AS ENUM ('TRANSFER', 'DISPOSE', 'SUPPLIER_RETURN', 'CORRECTION');

-- CreateEnum
CREATE TYPE "InventoryAlertSeverity" AS ENUM ('EXPIRED', 'TODAY', 'WITHIN_30', 'WITHIN_60', 'WITHIN_90');

-- CreateEnum
CREATE TYPE "InventoryReceiptStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CLOSED');

-- CreateEnum
CREATE TYPE "InventoryDocumentStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InventoryDispatchType" AS ENUM ('HUY', 'TRA_NHA_CUNG_CAP');

-- CreateEnum
CREATE TYPE "PatientGender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PrescriptionStatus" AS ENUM ('DRAFT', 'PENDING_DISPENSE', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MedicineBaseUnit" AS ENUM ('Hộp', 'Cái');

-- CreateEnum
CREATE TYPE "MedicineType" AS ENUM ('Thuốc uống', 'Thuốc tiêm', 'Dụng cụ y tế');

-- CreateTable
CREATE TABLE "doctor_accounts" (
    "id" UUID NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "doctor_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provinces" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "provinces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wards" (
    "id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "province_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "wards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "refresh_token_hash" CHAR(64),
    "token_family_id" UUID,
    "access_expires_at" TIMESTAMPTZ(6),
    "refresh_expires_at" TIMESTAMPTZ(6),
    "rotated_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "last_activity_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "object_type" VARCHAR(100) NOT NULL,
    "object_id" VARCHAR(100),
    "correlation_id" VARCHAR(100),
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "patient_code" VARCHAR(30) NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "gender" "PatientGender" NOT NULL DEFAULT 'UNKNOWN',
    "birth_date" DATE,
    "birth_year" INTEGER,
    "phone_raw" VARCHAR(50),
    "phone_normalized" VARCHAR(30),
    "address" TEXT,
    "province_id" UUID,
    "ward_id" UUID,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_code_sequences" (
    "sequence_date" DATE NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "patient_code_sequences_pkey" PRIMARY KEY ("sequence_date")
);

-- CreateTable
CREATE TABLE "patient_create_requests" (
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "patient_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_create_requests_pkey" PRIMARY KEY ("idempotency_key")
);

-- CreateTable
CREATE TABLE "clinical_visits" (
    "id" UUID NOT NULL,
    "visit_code" VARCHAR(20),
    "patient_id" UUID NOT NULL,
    "visit_date" DATE NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'DRAFT',
    "reason_for_visit" TEXT NOT NULL DEFAULT '',
    "symptoms" TEXT NOT NULL DEFAULT '',
    "exam_findings" TEXT NOT NULL DEFAULT '',
    "diagnosis" TEXT NOT NULL DEFAULT '',
    "conclusion" TEXT NOT NULL DEFAULT '',
    "recommendation" TEXT NOT NULL DEFAULT '',
    "service_fee" INTEGER NOT NULL DEFAULT 0,
    "revisit_date" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "clinical_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescriptions" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "total_amount" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_dispense_requests" (
    "idempotency_key" VARCHAR(100) NOT NULL,
    "visit_id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "clinic_date" VARCHAR(10) NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prescription_dispense_requests_pkey" PRIMARY KEY ("idempotency_key")
);

-- CreateTable
CREATE TABLE "prescription_lines" (
    "id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "quantity_base" INTEGER NOT NULL,
    "unit_base_snapshot" "MedicineBaseUnit" NOT NULL,
    "conversion_unit_snapshot" INTEGER NOT NULL,
    "unit_price_snapshot" INTEGER NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "prescription_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_attachments" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "thumbnail_key" VARCHAR(500),
    "file_name" VARCHAR(255) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_create_requests" (
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "visit_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_create_requests_pkey" PRIMARY KEY ("idempotency_key")
);

-- CreateTable
CREATE TABLE "medicines" (
    "id" UUID NOT NULL,
    "barcode" VARCHAR(100),
    "name" VARCHAR(200) NOT NULL,
    "medicine_type" "MedicineType" NOT NULL DEFAULT 'Thuốc uống',
    "unit_base" "MedicineBaseUnit" NOT NULL,
    "description" TEXT,
    "image_key" VARCHAR(500),
    "image_thumbnail_key" VARCHAR(500),
    "image_content_type" VARCHAR(100),
    "image_size" INTEGER,
    "price" INTEGER NOT NULL DEFAULT 0,
    "purchase_price" INTEGER NOT NULL DEFAULT 0,
    "conversion_unit" INTEGER NOT NULL DEFAULT 1,
    "reorder_threshold" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "medicines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_images" (
    "id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "thumbnail_key" VARCHAR(500),
    "content_type" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medicine_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_specifications" (
    "id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "barcode" VARCHAR(100),
    "unit_base" "MedicineBaseUnit" NOT NULL,
    "conversion_unit" INTEGER NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medicine_specifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "warehouse" VARCHAR(100) NOT NULL,
    "shelf_code" VARCHAR(20) NOT NULL DEFAULT 'A',
    "level" INTEGER NOT NULL DEFAULT 1,
    "storage_type" VARCHAR(50) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_receipts" (
    "id" UUID NOT NULL,
    "receipt_code" VARCHAR(100) NOT NULL,
    "receipt_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "location_id" UUID NOT NULL,
    "notes" TEXT,
    "status" "InventoryReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "create_idempotency_key" VARCHAR(100),
    "create_request_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_document_code_sequences" (
    "prefix" VARCHAR(20) NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "inventory_document_code_sequences_pkey" PRIMARY KEY ("prefix")
);

-- CreateTable
CREATE TABLE "inventory_receipt_lines" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_number" VARCHAR(100) NOT NULL,
    "expired_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "purchase_price" INTEGER NOT NULL,
    "sale_price" INTEGER NOT NULL,

    CONSTRAINT "inventory_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lots" (
    "id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_number" VARCHAR(100) NOT NULL,
    "expired_date" DATE,
    "first_received_date" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_ledger" (
    "id" UUID NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "qty_delta" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "performed_by" VARCHAR(200) NOT NULL,
    "reason" TEXT,
    "adjustment_id" UUID,
    "operation_id" UUID,
    "is_reversal" BOOLEAN NOT NULL DEFAULT false,
    "performed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_operation_requests" (
    "id" UUID NOT NULL,
    "operation_type" "InventoryOperationType" NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "reason" TEXT NOT NULL,
    "performed_by" VARCHAR(200) NOT NULL,
    "corrects_operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_operation_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_adjustment_requests" (
    "id" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "reason" TEXT NOT NULL,
    "performed_by" VARCHAR(200) NOT NULL,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_adjustment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_count_documents" (
    "id" UUID NOT NULL,
    "count_code" VARCHAR(100) NOT NULL,
    "count_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "create_idempotency_key" VARCHAR(100) NOT NULL,
    "create_request_hash" CHAR(64) NOT NULL,
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_count_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_count_lines" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "expected_qty" INTEGER NOT NULL,
    "actual_qty" INTEGER NOT NULL,

    CONSTRAINT "inventory_count_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_transfer_documents" (
    "id" UUID NOT NULL,
    "transfer_code" VARCHAR(100) NOT NULL,
    "transfer_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "create_idempotency_key" VARCHAR(100) NOT NULL,
    "create_request_hash" CHAR(64) NOT NULL,
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_transfer_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_transfer_lines" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "source_location_id" UUID NOT NULL,
    "destination_location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "inventory_transfer_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_dispatch_documents" (
    "id" UUID NOT NULL,
    "dispatch_code" VARCHAR(100) NOT NULL,
    "dispatch_date" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatch_type" "InventoryDispatchType" NOT NULL,
    "supplier_name" VARCHAR(200),
    "reason" TEXT NOT NULL,
    "status" "InventoryDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "create_idempotency_key" VARCHAR(100) NOT NULL,
    "create_request_hash" CHAR(64) NOT NULL,
    "confirm_idempotency_key" VARCHAR(100),
    "confirm_request_hash" CHAR(64),
    "operation_id" UUID,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_dispatch_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_dispatch_lines" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "inventory_dispatch_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_by_location" (
    "id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "qty_on_hand" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_by_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_alert_acknowledgements" (
    "id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "severity" "InventoryAlertSeverity" NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_alert_acknowledgements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "doctor_accounts_username_key" ON "doctor_accounts"("username");

-- CreateIndex
CREATE UNIQUE INDEX "provinces_code_key" ON "provinces"("code");

-- CreateIndex
CREATE INDEX "provinces_name_idx" ON "provinces"("name");

-- CreateIndex
CREATE UNIQUE INDEX "wards_code_key" ON "wards"("code");

-- CreateIndex
CREATE INDEX "wards_province_id_name_idx" ON "wards"("province_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_token_hash_key" ON "auth_sessions"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "auth_sessions_doctor_active_idx" ON "auth_sessions"("doctor_id", "revoked_at");

-- CreateIndex
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "auth_sessions_family_idx" ON "auth_sessions"("token_family_id", "revoked_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_created_idx" ON "audit_events"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_action_created_idx" ON "audit_events"("action", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "patients_patient_code_key" ON "patients"("patient_code");

-- CreateIndex
CREATE INDEX "patients_full_name_idx" ON "patients"("full_name");

-- CreateIndex
CREATE INDEX "patients_phone_normalized_idx" ON "patients"("phone_normalized");

-- CreateIndex
CREATE INDEX "patients_created_at_idx" ON "patients"("created_at");

-- CreateIndex
CREATE INDEX "patients_province_id_idx" ON "patients"("province_id");

-- CreateIndex
CREATE INDEX "patients_ward_id_idx" ON "patients"("ward_id");

-- CreateIndex
CREATE INDEX "patient_create_requests_patient_idx" ON "patient_create_requests"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "clinical_visits_visit_code_key" ON "clinical_visits"("visit_code");

-- CreateIndex
CREATE INDEX "clinical_visits_patient_date_idx" ON "clinical_visits"("patient_id", "visit_date");

-- CreateIndex
CREATE INDEX "clinical_visits_status_date_idx" ON "clinical_visits"("status", "visit_date");

-- CreateIndex
CREATE INDEX "clinical_visits_revisit_date_idx" ON "clinical_visits"("revisit_date");

-- CreateIndex
CREATE UNIQUE INDEX "prescriptions_visit_id_key" ON "prescriptions"("visit_id");

-- CreateIndex
CREATE INDEX "prescription_dispense_requests_prescription_idx" ON "prescription_dispense_requests"("prescription_id");

-- CreateIndex
CREATE INDEX "prescription_lines_order_idx" ON "prescription_lines"("prescription_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "prescription_lines_medicine_idx" ON "prescription_lines"("medicine_id");

-- CreateIndex
CREATE INDEX "visit_attachments_visit_idx" ON "visit_attachments"("visit_id", "created_at");

-- CreateIndex
CREATE INDEX "visit_create_requests_visit_idx" ON "visit_create_requests"("visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "medicines_barcode_key" ON "medicines"("barcode");

-- CreateIndex
CREATE INDEX "medicines_active_name_idx" ON "medicines"("active", "name");

-- CreateIndex
CREATE INDEX "medicine_images_medicine_id_created_at_idx" ON "medicine_images"("medicine_id", "created_at");

-- CreateIndex
CREATE INDEX "medicine_specifications_medicine_effective_idx" ON "medicine_specifications"("medicine_id", "effective_from");

-- CreateIndex
CREATE INDEX "medicine_specifications_barcode_effective_idx" ON "medicine_specifications"("barcode", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "locations_code_key" ON "locations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "locations_warehouse_shelf_level_key" ON "locations"("warehouse", "shelf_code", "level");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_receipts_receipt_code_key" ON "inventory_receipts"("receipt_code");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_receipts_create_idempotency_key_key" ON "inventory_receipts"("create_idempotency_key");

-- CreateIndex
CREATE INDEX "lots_medicine_id_idx" ON "lots"("medicine_id");

-- CreateIndex
CREATE UNIQUE INDEX "lots_id_medicine_id_key" ON "lots"("id", "medicine_id");

-- CreateIndex
CREATE UNIQUE INDEX "lots_medicine_id_lot_number_expired_date_key" ON "lots"("medicine_id", "lot_number", "expired_date");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_ledger_idempotency_key_key" ON "inventory_ledger"("idempotency_key");

-- CreateIndex
CREATE INDEX "inventory_ledger_medicine_lot_idx" ON "inventory_ledger"("medicine_id", "lot_id");

-- CreateIndex
CREATE INDEX "inventory_ledger_location_performed_at_idx" ON "inventory_ledger"("location_id", "performed_at");

-- CreateIndex
CREATE INDEX "inventory_ledger_adjustment_id_idx" ON "inventory_ledger"("adjustment_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_operation_requests_idempotency_key_key" ON "inventory_operation_requests"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_operation_requests_corrects_operation_id_key" ON "inventory_operation_requests"("corrects_operation_id");

-- CreateIndex
CREATE INDEX "inventory_operation_type_created_idx" ON "inventory_operation_requests"("operation_type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_adjustment_requests_idempotency_key_key" ON "inventory_adjustment_requests"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_count_documents_count_code_key" ON "inventory_count_documents"("count_code");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_count_documents_create_idempotency_key_key" ON "inventory_count_documents"("create_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_count_documents_confirm_idempotency_key_key" ON "inventory_count_documents"("confirm_idempotency_key");

-- CreateIndex
CREATE INDEX "inventory_count_documents_status_created_idx" ON "inventory_count_documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_count_line_document_ref_key" ON "inventory_count_lines"("document_id", "location_id", "medicine_id", "lot_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transfer_documents_transfer_code_key" ON "inventory_transfer_documents"("transfer_code");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transfer_documents_create_idempotency_key_key" ON "inventory_transfer_documents"("create_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transfer_documents_confirm_idempotency_key_key" ON "inventory_transfer_documents"("confirm_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transfer_documents_operation_id_key" ON "inventory_transfer_documents"("operation_id");

-- CreateIndex
CREATE INDEX "inventory_transfer_documents_status_created_idx" ON "inventory_transfer_documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transfer_line_document_ref_key" ON "inventory_transfer_lines"("document_id", "source_location_id", "destination_location_id", "medicine_id", "lot_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_dispatch_documents_dispatch_code_key" ON "inventory_dispatch_documents"("dispatch_code");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_dispatch_documents_create_idempotency_key_key" ON "inventory_dispatch_documents"("create_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_dispatch_documents_confirm_idempotency_key_key" ON "inventory_dispatch_documents"("confirm_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_dispatch_documents_operation_id_key" ON "inventory_dispatch_documents"("operation_id");

-- CreateIndex
CREATE INDEX "inventory_dispatch_documents_status_created_idx" ON "inventory_dispatch_documents"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_dispatch_line_document_ref_key" ON "inventory_dispatch_lines"("document_id", "location_id", "medicine_id", "lot_id");

-- CreateIndex
CREATE INDEX "stock_medicine_lot_idx" ON "stock_by_location"("medicine_id", "lot_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_location_medicine_lot_key" ON "stock_by_location"("location_id", "medicine_id", "lot_id");

-- CreateIndex
CREATE INDEX "inventory_alert_ack_lot_severity_idx" ON "inventory_alert_acknowledgements"("lot_id", "severity");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_alert_ack_doctor_lot_severity_key" ON "inventory_alert_acknowledgements"("doctor_id", "lot_id", "severity");

-- AddForeignKey
ALTER TABLE "wards" ADD CONSTRAINT "wards_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "doctor_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_create_requests" ADD CONSTRAINT "patient_create_requests_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinical_visits" ADD CONSTRAINT "clinical_visits_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_dispense_requests" ADD CONSTRAINT "prescription_dispense_requests_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_attachments" ADD CONSTRAINT "visit_attachments_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_create_requests" ADD CONSTRAINT "visit_create_requests_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "clinical_visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_images" ADD CONSTRAINT "medicine_images_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_specifications" ADD CONSTRAINT "medicine_specifications_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inventory_receipt_lines_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "inventory_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inventory_receipt_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lots" ADD CONSTRAINT "lots_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_lot_id_medicine_id_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_adjustment_id_fkey" FOREIGN KEY ("adjustment_id") REFERENCES "inventory_adjustment_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "inventory_operation_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_operation_requests" ADD CONSTRAINT "inventory_operation_requests_corrects_operation_id_fkey" FOREIGN KEY ("corrects_operation_id") REFERENCES "inventory_operation_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_count_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_lot_id_medicine_id_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_transfer_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_destination_location_id_fkey" FOREIGN KEY ("destination_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transfer_lines" ADD CONSTRAINT "inventory_transfer_lines_lot_id_medicine_id_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "inventory_dispatch_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_dispatch_lines" ADD CONSTRAINT "inventory_dispatch_lines_lot_id_medicine_id_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_by_location" ADD CONSTRAINT "stock_by_location_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_by_location" ADD CONSTRAINT "stock_by_location_lot_id_medicine_id_fkey" FOREIGN KEY ("lot_id", "medicine_id") REFERENCES "lots"("id", "medicine_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_alert_acknowledgements" ADD CONSTRAINT "inventory_alert_acknowledgements_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_alert_acknowledgements" ADD CONSTRAINT "inventory_alert_acknowledgements_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;
