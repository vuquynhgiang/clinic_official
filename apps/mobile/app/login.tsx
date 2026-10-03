import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { loginMobile } from "../lib/api";
import { useTheme } from "../lib/theme";
import { StatusBar } from "expo-status-bar";

export default function LoginScreen() {
  const { tokens, mode } = useTheme();
  const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  async function submit() { setLoading(true); try { await loginMobile(username, password); router.replace("/(tabs)"); } catch (error) { Alert.alert("Đăng nhập thất bại", error instanceof Error ? error.message : "Không thể đăng nhập."); } finally { setLoading(false); } }
  const canSubmit = !loading && !!username && !!password;
  return (
    <>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={[styles.card, { backgroundColor: tokens.surface, shadowColor: tokens.primary }]}>
          <Text style={[styles.title, { color: tokens.primary }]}>TH Clinic</Text>
          <Text style={[styles.subtitle, { color: tokens.muted }]}>Đăng nhập phòng khám</Text>
          <TextInput
            autoCapitalize="none" placeholder="Tên đăng nhập" placeholderTextColor={tokens.muted} value={username} onChangeText={setUsername}
            style={[styles.input, { borderColor: tokens.inputBorder, color: tokens.text }]}
          />
          <View style={[styles.passwordRow, { borderColor: tokens.inputBorder }]}>
            <TextInput
              secureTextEntry={!showPassword} placeholder="Mật khẩu" placeholderTextColor={tokens.muted} value={password} onChangeText={setPassword}
              style={[styles.passwordInput, { color: tokens.text }]}
            />
            <Pressable
              onPress={() => setShowPassword((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              hitSlop={8}
            >
              <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={20} color={tokens.muted} />
            </Pressable>
          </View>
          <Pressable
            disabled={!canSubmit}
            onPress={() => void submit()}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: tokens.primary },
              !canSubmit && styles.disabled,
              pressed && canSubmit && styles.pressed,
            ]}
          >
            <Text style={[styles.buttonText, { color: tokens.buttonText }]}>{loading ? "Đang đăng nhập…" : "Đăng nhập"}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: "center", padding: 24 },
  card: {
    borderRadius: 20, padding: 24, gap: 12,
    shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 20, elevation: 4,
  },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.5 },
  subtitle: { marginBottom: 8 },
  input: { borderRadius: 10, borderWidth: 1, padding: 12 },
  passwordRow: { flexDirection: "row", alignItems: "center", borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  passwordInput: { flex: 1, paddingVertical: 12 },
  button: { alignItems: "center", borderRadius: 12, padding: 14 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  disabled: { opacity: 0.5 },
  buttonText: { fontWeight: "700" },
});
