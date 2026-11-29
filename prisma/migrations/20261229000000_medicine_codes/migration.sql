-- Mã thuốc nội bộ (T00001, T00002...) do hệ thống cấp, tách khỏi barcode (barcode hay đổi theo bao bì, có thuốc không có barcode).
-- Duy nhất trong TỪNG phòng khám (tenant_id, code); hai phòng khám có thể cùng có T00001. Không sửa được sau khi cấp.
-- Cấp bằng trigger BEFORE INSERT để mọi đường tạo thuốc (form, nhập Excel, OCR, trợ lý, script) đều có mã, trong cùng transaction.
-- Dòng có sẵn mã (vd nhập Excel giữ mã cũ từ AppSheet) thì giữ nguyên; bộ đếm bỏ qua mã đã bị chiếm.

CREATE TABLE "medicine_code_counters" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "last_value" INTEGER NOT NULL,
  CONSTRAINT "medicine_code_counters_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medicine_code_counters_single_row" CHECK ("id" = 1)
);
SELECT tenancy_adopt_table('medicine_code_counters');

ALTER TABLE "medicines" ADD COLUMN "code" VARCHAR(20);

-- Thuốc đang có: cấp theo thứ tự tạo, riêng từng tenant.
WITH numbered AS (
  SELECT id, tenant_id, row_number() OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS n FROM "medicines"
)
UPDATE "medicines" m SET "code" = 'T' || CASE WHEN numbered.n < 100000 THEN lpad(numbered.n::text, 5, '0') ELSE numbered.n::text END
FROM numbered WHERE numbered.id = m.id;

INSERT INTO "medicine_code_counters" ("id", "tenant_id", "last_value")
SELECT 1, tenant_id, count(*) FROM "medicines" GROUP BY tenant_id;

ALTER TABLE "medicines" ALTER COLUMN "code" SET DEFAULT '';
ALTER TABLE "medicines" ALTER COLUMN "code" SET NOT NULL;
CREATE UNIQUE INDEX "medicines_code_key" ON "medicines" ("tenant_id", "code");

CREATE OR REPLACE FUNCTION medicines_assign_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  candidate text;
BEGIN
  IF NEW.code IS NOT NULL AND btrim(NEW.code) <> '' THEN
    NEW.code := upper(btrim(NEW.code));
    RETURN NEW;
  END IF;
  LOOP
    INSERT INTO medicine_code_counters (id, tenant_id, last_value) VALUES (1, NEW.tenant_id, 1)
    ON CONFLICT (tenant_id, id) DO UPDATE SET last_value = medicine_code_counters.last_value + 1
    RETURNING last_value INTO n;
    candidate := 'T' || CASE WHEN n < 100000 THEN lpad(n::text, 5, '0') ELSE n::text END;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM medicines WHERE tenant_id = NEW.tenant_id AND code = candidate);
  END LOOP;
  NEW.code := candidate;
  RETURN NEW;
END $$;

CREATE TRIGGER "medicines_assign_code" BEFORE INSERT ON "medicines" FOR EACH ROW EXECUTE FUNCTION medicines_assign_code();

-- Mã đã cấp không đổi (in trên phiếu, báo cáo, file xuất).
CREATE OR REPLACE FUNCTION medicines_code_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.code IS DISTINCT FROM OLD.code THEN RAISE EXCEPTION 'Mã thuốc không được sửa (%)', OLD.code USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "medicines_code_immutable" BEFORE UPDATE OF "code" ON "medicines" FOR EACH ROW EXECUTE FUNCTION medicines_code_immutable();
