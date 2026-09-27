import { useState } from "react";
import { Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { loginMobile } from "../lib/api";

export default function LoginScreen() {
  const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [loading, setLoading] = useState(false);
  async function submit() { setLoading(true); try { await loginMobile(username, password); router.replace("/(tabs)"); } catch (error) { Alert.alert("Đăng nhập thất bại", error instanceof Error ? error.message : "Không thể đăng nhập."); } finally { setLoading(false); } }
  return <SafeAreaView style={styles.safe}><View style={styles.card}><Text style={styles.title}>TH Clinic</Text><Text style={styles.subtitle}>Đăng nhập phòng khám</Text><TextInput autoCapitalize="none" placeholder="Tên đăng nhập" value={username} onChangeText={setUsername} style={styles.input} /><TextInput secureTextEntry placeholder="Mật khẩu" value={password} onChangeText={setPassword} style={styles.input} /><Pressable disabled={loading || !username || !password} onPress={() => void submit()} style={[styles.button, (loading || !username || !password) && styles.disabled]}><Text style={styles.buttonText}>{loading ? "Đang đăng nhập…" : "Đăng nhập"}</Text></Pressable></View></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, justifyContent: "center", backgroundColor: "#f7f8fa", padding: 24 }, card: { borderRadius: 16, backgroundColor: "#fff", padding: 24, gap: 12 }, title: { color: "#b65947", fontSize: 28, fontWeight: "700" }, subtitle: { color: "#667085", marginBottom: 8 }, input: { borderColor: "#d0d5dd", borderRadius: 8, borderWidth: 1, padding: 12 }, button: { alignItems: "center", backgroundColor: "#b65947", borderRadius: 8, padding: 14 }, disabled: { opacity: 0.5 }, buttonText: { color: "#fff", fontWeight: "700" } });
