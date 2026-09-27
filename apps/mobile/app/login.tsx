import { useState } from "react";
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { loginMobile } from "../lib/api";
import { useTheme } from "../lib/theme";
import { StatusBar } from "expo-status-bar";

export default function LoginScreen() {
  const { tokens, mode, toggleMode } = useTheme();
  const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  async function submit() { setLoading(true); try { await loginMobile(username, password); router.replace("/(tabs)"); } catch (error) { Alert.alert("Đăng nhập thất bại", error instanceof Error ? error.message : "Không thể đăng nhập."); } finally { setLoading(false); } }
  return <><StatusBar style={mode === "dark" ? "light" : "dark"} backgroundColor={tokens.background} /><SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}><View style={[styles.card, { backgroundColor: tokens.surface }]}><View style={styles.top}><Text style={[styles.title, { color: tokens.primary }]}>TH Clinic</Text><Pressable onPress={toggleMode}><Text style={{ color: tokens.muted }}>{mode === "dark" ? "Sáng" : "Tối"}</Text></Pressable></View><Text style={[styles.subtitle, { color: tokens.muted }]}>Đăng nhập phòng khám</Text><TextInput autoCapitalize="none" placeholder="Tên đăng nhập" placeholderTextColor={tokens.muted} value={username} onChangeText={setUsername} style={[styles.input, { borderColor: tokens.inputBorder, color: tokens.text }]} /><TextInput secureTextEntry placeholder="Mật khẩu" placeholderTextColor={tokens.muted} value={password} onChangeText={setPassword} style={[styles.input, { borderColor: tokens.inputBorder, color: tokens.text }]} /><Pressable disabled={loading || !username || !password} onPress={() => void submit()} style={[styles.button, { backgroundColor: tokens.primary }, (loading || !username || !password) && styles.disabled]}><Text style={[styles.buttonText, { color: tokens.buttonText }]}>{loading ? "Đang đăng nhập…" : "Đăng nhập"}</Text></Pressable></View></SafeAreaView></>;
}
const styles = StyleSheet.create({ safe: { flex: 1, justifyContent: "center", padding: 24 }, card: { borderRadius: 16, padding: 24, gap: 12 }, top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, title: { fontSize: 28, fontWeight: "700" }, subtitle: { marginBottom: 8 }, input: { borderRadius: 8, borderWidth: 1, padding: 12 }, button: { alignItems: "center", borderRadius: 8, padding: 14 }, disabled: { opacity: 0.5 }, buttonText: { fontWeight: "700" } });
