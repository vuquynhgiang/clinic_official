import * as Crypto from "expo-crypto";
import { adoptSession, ApiRequestError, endClinicSession, type MobileSession } from "./api";
import { clearPersonToken, getPersonToken, savePersonToken } from "./auth";

/**
 * Đăng nhập bằng tài khoản hệ thống (một email cho mọi phòng khám) và chọn phòng khám, theo khuôn OAuth 2.0 Authorization Code
 * + PKCE. Thiết kế: _bmad-output/planning-artifacts/sso-nhieu-phong-kham-thiet-ke.md (bước 5).
 *
 * 1. Đăng nhập email + mật khẩu ở Ecosystem -> phiên người (8 giờ, lưu SecureStore) và danh sách phòng khám.
 * 2. Chọn phòng khám: app sinh `code_verifier`, xin Ecosystem một mã dùng một lần kèm `code_challenge`.
 * 3. Gửi mã + `code_verifier` lên TH Clinic của phòng khám đó (`/api/auth/mobile/sso`) -> phiên như đăng nhập thường.
 * Mã lộ ra ngoài cũng vô dụng: thiếu `code_verifier` (chỉ nằm trong bộ nhớ app) thì không đổi được.
 */

const ECOSYSTEM_API_URL = (process.env.EXPO_PUBLIC_ECOSYSTEM_API_URL ?? "").trim().replace(/\/+$/, "");

/** App đã được cấu hình địa chỉ Ecosystem: hiện lựa chọn đăng nhập bằng tài khoản hệ thống. */
export const systemLoginAvailable = () => ECOSYSTEM_API_URL.length > 0;

export type Clinic = { tenant_id: string; tenant_name: string; status: string; is_owner: boolean; roles: string[]; thclinic_url: string | null };

const EXPIRED = "Phiên đăng nhập hệ thống đã hết hạn. Vui lòng đăng nhập lại.";

async function eco<T>(path: string, init: RequestInit & { personToken?: string | null } = {}): Promise<T> {
  const { personToken, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(`${ECOSYSTEM_API_URL}/${path}`, {
      ...rest,
      headers: { "content-type": "application/json", ...(personToken ? { authorization: `Bearer ${personToken}` } : {}), ...rest.headers },
    });
  } catch {
    throw new ApiRequestError(0, "Không kết nối được hệ thống quản trị.");
  }
  const body = (await response.json().catch(() => ({}))) as T & { code?: string; message?: string };
  if (!response.ok) throw new ApiRequestError(response.status, body.message ?? "Yêu cầu không thành công.", body.code);
  return body;
}

const base64url = (base64: string) => base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomToken = (bytes: number) => base64url(btoa(String.fromCharCode(...Crypto.getRandomBytes(bytes))));

/** Đăng nhập tài khoản hệ thống; trả các phòng khám vào được bằng app (có TH Clinic). */
export async function systemLogin(email: string, password: string): Promise<Clinic[]> {
  try {
    const body = await eco<{ person_token: string }>("clinic/auth/login", { method: "POST", body: JSON.stringify({ email: email.trim(), password }) });
    await savePersonToken(body.person_token);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) throw new ApiRequestError(401, "Email hoặc mật khẩu không đúng.");
    if (error instanceof ApiRequestError && error.code === "ERR_TENANT_ARCHIVED") throw new ApiRequestError(403, "Phòng khám của bạn đã bị lưu trữ.");
    throw error;
  }
  return listClinics();
}

/** Các phòng khám của phiên người đang lưu. Phiên hết hạn thì xóa và báo lỗi 401. */
export async function listClinics(): Promise<Clinic[]> {
  const personToken = await getPersonToken();
  if (!personToken) throw new ApiRequestError(401, EXPIRED);
  try {
    const body = await eco<{ memberships: Clinic[] }>("clinic/auth/memberships", { personToken });
    return body.memberships.filter((clinic) => !!clinic.thclinic_url);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) { await clearPersonToken(); throw new ApiRequestError(401, EXPIRED); }
    throw error;
  }
}

export const hasSystemSession = async () => systemLoginAvailable() && !!(await getPersonToken());

/** Vào một phòng khám bằng phiên người (không gõ mật khẩu). Phiên phòng khám đang dùng (nếu có) được thu hồi trước. */
export async function enterClinic(clinic: Clinic): Promise<void> {
  const personToken = await getPersonToken();
  if (!personToken || !clinic.thclinic_url) throw new ApiRequestError(401, EXPIRED);
  const verifier = randomToken(32);
  const challenge = base64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }));
  const state = randomToken(16);
  let redirectTo: string;
  try {
    redirectTo = (
      await eco<{ redirect_to: string }>("sso/authorize", {
        method: "POST",
        personToken,
        body: JSON.stringify({ tenant_id: clinic.tenant_id, redirect_uri: `${clinic.thclinic_url}/api/auth/sso/callback`, state, code_challenge: challenge, code_challenge_method: "S256" }),
      })
    ).redirect_to;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) { await clearPersonToken(); throw new ApiRequestError(401, EXPIRED); }
    if (error instanceof ApiRequestError && error.code === "ERR_NOT_A_MEMBER") throw new ApiRequestError(403, "Bạn không còn thuộc phòng khám này, hoặc phòng khám không còn hoạt động.");
    throw error;
  }
  const code = /[?&]code=([^&#]+)/.exec(redirectTo)?.[1];
  const returnedState = /[?&]state=([^&#]+)/.exec(redirectTo)?.[1];
  if (!code || decodeURIComponent(returnedState ?? "") !== state) throw new ApiRequestError(400, "Phản hồi đăng nhập không hợp lệ.");

  let response: Response;
  try {
    response = await fetch(`${clinic.thclinic_url}/api/auth/mobile/sso`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: decodeURIComponent(code), codeVerifier: verifier }) });
  } catch {
    throw new ApiRequestError(0, "Không kết nối được máy chủ phòng khám.");
  }
  const body = (await response.json().catch(() => ({}))) as MobileSession & { error?: { code?: string; message?: string } };
  if (!response.ok) throw new ApiRequestError(response.status, body.error?.message ?? "Không vào được phòng khám.", body.error?.code);
  await endClinicSession();
  await adoptSession(clinic.thclinic_url, body);
}
