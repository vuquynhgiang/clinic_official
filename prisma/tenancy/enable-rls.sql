-- Bật cách ly theo tenant (RLS) cho database DÙNG CHUNG nhiều tenant. KHÔNG áp cho database riêng của một tenant.
-- Chạy bằng vai trò CHỦ BẢNG sau `prisma migrate deploy` (migration đã thêm cột tenant_id). Chạy lại được.
-- Vai trò `thclinic_app` (ứng dụng) không phải chủ bảng, không BYPASSRLS; đặt mật khẩu khi triển khai:
--   ALTER ROLE thclinic_app PASSWORD '...';  rồi trỏ DATABASE_URL của app vào vai trò này.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'thclinic_app') THEN
    CREATE ROLE thclinic_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t.relname);
    EXECUTE format('CREATE POLICY tenant_isolation ON public.%I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t.relname);
  END LOOP;
END $$;

-- Điểm vào của mỗi transaction: xóa cấu hình phiên còn sót (chống rò qua pool dùng chung) rồi đặt tenant cục bộ transaction.
CREATE OR REPLACE FUNCTION app_begin(t uuid) RETURNS text LANGUAGE plpgsql AS
$$ BEGIN EXECUTE 'RESET ALL'; PERFORM set_config('app.tenant_id', t::text, true); RETURN ''; END $$;

-- Tạo dữ liệu nạp sẵn cho tenant mới bằng cách sao từ tenant mẫu (nil). Chạy bằng quyền chủ bảng để đọc dòng của tenant mẫu.
CREATE OR REPLACE FUNCTION provision_tenant(p_tenant uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO treatment_forms (code, name, note, active, sort_order, updated_at, tenant_id)
  SELECT code, name, note, active, sort_order, updated_at, p_tenant FROM treatment_forms WHERE tenant_id = '00000000-0000-0000-0000-000000000000'
  ON CONFLICT DO NOTHING;
END $$;

GRANT USAGE ON SCHEMA public TO thclinic_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO thclinic_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO thclinic_app;
-- Bảng tenant do chủ bảng quản lý (cấp tenant mới); ứng dụng chỉ được đọc.
REVOKE INSERT, UPDATE, DELETE ON tenants, tenant_domains FROM thclinic_app;
-- Danh mục tham chiếu dùng chung (không tenant_id): mọi phòng khám chỉ được ĐỌC. Nếu không, một phòng khám nhập/sửa danh mục
-- sẽ đổi dữ liệu của mọi phòng khám khác. Quản trị nền tảng nạp bằng lệnh chạy quyền quản trị (scripts/tenancy/icd10-import.mjs,
-- seed địa chỉ).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON provinces, wards, icd10_chapters, icd10_codes, national_drugs, national_drug_sync_state FROM thclinic_app;
GRANT EXECUTE ON FUNCTION app_tenant(), app_tenant_default(), app_begin(uuid) TO thclinic_app;

-- Hàm SECURITY DEFINER chép dữ liệu nạp sẵn vào MỌI tenant theo UUID tùy ý: chỉ chủ bảng (script cấp tenant) được gọi,
-- ứng dụng thì không (nếu không là một đường ghi chéo tenant). Mặc định hàm cho PUBLIC thực thi nên phải thu hồi tường minh.
REVOKE ALL ON FUNCTION provision_tenant(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION provision_tenant(uuid) FROM thclinic_app;
-- Ứng dụng không được tạo đối tượng trong schema (PostgreSQL < 15 mặc định cho PUBLIC quyền CREATE).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM thclinic_app;
