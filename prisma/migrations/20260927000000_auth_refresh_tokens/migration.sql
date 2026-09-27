ALTER TABLE "auth_sessions"
  ADD COLUMN "refresh_token_hash" CHAR(64),
  ADD COLUMN "token_family_id" UUID,
  ADD COLUMN "access_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "refresh_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "rotated_at" TIMESTAMPTZ(6);
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");
CREATE INDEX "auth_sessions_family_idx" ON "auth_sessions"("token_family_id", "revoked_at");
