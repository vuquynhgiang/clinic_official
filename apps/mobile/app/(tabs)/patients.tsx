import { SafeAreaView, StyleSheet, Text, View } from "react-native";
export default function PatientsScreen() { return <SafeAreaView style={styles.safe}><View style={styles.content}><Text style={styles.title}>Bệnh nhân</Text><Text style={styles.muted}>Màn hình danh sách bệnh nhân sẽ dùng chung API clinical hiện tại.</Text></View></SafeAreaView>; }
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: "#f7f8fa" }, content: { padding: 20, gap: 8 }, title: { color: "#101828", fontSize: 26, fontWeight: "700" }, muted: { color: "#667085" } });
