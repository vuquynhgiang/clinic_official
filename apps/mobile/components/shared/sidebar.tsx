import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useTheme } from "../../lib/theme";
import { getDisplayName } from "../../lib/auth";
import { Avatar } from "../ui/avatar";

const PANEL_WIDTH = 260;

export function Sidebar({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { tokens } = useTheme();
  const [displayName, setDisplayName] = useState("");
  const translateX = useRef(new Animated.Value(-PANEL_WIDTH)).current;

  useEffect(() => {
    if (!visible) return;
    getDisplayName().then((name) => setDisplayName(name ?? "")).catch(() => {});
    Animated.timing(translateX, { toValue: 0, duration: 220, useNativeDriver: true }).start();
  }, [visible, translateX]);

  function handleClose() {
    Animated.timing(translateX, { toValue: -PANEL_WIDTH, duration: 180, useNativeDriver: true }).start(() => onClose());
  }

  function openMedicines() {
    handleClose();
    router.push("/(tabs)/medicines");
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.container}>
        <Pressable style={styles.backdrop} onPress={handleClose} />
        <Animated.View style={[styles.panel, { backgroundColor: tokens.surface, transform: [{ translateX }] }]}>
          <SafeAreaView style={styles.safe}>
            <View style={[styles.header, { backgroundColor: tokens.primary }]}>
              <Avatar name={displayName || "?"} size={56} />
              <Text style={[styles.name, { color: tokens.buttonText }]} numberOfLines={1}>{displayName || "Đang tải..."}</Text>
            </View>
            <View style={styles.menu}>
              <Pressable onPress={openMedicines} style={({ pressed }) => [styles.item, pressed && { backgroundColor: `${tokens.primary}0D` }]}>
                <Ionicons name="medkit-outline" size={20} color={tokens.primary} />
                <Text style={[styles.itemText, { color: tokens.text }]}>Danh mục Thuốc</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, flexDirection: "row" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  panel: { width: PANEL_WIDTH, position: "absolute", left: 0, top: 0, bottom: 0 },
  safe: { flex: 1 },
  header: { padding: 20, gap: 10 },
  name: { fontSize: 15, fontWeight: "700" },
  menu: { padding: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 12, borderRadius: 10 },
  itemText: { fontSize: 14, fontWeight: "600" },
});
