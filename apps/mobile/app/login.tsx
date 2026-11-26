import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Dimensions, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableWithoutFeedback, View, type TextInputProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { ArrowRight, Check, Eye, EyeOff, Lock, Mail, User } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { loginMobile } from "../lib/api";
import { enterClinic, systemLogin, systemLoginAvailable } from "../lib/ecosystem-sso";
import { useTheme } from "../lib/theme";
import { LogoMark } from "../components/shared/logo-mark";

const REMEMBER_KEY = "thclinic.mobile.remembered-username";

// Ảnh hero 850x815: thẻ trắng bắt đầu ở 755px và thụt vào 33px hai bên (cổng từ homecare)
const SCREEN_WIDTH = Dimensions.get("window").width;
const SCALE = SCREEN_WIDTH / 850;
const HERO_HEIGHT = 815 * SCALE;
const CARD_TOP = 755 * SCALE;
const CARD_INSET = 33 * SCALE;

const Palette = {
  light: { bg: "#FCFAF6", card: "#FFFFFF", text: "#0F2F2A", muted: "#5F7470", line: "#DCE6E3", accent: "#159B72", heading: "#0F2F2A", placeholder: "#94A3B8", field: "#FFFFFF" },
  dark: { bg: "#0B0F19", card: "#111827", text: "#D9E0E8", muted: "#94A3B8", line: "#334155", accent: "#75C6C0", heading: "#D9E0E8", placeholder: "#64748B", field: "#0B0F19" },
};

function LoginField({ label, prefix, suffix, w, ...inputProps }: TextInputProps & { label: string; prefix: ReactNode; suffix?: ReactNode; w: typeof Palette.light }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: w.text }]}>{label}</Text>
      <View style={[styles.field, { borderColor: w.line, backgroundColor: w.field }]}>
        {prefix}
        <TextInput style={[styles.fieldInput, { color: w.text }]} placeholderTextColor={w.placeholder} {...inputProps} />
        {suffix}
      </View>
    </View>
  );
}

