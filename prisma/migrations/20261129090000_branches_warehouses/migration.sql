-- Chi nhánh, kho, cây kho (khu vực → dãy → kệ → tầng → vị trí), điều kiện bảo quản GPP và nhật ký nhiệt độ/độ ẩm.
CREATE TABLE "branches" (
  "id" UUID NOT NULL, "code" VARCHAR(20) NOT NULL, "name" VARCHAR(200) NOT NULL, "address" VARCHAR(500), "phone" VARCHAR(30),
  "active" BOOLEAN NOT NULL DEFAULT true, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "branches_code_key" ON "branches"("code");

CREATE TABLE "warehouses" (
  "id" UUID NOT NULL, "branch_id" UUID NOT NULL, "code" VARCHAR(30) NOT NULL, "name" VARCHAR(200) NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");
CREATE INDEX "warehouses_branch_id_idx" ON "warehouses"("branch_id");
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "storage_nodes" (
  "id" UUID NOT NULL, "warehouse_id" UUID NOT NULL, "parent_id" UUID, "kind" VARCHAR(10) NOT NULL, "code" VARCHAR(30) NOT NULL, "name" VARCHAR(200), "zone_type" VARCHAR(15),
  "active" BOOLEAN NOT NULL DEFAULT true, "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "storage_nodes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storage_nodes_kind_check" CHECK ("kind" IN ('ZONE','AISLE','SHELF','LEVEL')),
  CONSTRAINT "storage_nodes_zone_type_check" CHECK (("kind" = 'ZONE' AND "zone_type" IN ('GENERAL','COOL','COLD','QUARANTINE','RETURNED','RECALL','CONTROLLED','TOXIC')) OR ("kind" <> 'ZONE' AND "zone_type" IS NULL))
);
CREATE UNIQUE INDEX "storage_nodes_parent_code_key" ON "storage_nodes"("warehouse_id", "parent_id", "code");
CREATE INDEX "storage_nodes_warehouse_kind_idx" ON "storage_nodes"("warehouse_id", "kind");
ALTER TABLE "storage_nodes" ADD CONSTRAINT "storage_nodes_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "storage_nodes" ADD CONSTRAINT "storage_nodes_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "storage_nodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "storage_climate_logs" (
  "id" UUID NOT NULL, "warehouse_id" UUID NOT NULL, "zone_id" UUID, "measured_at" TIMESTAMPTZ(6) NOT NULL,
  "temperature_c" DECIMAL(4,1), "humidity_pct" INTEGER, "note" VARCHAR(500), "recorded_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storage_climate_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storage_climate_logs_value_check" CHECK ("temperature_c" IS NOT NULL OR "humidity_pct" IS NOT NULL)
);
CREATE INDEX "storage_climate_logs_warehouse_time_idx" ON "storage_climate_logs"("warehouse_id", "measured_at");
ALTER TABLE "storage_climate_logs" ADD CONSTRAINT "storage_climate_logs_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "storage_climate_logs" ADD CONSTRAINT "storage_climate_logs_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "storage_nodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "medicines" ADD COLUMN "storage_condition" VARCHAR(10) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_storage_condition_check" CHECK ("storage_condition" IN ('NORMAL','COOL','COLD'));

-- Vị trí gắn vào tầng; bỏ unique (kho, kệ, tầng) vì một tầng nay có nhiều vị trí.
DROP INDEX "locations_warehouse_shelf_level_key";
ALTER TABLE "locations" ADD COLUMN "warehouse_id" UUID, ADD COLUMN "level_node_id" UUID, ADD COLUMN "position_code" VARCHAR(30);
CREATE UNIQUE INDEX "locations_level_position_key" ON "locations"("level_node_id", "position_code");
CREATE INDEX "locations_warehouse_id_idx" ON "locations"("warehouse_id");
ALTER TABLE "locations" ADD CONSTRAINT "locations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "locations" ADD CONSTRAINT "locations_level_node_id_fkey" FOREIGN KEY ("level_node_id") REFERENCES "storage_nodes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Gắn dữ liệu cũ: một chi nhánh mặc định, mỗi tên kho cũ thành một kho với khu vực chung KV-01, dãy D1; mỗi kệ/tầng cũ thành nút kệ/tầng, vị trí cũ thành ô "01". Giữ nguyên id và mã vị trí.
INSERT INTO "branches" ("id","code","name","updated_at")
SELECT gen_random_uuid(), 'CN-01', 'Chi nhánh chính', CURRENT_TIMESTAMP WHERE EXISTS (SELECT 1 FROM "locations");

INSERT INTO "warehouses" ("id","branch_id","code","name","updated_at")
SELECT gen_random_uuid(), (SELECT "id" FROM "branches" WHERE "code" = 'CN-01'), 'KHO-' || lpad(row_number() OVER (ORDER BY w."warehouse")::text, 2, '0'), w."warehouse", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "warehouse" FROM "locations") w;

INSERT INTO "storage_nodes" ("id","warehouse_id","parent_id","kind","code","name","zone_type","updated_at")
SELECT gen_random_uuid(), wh."id", NULL, 'ZONE', 'KV-01', 'Khu thường', 'GENERAL', CURRENT_TIMESTAMP FROM "warehouses" wh;

INSERT INTO "storage_nodes" ("id","warehouse_id","parent_id","kind","code","updated_at")
SELECT gen_random_uuid(), z."warehouse_id", z."id", 'AISLE', 'D1', CURRENT_TIMESTAMP FROM "storage_nodes" z WHERE z."kind" = 'ZONE';

INSERT INTO "storage_nodes" ("id","warehouse_id","parent_id","kind","code","updated_at")
SELECT gen_random_uuid(), a."warehouse_id", a."id", 'SHELF', s."shelf_code", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT l."warehouse", l."shelf_code" FROM "locations" l) s
JOIN "warehouses" wh ON wh."name" = s."warehouse"
JOIN "storage_nodes" a ON a."warehouse_id" = wh."id" AND a."kind" = 'AISLE';

INSERT INTO "storage_nodes" ("id","warehouse_id","parent_id","kind","code","updated_at")
SELECT gen_random_uuid(), sh."warehouse_id", sh."id", 'LEVEL', 'T' || lv."level"::text, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT l."warehouse", l."shelf_code", l."level" FROM "locations" l) lv
JOIN "warehouses" wh ON wh."name" = lv."warehouse"
JOIN "storage_nodes" sh ON sh."warehouse_id" = wh."id" AND sh."kind" = 'SHELF' AND sh."code" = lv."shelf_code";

UPDATE "locations" l SET "warehouse_id" = wh."id", "level_node_id" = lv."id", "position_code" = '01'
FROM "warehouses" wh, "storage_nodes" sh, "storage_nodes" lv
WHERE wh."name" = l."warehouse" AND sh."warehouse_id" = wh."id" AND sh."kind" = 'SHELF' AND sh."code" = l."shelf_code"
  AND lv."parent_id" = sh."id" AND lv."kind" = 'LEVEL' AND lv."code" = 'T' || l."level"::text;
