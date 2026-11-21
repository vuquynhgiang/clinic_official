-- Gộp nhiều tenant vào một database (kế hoạch: _bmad-output/planning-artifacts/gop-tenant-id-ke-hoach.md, bước 2).
-- Migration này chạy ở MỌI database (kể cả database riêng của một tenant): chỉ thêm cột/chỉ mục/ràng buộc theo tenant,
-- KHÔNG bật RLS (việc đó nằm ở prisma/tenancy/enable-rls.sql, chỉ áp cho database dùng chung).
-- Database riêng một tenant: không ai đặt app.tenant_id nên mọi dòng mang tenant mặc định "nil" (00000000-...).

-- Tenant của kết nối (đặt bởi app_begin trong database dùng chung); NULL nếu chưa đặt.
CREATE OR REPLACE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

-- Giá trị mặc định của cột tenant_id: tenant hiện tại, hoặc "nil" khi chạy ở database riêng không đặt tenant.
CREATE OR REPLACE FUNCTION app_tenant_default() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT COALESCE(app_tenant(), '00000000-0000-0000-0000-000000000000'::uuid) $$;

-- Đưa một bảng vào mô hình nhiều tenant. Dùng lại trong migration của bảng mới sau này; chạy lại không sao.
--  * thêm tenant_id uuid NOT NULL DEFAULT app_tenant_default() + chỉ mục;
--  * ràng buộc duy nhất trên giá trị do người dùng đặt (mã, tên, khóa idempotency...) -> duy nhất theo (tenant_id, ...);
--    chỉ mục có cột uuid (khóa ngoại tới bảng đã có tenant) giữ nguyên vì uuid đã duy nhất toàn cục;
--  * khóa chính không phải uuid (bảng một dòng id = 1, bảng cấp mã theo ngày/tiền tố) -> (tenant_id, ...).
CREATE OR REPLACE FUNCTION tenancy_adopt_table(p_table regclass) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t_name text := (SELECT relname FROM pg_class WHERE oid = p_table);
  idx record; pk record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = p_table AND attname = 'tenant_id' AND NOT attisdropped) THEN
    RETURN;
  END IF;

  EXECUTE format('ALTER TABLE %s ADD COLUMN tenant_id uuid NOT NULL DEFAULT app_tenant_default()', p_table);
  EXECUTE format('CREATE INDEX %I ON %s (tenant_id)', t_name || '_tenant_idx', p_table);

  FOR idx IN
    SELECT pg_get_indexdef(i.indexrelid) AS def, i.indexrelid::regclass::text AS name
    FROM pg_index i
    WHERE i.indrelid = p_table AND i.indisunique AND NOT i.indisprimary
      AND NOT EXISTS (
        SELECT 1 FROM unnest(i.indkey::int2[]) k(attnum) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE a.atttypid = 'uuid'::regtype AND a.attname <> 'tenant_id')
  LOOP
    EXECUTE format('DROP INDEX %s', idx.name);
    EXECUTE regexp_replace(idx.def, '\(', '(tenant_id, ');
  END LOOP;

  SELECT con.conname, array_agg(a.attname ORDER BY k.ord) AS cols, bool_and(a.atttypid = 'uuid'::regtype) AS all_uuid INTO pk
  FROM pg_constraint con
  CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
  JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
  WHERE con.conrelid = p_table AND con.contype = 'p' GROUP BY con.conname;
  IF pk.conname IS NOT NULL AND NOT pk.all_uuid THEN
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', p_table, pk.conname);
    EXECUTE format('ALTER TABLE %s ADD PRIMARY KEY (tenant_id, %s)', p_table, (SELECT string_agg(quote_ident(c), ', ') FROM unnest(pk.cols) c));
  END IF;
END $$;

-- Bảng dùng chung, không thuộc tenant nào: danh mục hành chính và ICD-10 toàn quốc.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.oid::regclass AS tbl FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname NOT IN ('_prisma_migrations', 'provinces', 'wards', 'icd10_chapters', 'icd10_codes')
  LOOP
    PERFORM tenancy_adopt_table(t.tbl);
  END LOOP;
END $$;
