import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useTheme } from "../../lib/theme";

export default function TabsLayout() {
  const { tokens, mode } = useTheme();
  return <><StatusBar style={mode === "dark" ? "light" : "dark"} backgroundColor={tokens.surface} /><Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: tokens.primary, tabBarInactiveTintColor: tokens.muted, tabBarStyle: { backgroundColor: tokens.surface, borderTopColor: tokens.border } }}>
    <Tabs.Screen name="index" options={{ title: "Dashboard", tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="patients" options={{ title: "Bệnh nhân", tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="inventory" options={{ title: "Tồn kho", tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="medicines" options={{ title: "Thuốc", tabBarIcon: ({ color, size }) => <Ionicons name="medkit-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="profile" options={{ title: "Cá nhân", tabBarIcon: ({ color, size }) => <Ionicons name="person-circle-outline" color={color} size={size} /> }} />
  </Tabs></>;
}
