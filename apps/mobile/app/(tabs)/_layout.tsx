import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../lib/theme";

export default function TabsLayout() {
  const { tokens } = useTheme();
  return <Tabs screenOptions={{ tabBarActiveTintColor: tokens.primary, tabBarInactiveTintColor: tokens.muted, tabBarStyle: { backgroundColor: tokens.surface, borderTopColor: tokens.border }, headerStyle: { backgroundColor: tokens.surface }, headerTintColor: tokens.text }}>
    <Tabs.Screen name="index" options={{ title: "Dashboard", tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="patients" options={{ title: "Bệnh nhân", tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" color={color} size={size} /> }} />
    <Tabs.Screen name="inventory" options={{ title: "Tồn kho", tabBarIcon: ({ color, size }) => <Ionicons name="cube-outline" color={color} size={size} /> }} />
  </Tabs>;
}
