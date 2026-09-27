import { Tabs } from "expo-router";
export default function TabsLayout() { return <Tabs><Tabs.Screen name="index" options={{ title: "Dashboard" }} /><Tabs.Screen name="patients" options={{ title: "Bệnh nhân" }} /></Tabs>; }
