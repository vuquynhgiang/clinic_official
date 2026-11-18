import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, View } from "react-native";
import { Redirect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Field, Hint } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { formatPhone, isValidPhone } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { errorMessage } from "@/lib/use-load";

/** Đăng nhập bằng số điện thoại và mã OTP gửi qua SMS (chưa có tài khoản thì tự tạo khi xác thực xong). */
export default function Login() {
  const { colors } = useTheme();
  const { status, api, signedIn } = useSession();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  if (status === "signedIn") return <Redirect href="/(app)" />;

  async function sendCode() {
    if (!isValidPhone(phone)) { setError("Số điện thoại không hợp lệ. Nhập số di động 10 số, ví dụ 0901 234 567."); return; }
    setBusy(true); setError(null);
    try {
      const result = await api.requestOtp(phone);
      setStep("code"); setCode(""); setWait(result.resendAfterSeconds);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "RATE_LIMITED" && caught.retryAfterSeconds) { setStep("code"); setWait(caught.retryAfterSeconds); }
      setError(errorMessage(caught));
    } finally { setBusy(false); }
  }

  async function verify(value: string) {
    setBusy(true); setError(null);
    try {
      const result = await api.verifyOtp(phone, value);
      await signedIn(result.account.phone);
    } catch (caught) { setError(errorMessage(caught)); setCode(""); }
    finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "center", padding: 24, gap: 24 }}>
        <View style={{ alignItems: "center", gap: 12 }}>
          <Image source={require("../assets/logo/logo-mark.png")} style={{ width: 72, height: 72 }} resizeMode="contain" accessibilityLabel="Logo" />
          <AppText kind="title">TH Health</AppText>
          <AppText kind="muted" style={{ textAlign: "center" }}>Xem toa thuốc, lịch sử khám và lịch hẹn của bạn và người thân.</AppText>
        </View>
        {step === "phone" ? (
          <View style={{ gap: 16 }}>
            <Field label="Số điện thoại" value={phone} onChangeText={(value) => { setPhone(value); setError(null); }} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="0901 234 567" maxLength={20} onSubmitEditing={() => void sendCode()} />
            <Button label="Gửi mã xác thực" onPress={() => void sendCode()} loading={busy} disabled={!phone.trim()} />
          </View>
        ) : (
          <View style={{ gap: 16 }}>
            <Hint>Mã gồm 6 số đã gửi tới {formatPhone(phone)}. Mã có hiệu lực trong 5 phút.</Hint>
            <Field label="Mã xác thực" value={code} onChangeText={(value) => { const digits = value.replace(/\D/g, "").slice(0, 6); setCode(digits); setError(null); if (digits.length === 6) void verify(digits); }} keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" placeholder="••••••" maxLength={6} editable={!busy} autoFocus />
            <Button label="Xác nhận" onPress={() => void verify(code)} loading={busy} disabled={code.length !== 6} />
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Button kind="text" label="Đổi số" onPress={() => { setStep("phone"); setError(null); }} />
              <Button kind="text" label={wait > 0 ? `Gửi lại mã (${wait}s)` : "Gửi lại mã"} onPress={() => void sendCode()} disabled={wait > 0 || busy} />
            </View>
          </View>
        )}
        {error ? <Hint tone="danger">{error}</Hint> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
