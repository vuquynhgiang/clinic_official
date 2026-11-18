CREATE TABLE "patient_app_sync_state" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "index_cursor_at" TIMESTAMPTZ(6),
    "index_cursor_id" UUID,
    "links_cursor" BIGINT NOT NULL DEFAULT 0,
    "running_since" TIMESTAMPTZ(6),
    "last_run_at" TIMESTAMPTZ(6),
    "last_error" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "patient_app_sync_state_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "patient_app_links" (
    "link_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "patient_app_links_pkey" PRIMARY KEY ("link_id")
);

CREATE INDEX "patient_app_links_patient_idx" ON "patient_app_links"("patient_id", "status");
ALTER TABLE "patient_app_links" ADD CONSTRAINT "patient_app_links_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
