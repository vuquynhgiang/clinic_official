#!/bin/zsh
# Dựng môi trường và chạy kiểm thử SSO đầu-cuối (scripts/e2e/sso-e2e.mjs). Chạy từ thư mục gốc TH Clinic:
#
#   ECOSYSTEM_DIR=/đường/dẫn/EcosystemClinic [ECO_ENV_FILE=...] scripts/e2e/sso-e2e.sh
#
# - Ecosystem: tạo lại DB riêng `medpharma_sso_e2e` trên cụm của DB TEST (ECO_ENV_FILE, mặc định $ECOSYSTEM_DIR/.env.test;
#   tên DB trong đó phải chứa "test"), migrate, chạy bản build `apps/api/dist` ở cổng 3012.
# - TH Clinic: tạo lại DB riêng `thclinic_sso_e2e` trên cụm của DATABASE_URL trong .env.test (cụm test), bật RLS,
#   chạy dịch vụ cấp phát ở 4011 và `next dev` chế độ dùng chung ở 3021 (thư mục build .next-e2e).
# - Không đụng DB dev hay các tiến trình đang chạy ở cổng khác. Tắt cả ba dịch vụ khi xong.
# Lưu ý: `next dev` có thể thêm `.next-e2e` vào tsconfig.json; hoàn lại file đó trước khi commit.
set -e
TH_DIR=$PWD
: ${ECOSYSTEM_DIR:?Cần ECOSYSTEM_DIR (thư mục EcosystemClinic)}
ECO_ENV_FILE=${ECO_ENV_FILE:-$ECOSYSTEM_DIR/.env.test}
LOG_DIR=${LOG_DIR:-$(mktemp -d)}
ECO_PORT=3012 PROVISION_PORT=4011 TH_PORT=3021

stop_ports() { for p in $ECO_PORT $PROVISION_PORT $TH_PORT; do pids=$(lsof -tiTCP:$p -sTCP:LISTEN 2>/dev/null || true); [ -n "$pids" ] && kill $pids 2>/dev/null || true; done; }
trap stop_ports EXIT
for p in $ECO_PORT $PROVISION_PORT $TH_PORT; do lsof -tiTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && { echo "Cổng $p đang bận, dừng lại."; exit 1; }; done

# --- Ecosystem env (DB test) ---
set -a; . "$ECO_ENV_FILE"; set +a
case "$DATABASE_URL_ADMIN" in *test*) ;; *) echo "ECO_ENV_FILE phải trỏ DB test (tên chứa 'test')."; exit 1;; esac

# --- DB riêng cho e2e (tạo lại mỗi lần): TH Clinic thclinic_sso_e2e, Ecosystem medpharma_sso_e2e (cùng cụm với DB test) ---
eval "$(node "$TH_DIR/scripts/e2e/sso-e2e-db.mjs")"   # xuất TH_ADMIN_DB, TH_APP_DB, TENANT_CONFIG_KEY, PROVISION_TOKEN, DATABASE_URL_* của Ecosystem
(cd "$ECOSYSTEM_DIR/apps/api" && npx node-pg-migrate -m migrations --migration-file-language sql -d DATABASE_URL_ADMIN up >"$LOG_DIR/eco-migrate.log" 2>&1 && npx nest build >"$LOG_DIR/eco-build.log" 2>&1)
(cd "$ECOSYSTEM_DIR/apps/api" && env PORT=$ECO_PORT WEB_ORIGIN=http://localhost:3011 EXPOSE_INVITE_LINK=true EMAIL_WORKER=off CRON_WORKER=off \
  TH_CLINIC_PROVISION_URL=http://localhost:$PROVISION_PORT TH_CLINIC_PROVISION_TOKEN="$PROVISION_TOKEN" TH_CLINIC_BASE_DOMAIN=localhost \
  TH_CLINIC_PUBLIC_URL="http://{slug}.localhost:$TH_PORT" node dist/main.js >"$LOG_DIR/eco-api.log" 2>&1 &)

# --- TH Clinic: dịch vụ cấp phát + web chế độ dùng chung ---
(env TARGET_ADMIN_DATABASE_URL="$TH_ADMIN_DB" PROVISION_TOKEN="$PROVISION_TOKEN" TENANT_CONFIG_KEY="$TENANT_CONFIG_KEY" PORT=$PROVISION_PORT \
  node scripts/tenancy/provision-server.mjs >"$LOG_DIR/provision.log" 2>&1 &)
(env TENANCY_MODE=shared DATABASE_URL="$TH_APP_DB" TENANT_CONFIG_KEY="$TENANT_CONFIG_KEY" NEXT_DIST_DIR=.next-e2e \
  ECOSYSTEM_URL=http://localhost:$ECO_PORT ECOSYSTEM_PORTAL_URL=http://localhost:3011 ECOSYSTEM_SERVICE_KEY= ASSISTANT_ENABLED=false \
  npx next dev --port $TH_PORT >"$LOG_DIR/thclinic.log" 2>&1 &)

wait_for() { for i in $(seq 1 90); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "Không khởi động được: $1 (log ở $LOG_DIR)"; exit 1; }
wait_for http://localhost:$ECO_PORT/
wait_for http://localhost:$PROVISION_PORT/health
wait_for http://localhost:$TH_PORT/api/health
echo "Dịch vụ đã chạy (log: $LOG_DIR)"

ECO_API=http://localhost:$ECO_PORT ECO_ADMIN_DB="$DATABASE_URL_ADMIN" TH_ADMIN_DB="$TH_ADMIN_DB" TH_PUBLIC_URL="http://{slug}.localhost:$TH_PORT" \
  ECOSYSTEM_DIR="$ECOSYSTEM_DIR" ECO_STOP_CMD="kill \$(lsof -tiTCP:$ECO_PORT -sTCP:LISTEN)" node scripts/e2e/sso-e2e.mjs
