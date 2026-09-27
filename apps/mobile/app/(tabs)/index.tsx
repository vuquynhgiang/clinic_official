import { SafeAreaView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../lib/theme";
export default function DashboardScreen() { const { tokens } = useTheme(); return <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}><View style={styles.content}><Text style={[styles.title, { color: tokens.text }]}>Dashboard</Text><Text style={[styles.muted, { color: tokens.muted }]}>Mobile workspace sẵn sàng kết nối dữ liệu phòng khám.</Text></View></SafeAreaView>; }
const styles = StyleSheet.create({ safe: { flex: 1 }, content: { padding: 20, paddingTop: 28, gap: 8 }, title: { fontSize: 26, fontWeight: "700" }, muted: {} });
