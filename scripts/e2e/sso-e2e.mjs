#!/usr/bin/env node
/**
 * Kiểm thử đầu-cuối "một tài khoản cho nhiều phòng khám" (SSO, bước 6 của
 * _bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md) qua HTTP THẬT giữa ba dịch vụ đang chạy:
 *   - Ecosystem API (DB test của Ecosystem), có TH_CLINIC_* trỏ tới dịch vụ cấp phát và TH Clinic dưới đây;
 *   - dịch vụ cấp phát TH Clinic (scripts/tenancy/provision-server.mjs);
 *   - TH Clinic chế độ dùng chung (TENANCY_MODE=shared), địa chỉ phòng khám theo TH_PUBLIC_URL.
 * Dựng môi trường và chạy: scripts/e2e/sso-e2e.sh. Không chạm DB dev/production: chỉ dùng DB truyền vào.
 *
 * Biến môi trường: ECO_API, ECO_ADMIN_DB (postgres admin của DB test Ecosystem), TH_ADMIN_DB (postgres admin của DB dùng chung
 * TH Clinic dành cho kiểm thử), TH_PUBLIC_URL (mẫu, ví dụ http://{slug}.localhost:3021).
 * Mỗi lần chạy tạo phòng khám và email mới (hậu tố ngẫu nhiên), nên chạy lại nhiều lần được.
 */
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "package.json"));
const pg = require("pg");
const argon2 = createRequire(path.join(process.env.ECOSYSTEM_DIR ?? process.cwd(), "apps/api/package.json"))("argon2");

const ECO = process.env.ECO_API.replace(/\/+$/, "");
const TH_URL = (slug) => process.env.TH_PUBLIC_URL.replace("{slug}", slug);
const RUN = randomBytes(3).toString("hex");
const PW = `Mat-khau-e2e-${RUN}`;
const STAFF_PW = `Nhan-vien-e2e-${RUN}`;
const eco = new pg.Client({ connectionString: process.env.ECO_ADMIN_DB });
const th = new pg.Client({ connectionString: process.env.TH_ADMIN_DB });

