import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../lib/theme";

// Không import type BottomTabBarProps từ đường dẫn nội bộ expo-router/build/... (dễ vỡ
// giữa các bản expo-router) — chỉ khai báo đúng phần props thực sự dùng tới, TypeScript
// vẫn tự kiểm tra khớp cấu trúc với props thật mà <Tabs tabBar={...}> truyền vào.
type CustomTabBarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: { navigate: (name: string, params?: object) => void };
};

const TABS = [
  { name: "patients", label: "Bệnh nhân", icon: "people-outline" as const },
  { name: "inventory", label: "Tồn kho", icon: "cube-outline" as const },
  { name: "index", label: "", icon: "home" as const },
  { name: "reminders", label: "Nhắc hẹn", icon: "calendar-outline" as const },
  { name: "profile", label: "Cá nhân", icon: "person-circle-outline" as const },
];

export function CustomTabBar({ state, navigation }: CustomTabBarProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const focusedName = state.routes[state.index]?.name;

  function handlePress(name: string) {
    navigation.navigate(name, { screen: "index" });
  }

  return (
    <View style={[styles.container, { backgroundColor: tokens.surface, borderTopColor: tokens.border, paddingBottom: Math.max(insets.bottom, 10) }]}>
      {TABS.map((tab) => {
        const focused = focusedName === tab.name;
        if (tab.name === "index") {
          return (
            <View key={tab.name} style={styles.homeSlot}>
              <Pressable
                onPress={() => handlePress(tab.name)} accessibilityRole="button" accessibilityLabel="Trang chủ"
                style={({ pressed }) => [
                  styles.homeButton,
                  { backgroundColor: tokens.primary, shadowColor: tokens.primary, borderColor: tokens.background },
                  pressed && styles.homeButtonPressed,
                ]}
              >
                <Ionicons name="home" size={26} color={tokens.buttonText} />
              </Pressable>
            </View>
          );
        }
        return (
          <Pressable key={tab.name} onPress={() => handlePress(tab.name)} accessibilityRole="button" accessibilityLabel={tab.label} style={styles.tabButton}>
            <Ionicons name={tab.icon} size={22} color={focused ? tokens.primary : tokens.muted} />
            <Text style={[styles.label, { color: focused ? tokens.primary : tokens.muted }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "flex-end", borderTopWidth: 1, paddingTop: 8 },
  tabButton: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 4 },
  label: { fontSize: 10, fontWeight: "600" },
  homeSlot: { flex: 1, alignItems: "center" },
  homeButton: {
    width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center",
    marginTop: -26, borderWidth: 4,
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 6,
  },
  homeButtonPressed: { transform: [{ scale: 0.95 }] },
});
