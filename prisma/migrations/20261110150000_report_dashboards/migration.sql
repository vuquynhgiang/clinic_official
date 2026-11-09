-- CreateTable
CREATE TABLE "report_dashboards" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "date_preset" VARCHAR(20),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "report_dashboards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_widgets" (
    "id" UUID NOT NULL,
    "dashboard_id" UUID NOT NULL,
    "type" VARCHAR(10) NOT NULL,
    "ref" VARCHAR(60),
    "kind" VARCHAR(10) NOT NULL DEFAULT 'auto',
    "title" VARCHAR(120),
    "body" VARCHAR(1000),
    "x" INTEGER NOT NULL DEFAULT 0,
    "y" INTEGER NOT NULL DEFAULT 1000,
    "w" INTEGER NOT NULL DEFAULT 4,
    "h" INTEGER NOT NULL DEFAULT 6,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_widgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_dashboards_owner_position_idx" ON "report_dashboards"("owner_id", "position");

-- CreateIndex
CREATE INDEX "report_widgets_dashboard_idx" ON "report_widgets"("dashboard_id");

-- CreateIndex
CREATE INDEX "report_widgets_ref_idx" ON "report_widgets"("ref");

-- AddForeignKey
ALTER TABLE "report_widgets" ADD CONSTRAINT "report_widgets_dashboard_id_fkey" FOREIGN KEY ("dashboard_id") REFERENCES "report_dashboards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Chuyển các ghim cũ của mỗi người dùng thành một dashboard "Tổng quan".
INSERT INTO "report_dashboards" ("id", "owner_id", "name", "position", "updated_at")
SELECT gen_random_uuid(), "user_id", 'Tổng quan', 0, CURRENT_TIMESTAMP FROM (SELECT DISTINCT "user_id" FROM "report_pins") u;

INSERT INTO "report_widgets" ("id", "dashboard_id", "type", "ref", "kind", "x", "y", "w", "h", "created_at")
SELECT gen_random_uuid(), d."id", 'report', p."ref", p."kind", p."x", p."y", p."w", p."h", p."created_at"
FROM "report_pins" p JOIN "report_dashboards" d ON d."owner_id" = p."user_id";

-- DropTable
DROP TABLE "report_pins";