// ---------- khung kiểm thử tối giản ----------
const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ĐẠT   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    console.log(`  LỖI   ${name}\n        ${error.message}`);
  }
}
function expect(actual, expected, what) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}: mong đợi ${e}, nhận ${a}`);
}
function truthy(value, what) { if (!value) throw new Error(`${what}: mong đợi có giá trị, nhận ${JSON.stringify(value)}`); }

// ---------- HTTP ----------
async function call(url, { method = "GET", body, token, headers = {}, cookies } = {}) {
  const response = await fetch(url, {
    method, redirect: "manual",
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookies ? { cookie: cookies } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* không phải JSON */ }
  return { status: response.status, json, location: response.headers.get("location"), setCookies: response.headers.getSetCookie() };
}
const cookieHeader = (setCookies) => setCookies.map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
const param = (url, name) => new URL(url).searchParams.get(name);

// ---------- hành động ----------
const ecoLogin = (email, password = PW) => call(`${ECO}/clinic/auth/login`, { method: "POST", body: { email, password } });
const authorize = (personToken, body) => call(`${ECO}/sso/authorize`, { method: "POST", token: personToken, body });

/** Trình duyệt bấm "Đăng nhập bằng tài khoản hệ thống" ở phòng khám `slug` khi đã có phiên người ở Ecosystem. */
async function ssoWeb(slug, personToken) {
  const origin = TH_URL(slug);
  const start = await call(`${origin}/api/auth/sso/start`);
  if (start.status !== 303) throw new Error(`/start trả ${start.status}`);
  const stateCookie = cookieHeader(start.setCookies);
  const auth = await authorize(personToken, { tenant_id: param(start.location, "tenant_id"), redirect_uri: param(start.location, "redirect_uri"), state: param(start.location, "state") });
  if (auth.status !== 200) return { failedAt: "authorize", status: auth.status, code: auth.json?.code };
  const back = await call(auth.json.redirect_to, { cookies: stateCookie });
  return { callbackUrl: auth.json.redirect_to, stateCookie, location: back.location, cookies: cookieHeader(back.setCookies), raw: back };
}
const session = async (slug, cookies) => (await call(`${TH_URL(slug)}/api/auth/session`, { cookies })).json;

async function seedPlatform() {
  const email = `e2e-admin-${RUN}@x.vn`;
  const hash = await argon2.hash(PW);
  await eco.query(`INSERT INTO platform_users (email, password_hash, role) VALUES ($1, $2, 'SUPER_ADMIN')`, [email, hash]);
  const plan = (await eco.query(`INSERT INTO plans (code, version, name, price) VALUES ($1, 1, 'E2E SSO', 1000) RETURNING id`, [`E2E_${RUN}`])).rows[0].id;
  for (const flag of ["ALLOW_MOBILE", "ALLOW_ASSISTANT", "ALLOW_INVENTORY"]) await eco.query(`INSERT INTO plan_features (plan_id, feature_flag, enabled) VALUES ($1, $2, true)`, [plan, flag]);
  const login = await call(`${ECO}/admin/auth/login`, { method: "POST", body: { email, password: PW } });
  truthy(login.json?.access_token, "đăng nhập super admin");
  return { adminToken: login.json.access_token, plan };
}
async function createClinic(adminToken, plan, name, slug, ownerEmail) {
  const res = await call(`${ECO}/admin/tenants`, { method: "POST", token: adminToken, body: { name, plan_id: plan, owner_email: ownerEmail, slug } });
  if (res.status !== 201) throw new Error(`tạo phòng khám ${slug}: ${res.status} ${JSON.stringify(res.json)}`);
  return { id: res.json.id, slug, inviteToken: param(res.json.invite_link, "token") };
}
const accept = (token, password) => call(`${ECO}/invitations/accept`, { method: "POST", body: { token, password } });

// ---------- kịch bản ----------
async function main() {
  await eco.connect();
  await th.connect();
  const X = `bacsi-${RUN}@e2e.vn`; // một người, làm chủ hai phòng khám A và B
  const Z = `khac-${RUN}@e2e.vn`; // chủ phòng khám C (người khác)
  const S = `nhanvien-${RUN}@e2e.vn`; // nhân viên của A
  const { adminToken, plan } = await seedPlatform();
  const A = await createClinic(adminToken, plan, `PK A ${RUN}`, `e2ea${RUN}`, X);
  const B = await createClinic(adminToken, plan, `PK B ${RUN}`, `e2eb${RUN}`, X);
  const C = await createClinic(adminToken, plan, `PK C ${RUN}`, `e2ec${RUN}`, Z);

  console.log(`\nKiểm thử SSO đầu-cuối (lần chạy ${RUN})\n\n1. Cấp phát và kích hoạt`);
  await check("chủ kích hoạt A bằng mật khẩu mới: TH Clinic được cấp phát, trả địa chỉ và tên admin@slug", async () => {
    const res = await accept(A.inviteToken, PW);
    expect(res.status, 200, "kích hoạt");
    expect(res.json.login_url, TH_URL(A.slug), "địa chỉ phòng khám");
    expect(res.json.login_username, `admin@${A.slug}`, "tên đăng nhập");
  });
  await check("cùng người kích hoạt B bằng mật khẩu ĐANG DÙNG (không đặt lại); sai mật khẩu thì bị từ chối", async () => {
    expect((await accept(B.inviteToken, "sai-mat-khau-hoan-toan")).status, 401, "mật khẩu sai");
    const res = await accept(B.inviteToken, PW);
    expect(res.status, 200, "kích hoạt");
    expect(res.json.login_username, `admin@${B.slug}`, "tên đăng nhập");
  });
  await check("C (người khác) kích hoạt", async () => expect((await accept(C.inviteToken, PW)).status, 200, "kích hoạt"));
  await check("tài khoản admin của A và B đã liên kết đúng thành viên chủ bên Ecosystem", async () => {
    for (const clinic of [A, B]) {
      const member = (await eco.query("SELECT id FROM tenant_users WHERE tenant_id = $1 AND is_owner", [clinic.id])).rows[0].id;
      const account = (await th.query("SELECT external_subject FROM doctor_accounts WHERE tenant_id = $1 AND username = 'admin'", [clinic.id])).rows[0];
      expect(account?.external_subject, member, `external_subject của ${clinic.slug}`);
    }
  });

  console.log("\n2. Một lần đăng nhập, nhiều phòng khám (web)");
  let personToken, sessionA, sessionB, firstA;
  await check("đăng nhập Ecosystem một lần: phải chọn phòng khám, danh sách có A và B kèm địa chỉ TH Clinic", async () => {
    const res = await ecoLogin(X);
    expect(res.json?.requires_selection, true, "requires_selection");
    personToken = res.json.person_token;
    expect(res.json.memberships.map((m) => m.tenant_id).sort(), [A.id, B.id].sort(), "phòng khám");
    const list = await call(`${ECO}/clinic/auth/memberships`, { token: personToken });
    expect(list.json.memberships.map((m) => m.thclinic_url).sort(), [TH_URL(A.slug), TH_URL(B.slug)].sort(), "địa chỉ");
  });
  await check("vào A bằng SSO: đăng nhập vào đúng tài khoản admin (không sinh tài khoản thứ hai)", async () => {
    firstA = await ssoWeb(A.slug, personToken);
    expect(firstA.location, `${TH_URL(A.slug)}/`, "chuyển về trang chủ");
    sessionA = firstA.cookies;
    expect((await session(A.slug, sessionA)).authenticated, true, "phiên A");
    const owner = (await th.query("SELECT a.username FROM auth_sessions s JOIN doctor_accounts a ON a.id = s.doctor_id WHERE s.tenant_id = $1 ORDER BY s.created_at DESC LIMIT 1", [A.id])).rows[0];
    expect(owner?.username, "admin", "phiên thuộc tài khoản");
    expect(Number((await th.query("SELECT count(*) FROM doctor_accounts WHERE tenant_id = $1", [A.id])).rows[0].count), 1, "số tài khoản ở A");
  });
  await check("đổi sang B không gõ lại mật khẩu (dùng lại phiên người)", async () => {
    const res = await ssoWeb(B.slug, personToken);
    expect(res.location, `${TH_URL(B.slug)}/`, "chuyển về trang chủ");
    sessionB = res.cookies;
    expect((await session(B.slug, sessionB)).authenticated, true, "phiên B");
  });
  await check("dữ liệu tách biệt: bệnh nhân tạo ở A không thấy ở B; cookie phiên của A không dùng được ở B", async () => {
    const name = `Bệnh nhân E2E ${RUN}`;
    const created = await call(`${TH_URL(A.slug)}/api/clinical/patients`, { method: "POST", cookies: sessionA, headers: { origin: TH_URL(A.slug), "idempotency-key": `e2e-${RUN}` }, body: { fullName: name, gender: "Nam" } });
    if (created.status !== 201) throw new Error(`tạo bệnh nhân ở A: ${created.status} ${JSON.stringify(created.json)}`);
    const q = `/api/clinical/patients?q=${encodeURIComponent(name)}`;
    const inA = await call(`${TH_URL(A.slug)}${q}`, { cookies: sessionA });
    const inB = await call(`${TH_URL(B.slug)}${q}`, { cookies: sessionB });
    expect(JSON.stringify(inA.json).includes(name), true, "A thấy bệnh nhân");
    expect(JSON.stringify(inB.json).includes(name), false, "B không thấy bệnh nhân của A");
    expect((await session(B.slug, sessionA)).authenticated, false, "cookie A ở tên miền B");
  });

  console.log("\n3. Tấn công và dùng sai");
  await check("state không khớp cookie: từ chối", async () => {
    const res = await call(firstA.callbackUrl, { cookies: "thclinic_sso_state=khong-khop" });
    expect(res.location, `${TH_URL(A.slug)}/login?sso_error=state`, "chuyển hướng");
  });
  await check("phát lại đúng URL callback (cùng state): mã đã dùng nên bị từ chối", async () => {
    const res = await call(firstA.callbackUrl, { cookies: firstA.stateCookie });
    expect(res.location, `${TH_URL(A.slug)}/login?sso_error=denied`, "chuyển hướng");
  });
  await check("mã của A đem nộp ở B: bị từ chối, và mã bị đốt nên A cũng không dùng được nữa", async () => {
    const startA = await call(`${TH_URL(A.slug)}/api/auth/sso/start`);
    const auth = await authorize(personToken, { tenant_id: A.id, redirect_uri: param(startA.location, "redirect_uri"), state: param(startA.location, "state") });
    const code = param(auth.json.redirect_to, "code");
    const startB = await call(`${TH_URL(B.slug)}/api/auth/sso/start`);
    const atB = await call(`${TH_URL(B.slug)}/api/auth/sso/callback?code=${code}&state=${param(startB.location, "state")}`, { cookies: cookieHeader(startB.setCookies) });
    expect(atB.location, `${TH_URL(B.slug)}/login?sso_error=denied`, "nộp ở B");
    const atA = await call(auth.json.redirect_to, { cookies: cookieHeader(startA.setCookies) });
    expect(atA.location, `${TH_URL(A.slug)}/login?sso_error=denied`, "nộp lại ở A");
  });
  await check("authorize từ chối: redirect_uri của phòng khám khác hoặc lạ, phòng khám không thuộc về, token giả", async () => {
    const base = { tenant_id: A.id, state: "state-0123456789abcdef" };
    expect((await authorize(personToken, { ...base, redirect_uri: `${TH_URL(B.slug)}/api/auth/sso/callback` })).status, 400, "callback của B cho A");
    expect((await authorize(personToken, { ...base, redirect_uri: "https://evil.example/api/auth/sso/callback" })).status, 400, "địa chỉ lạ");
    expect((await authorize(personToken, { tenant_id: C.id, state: base.state, redirect_uri: `${TH_URL(C.slug)}/api/auth/sso/callback` })).status, 403, "phòng khám C");
    expect((await authorize(`${personToken}x`, { ...base, redirect_uri: `${TH_URL(A.slug)}/api/auth/sso/callback` })).status, 401, "token sửa");
  });
  await check("đổi mã trực tiếp ở Ecosystem bằng khóa dịch vụ sai: từ chối", async () => {
    const res = await call(`${ECO}/sso/token`, { method: "POST", headers: { "x-service-key": "khoa-gia-mao-0000000000" }, body: { code: "x".repeat(43), redirect_uri: `${TH_URL(A.slug)}/api/auth/sso/callback` } });
    expect(res.status, 401, "trạng thái");
  });

  console.log("\n4. App mobile (PKCE)");
  await check("đổi mã với code_verifier sai: từ chối; đúng: nhận token và gọi được API bằng Bearer", async () => {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const issue = async () => param((await authorize(personToken, { tenant_id: A.id, redirect_uri: `${TH_URL(A.slug)}/api/auth/sso/callback`, state: "mobile-state-0123456789", code_challenge: challenge, code_challenge_method: "S256" })).json.redirect_to, "code");
    const wrong = await call(`${TH_URL(A.slug)}/api/auth/mobile/sso`, { method: "POST", body: { code: await issue(), codeVerifier: randomBytes(32).toString("base64url") } });
    expect(wrong.status, 401, "verifier sai");
    const ok = await call(`${TH_URL(A.slug)}/api/auth/mobile/sso`, { method: "POST", body: { code: await issue(), codeVerifier: verifier } });
    expect(ok.status, 200, "verifier đúng");
    const api = await call(`${TH_URL(A.slug)}/api/clinical/patients`, { token: ok.json.accessToken });
    expect(api.status, 200, "gọi API bằng Bearer");
  });

  console.log("\n5. Khóa nhân viên");
  let staffSession, staffMemberId, ownerClinicToken;
  await check("chủ A mời nhân viên S; S kích hoạt rồi vào A bằng SSO: TH Clinic tự tạo tài khoản liên kết, vai trò DOCTOR", async () => {
    ownerClinicToken = (await call(`${ECO}/clinic/auth/select`, { method: "POST", token: personToken, body: { tenant_id: A.id } })).json.access_token;
    const branches = await call(`${ECO}/clinic/branches`, { token: ownerClinicToken });
    const hq = (branches.json.items ?? branches.json).find((b) => b.is_headquarters)?.id;
    truthy(hq, "chi nhánh trụ sở");
    const invite = await call(`${ECO}/clinic/staff`, { method: "POST", token: ownerClinicToken, body: { email: S, roles: ["DOCTOR"], branch_ids: [hq] } });
    expect(invite.status, 201, "mời");
    staffMemberId = invite.json.id;
    expect((await accept(param(invite.json.invite_link, "token"), STAFF_PW)).status, 200, "kích hoạt");
    const res = await ssoWeb(A.slug, (await ecoLogin(S, STAFF_PW)).json.person_token);
    expect(res.location, `${TH_URL(A.slug)}/`, "vào A");
    staffSession = res.cookies;
    const account = (await th.query("SELECT username, roles, is_owner FROM doctor_accounts WHERE tenant_id = $1 AND external_subject = $2", [A.id, staffMemberId])).rows[0];
    expect([account?.username, account?.roles, account?.is_owner], [`nhanvien-${RUN}`, ["DOCTOR"], false], "tài khoản tạo lúc vào lần đầu");
  });
  await check("khóa S ở Ecosystem: SSO vào A bị từ chối ngay; phiên A đang mở bị cắt ở lần đồng bộ kế tiếp; chủ không ảnh hưởng", async () => {
    expect((await call(`${ECO}/clinic/staff/${staffMemberId}`, { method: "PATCH", token: ownerClinicToken, body: { status: "DISABLED" } })).status, 200, "khóa");
    const sToken = (await ecoLogin(S, STAFF_PW));
    expect(sToken.status, 401, "S không còn phòng khám nào để đăng nhập");
    // Đồng bộ chạy khi bản chụp cũ hơn 10 phút: giả lập đã qua 10 phút thay vì chờ.
    await th.query("UPDATE doctor_accounts SET roles_synced_at = now() - interval '11 minutes' WHERE tenant_id = $1 AND external_subject = $2", [A.id, staffMemberId]);
    const refreshed = await call(`${TH_URL(A.slug)}/api/auth/refresh`, { method: "POST", cookies: staffSession, headers: { origin: TH_URL(A.slug) } });
    expect(refreshed.status, 401, "làm mới phiên của S");
    expect((await th.query("SELECT active FROM doctor_accounts WHERE tenant_id = $1 AND external_subject = $2", [A.id, staffMemberId])).rows[0].active, false, "tài khoản S ở TH Clinic");
    expect((await session(A.slug, sessionA)).authenticated, true, "phiên của chủ ở A");
    expect((await session(B.slug, sessionB)).authenticated, true, "phiên của chủ ở B");
  });

  console.log("\n6. Ecosystem ngừng hoạt động");
  await check("tắt Ecosystem: phiên đang mở vẫn làm việc; đăng nhập cục bộ admin@slug vẫn vào được; SSO báo không kết nối được", async () => {
    if (!process.env.ECO_STOP_CMD) throw new Error("bỏ qua: chưa đặt ECO_STOP_CMD");
    const { execSync } = await import("node:child_process");
    execSync(process.env.ECO_STOP_CMD, { stdio: "ignore" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const work = await call(`${TH_URL(A.slug)}/api/clinical/patients`, { cookies: sessionA });
    expect(work.status, 200, "phiên đang mở");
    const local = await call(`${TH_URL(B.slug)}/api/auth/login`, { method: "POST", headers: { origin: TH_URL(B.slug) }, body: { username: `admin@${B.slug}`, password: PW } });
    expect(local.status, 200, "đăng nhập cục bộ");
    const start = await call(`${TH_URL(A.slug)}/api/auth/sso/start`);
    const back = await call(`${TH_URL(A.slug)}/api/auth/sso/callback?code=${"x".repeat(43)}&state=${param(start.location, "state")}`, { cookies: cookieHeader(start.setCookies) });
    expect(back.location, `${TH_URL(A.slug)}/login?sso_error=unavailable`, "SSO khi Ecosystem tắt");
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} kịch bản đạt.`);
  await eco.end();
  await th.end();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (error) => {
  console.error(`\nDừng giữa chừng: ${error.message}`);
  await eco.end().catch(() => {});
  await th.end().catch(() => {});
  process.exit(1);
});
