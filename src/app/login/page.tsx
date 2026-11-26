import { ssoConfig } from "@/server/auth/application/sso-login";
import { LoginView } from "./login-view";

/** Thông báo cho mã lỗi khi đăng nhập một lần (SSO) quay về; không lộ chi tiết kỹ thuật. */
const SSO_ERRORS: Record<string, string> = {
  state: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.",
  denied: "Đăng nhập bằng tài khoản hệ thống không thành công. Vui lòng thử lại.",
  locked: "Tài khoản của bạn ở phòng khám này đã bị khóa.",
  quota: "Phòng khám đã dùng hết số tài khoản của gói cước. Vui lòng liên hệ chủ phòng khám.",
  unavailable: "Không kết nối được hệ thống quản trị. Bạn vẫn có thể đăng nhập bằng tên và mật khẩu của phòng khám.",
  not_configured: "Phòng khám chưa bật đăng nhập bằng tài khoản hệ thống.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sso_error?: string }> }) {
  const { sso_error: ssoError } = await searchParams;
  return <LoginView ssoEnabled={ssoConfig() !== null} initialError={(ssoError && SSO_ERRORS[ssoError]) || ""} />;
}
