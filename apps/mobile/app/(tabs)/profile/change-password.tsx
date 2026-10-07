import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../../lib/theme";
import { changePassword } from "../../../lib/account-api";
import { ApiRequestError } from "../../../lib/api";

function PasswordField({
  label, value, onChangeText, visible, onToggleVisible, tokens,
}: {
  label: string; value: string; onChangeText: (value: string) => void; visible: boolean; onToggleVisible: () => void;
  tokens: ReturnType<typeof useTheme>["tokens"];
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: tokens.text }]}>{label}</Text>
      <View style={[styles.passwordRow, { borderColor: tokens.inputBorder }]}>
        <TextInput
          secureTextEntry={!visible}
          placeholder={label}
          placeholderTextColor={tokens.muted}
          value={value}
          onChangeText={onChangeText}
          style={[styles.passwordInput, { color: tokens.text }]}
        />
        <Pressable onPress={onToggleVisible} accessibilityRole="button" accessibilityLabel={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"} hitSlop={8}>
          <Ionicons name={visible ? "eye-off-outline" : "eye-outline"} size={20} color={tokens.muted} />
        </Pressable>
      </View>
    </View>
  );
}

export default function ChangePasswordScreen() {
  const { tokens } = useTheme();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [loading, setLoading] = useState(false);

  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const tooShort = newPassword.length > 0 && newPassword.length < 12;
  const canSubmit = !loading && currentPassword.length > 0 && newPassword.length >= 12 && newPassword === confirmPassword;

  async function submit() {
    setLoading(true);
    try {
      await changePassword({ currentPassword, newPassword });
      Alert.alert("Thành công", "Đã đổi mật khẩu.", [{ text: "OK", onPress: () => router.back() }]);
    } catch (error) {
      Alert.alert("Không thể đổi mật khẩu", error instanceof ApiRequestError ? error.message : "Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <PasswordField label="Mật khẩu hiện tại" value={currentPassword} onChangeText={setCurrentPassword} visible={showCurrent} onToggleVisible={() => setShowCurrent((value) => !value)} tokens={tokens} />
        <PasswordField label="Mật khẩu mới" value={newPassword} onChangeText={setNewPassword} visible={showNew} onToggleVisible={() => setShowNew((value) => !value)} tokens={tokens} />
        {tooShort ? <Text style={[styles.hint, { color: tokens.danger }]}>Mật khẩu mới cần tối thiểu 12 ký tự.</Text> : null}
        <PasswordField label="Xác nhận mật khẩu mới" value={confirmPassword} onChangeText={setConfirmPassword} visible={showNew} onToggleVisible={() => setShowNew((value) => !value)} tokens={tokens} />
        {mismatch ? <Text style={[styles.hint, { color: tokens.danger }]}>Xác nhận mật khẩu chưa khớp.</Text> : null}

        <Pressable
          disabled={!canSubmit}
          onPress={() => void submit()}
          style={({ pressed }) => [styles.button, { backgroundColor: tokens.primary }, !canSubmit && styles.disabled, pressed && canSubmit && styles.pressed]}
        >
          <Text style={[styles.buttonText, { color: tokens.buttonText }]}>{loading ? "Đang lưu…" : "Đổi mật khẩu"}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, gap: 14 },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600" },
  passwordRow: { flexDirection: "row", alignItems: "center", borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  passwordInput: { flex: 1, paddingVertical: 12 },
  hint: { fontSize: 12, marginTop: -8 },
  button: { alignItems: "center", borderRadius: 12, padding: 14, marginTop: 8 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  disabled: { opacity: 0.5 },
  buttonText: { fontWeight: "700" },
});