export default function LoginScreen() {
  const { mode } = useTheme();
  const isDark = mode === "dark";
  const w = isDark ? Palette.dark : Palette.light;
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  // Tài khoản hệ thống: một email cho mọi phòng khám (SSO). Tài khoản phòng khám: tên@phòng-khám như trước.
  const [system, setSystem] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(REMEMBER_KEY).then((saved) => { if (saved) { setUsername(saved); setRemember(true); } }).catch(() => {});
  }, []);

  async function submit() {
    setLoading(true);
    try {
      if (system) {
        const clinics = await systemLogin(username, password);
        if (remember) await AsyncStorage.setItem(REMEMBER_KEY, username).catch(() => {});
        else await AsyncStorage.removeItem(REMEMBER_KEY).catch(() => {});
        if (clinics.length === 0) { Alert.alert("Chưa có phòng khám", "Tài khoản của bạn chưa thuộc phòng khám nào dùng được trên app."); return; }
        if (clinics.length === 1) { await enterClinic(clinics[0]); router.replace("/(tabs)"); return; }
        router.replace("/chon-don-vi");
        return;
      }
      await loginMobile(username, password);
      if (remember) await AsyncStorage.setItem(REMEMBER_KEY, username).catch(() => {});
      else await AsyncStorage.removeItem(REMEMBER_KEY).catch(() => {});
      router.replace("/(tabs)");
    } catch (error) { Alert.alert("Đăng nhập thất bại", error instanceof Error ? error.message : "Không thể đăng nhập."); } finally { setLoading(false); }
  }
  const canSubmit = !loading && !!username && !!password;

  return (
    <View style={[styles.flex, { backgroundColor: w.bg }]}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
            <View style={[styles.flexGrow, { backgroundColor: w.bg }]}>
              <Image source={isDark ? require("../assets/homecare/login-footer-dark.jpg") : require("../assets/homecare/login-footer.jpg")} style={{ position: "absolute", left: 0, right: 0, bottom: 0, width: SCREEN_WIDTH, height: 295 * SCALE }} resizeMode="cover" />

              <View style={{ height: HERO_HEIGHT }}>
                <Image source={isDark ? require("../assets/homecare/login-hero-dark.jpg") : require("../assets/homecare/login-hero.jpg")} style={{ position: "absolute", top: 0, width: SCREEN_WIDTH, height: HERO_HEIGHT }} resizeMode="cover" />
                <View style={{ position: "absolute", top: insets.top + 36, left: 28, alignItems: "center" }}>
                  <LogoMark width={110} />
                  <Text style={[styles.brand, { color: w.accent, marginTop: 8 }]}>TH CLINIC</Text>
                  <Text style={[styles.subtitle, { color: w.muted }]}>Đăng nhập phòng khám</Text>
                </View>
              </View>

              <View style={[styles.card, { marginTop: -(HERO_HEIGHT - CARD_TOP), marginHorizontal: CARD_INSET, backgroundColor: w.card, borderRadius: 60 * SCALE, shadowOpacity: isDark ? 0 : 0.08 }]}>
                <LoginField
                  w={w} label={system ? "Email" : "Tên đăng nhập"} placeholder={system ? "Nhập email" : "Nhập tên đăng nhập"} value={username} onChangeText={setUsername}
                  autoCapitalize="none" autoCorrect={false} keyboardType={system ? "email-address" : "default"} editable={!loading}
                  prefix={system ? <Mail size={19} color={w.muted} /> : <User size={19} color={w.muted} />}
                />
                <LoginField
                  w={w} label="Mật khẩu" placeholder="Nhập mật khẩu" value={password} onChangeText={setPassword}
                  secureTextEntry={!showPassword} editable={!loading} returnKeyType="go" onSubmitEditing={() => { if (canSubmit) void submit(); }}
                  prefix={<Lock size={19} color={w.muted} />}
                  suffix={
                    <Pressable onPress={() => setShowPassword((value) => !value)} hitSlop={8} accessibilityRole="button" accessibilityLabel={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                      {showPassword ? <EyeOff size={20} color={w.muted} /> : <Eye size={20} color={w.muted} />}
                    </Pressable>
                  }
                />

                <View style={styles.rememberRow}>
                  <Pressable onPress={() => setRemember((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: remember }} style={styles.rememberBtn}>
                    <View style={[styles.checkbox, { borderColor: remember ? w.accent : w.line, backgroundColor: remember ? w.accent : "transparent" }]}>
                      {remember ? <Check size={14} color="#FFFFFF" strokeWidth={3} /> : null}
                    </View>
                    <Text style={[styles.rememberText, { color: w.text }]}>Ghi nhớ đăng nhập</Text>
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => void submit()} disabled={!canSubmit}
                  style={({ pressed }) => [styles.button, { backgroundColor: w.accent, shadowColor: w.accent, opacity: !canSubmit && !loading ? 0.5 : loading ? 0.7 : pressed ? 0.9 : 1 }]}
                >
                  {loading ? <ActivityIndicator color="#FFFFFF" /> : (
                    <>
                      <Text style={styles.buttonText}>Đăng nhập</Text>
                      <View style={styles.arrow}><ArrowRight size={20} color={w.accent} /></View>
                    </>
                  )}
                </Pressable>

                {systemLoginAvailable() ? (
                  <Pressable onPress={() => setSystem((value) => !value)} disabled={loading} hitSlop={8} accessibilityRole="button" style={styles.switchMode}>
                    <Text style={[styles.switchModeText, { color: w.accent }]}>
                      {system ? "Đăng nhập bằng tài khoản phòng khám" : "Đăng nhập bằng tài khoản hệ thống"}
                    </Text>
                  </Pressable>
                ) : null}

                <View style={styles.noteRow}>
                  <View style={[styles.noteLine, { backgroundColor: w.line }]} />
                  <Lock size={13} color={w.muted} />
                  <Text style={[styles.noteText, { color: w.muted }]}>Chỉ dành cho nhân viên được cấp quyền</Text>
                  <View style={[styles.noteLine, { backgroundColor: w.line }]} />
                </View>
              </View>

              <Text style={[styles.copyright, { color: w.muted, paddingBottom: 150 * SCALE }]}>© {new Date().getFullYear()} TH Clinic. Bảo lưu mọi quyền.</Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexGrow: { flexGrow: 1 },
  scroll: { flexGrow: 1 },
  brand: { fontSize: 20, letterSpacing: 2, fontWeight: "800" },
  subtitle: { fontSize: 15, marginTop: 8 },
  card: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, shadowColor: "#0F2F2A", shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  fieldWrap: { marginBottom: 16 },
  fieldLabel: { fontSize: 14, fontWeight: "800", marginBottom: 8, marginLeft: 4 },
  field: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, height: 52, borderRadius: 18, borderWidth: 1 },
  fieldInput: { flex: 1, fontSize: 16 },
  rememberRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 24, marginTop: 4 },
  rememberBtn: { flexDirection: "row", alignItems: "center", gap: 10 },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  rememberText: { fontSize: 15, fontWeight: "700" },
  button: { height: 56, borderRadius: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  buttonText: { fontSize: 19, fontWeight: "800", color: "#FFFFFF" },
  arrow: { position: "absolute", right: 8, width: 40, height: 40, borderRadius: 20, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  switchMode: { alignItems: "center", marginTop: 18 },
  switchModeText: { fontSize: 15, fontWeight: "700" },
  noteRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 24, gap: 12 },
  noteLine: { flex: 1, height: 1 },
  noteText: { fontSize: 13 },
  copyright: { textAlign: "center", fontSize: 13, marginTop: 24, paddingHorizontal: 32 },
});
