import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../lib/theme";

export type SelectModalOption = { id: string; label: string };

export function SelectModal({ visible, title, options, loading, selectedId, searchable, onSelect, onClose }: {
  visible: boolean;
  title: string;
  options: SelectModalOption[];
  loading?: boolean;
  selectedId: string | null;
  searchable?: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { tokens } = useTheme();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!searchable || !search.trim()) return options;
    const query = search.trim().toLowerCase();
    return options.filter((option) => option.label.toLowerCase().includes(query));
  }, [options, search, searchable]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: tokens.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng"><Ionicons name="close" size={24} color={tokens.muted} /></Pressable>
        </View>
        {searchable ? (
          <View style={styles.searchRow}>
            <TextInput
              value={search} onChangeText={setSearch} placeholder="Tìm kiếm..." placeholderTextColor={tokens.muted}
              style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
            />
          </View>
        ) : null}
        {loading ? (
          <ActivityIndicator color={tokens.primary} style={styles.loader} />
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={<Text style={[styles.empty, { color: tokens.muted }]}>Không có lựa chọn phù hợp.</Text>}
            renderItem={({ item }) => {
              const selected = item.id === selectedId;
              return (
                <Pressable
                  onPress={() => { onSelect(item.id); onClose(); }}
                  style={[styles.row, { borderColor: tokens.border }, selected && { backgroundColor: `${tokens.primary}0D` }]}
                >
                  <Text style={[styles.rowText, { color: tokens.text }]}>{item.label}</Text>
                  {selected ? <Ionicons name="checkmark" size={18} color={tokens.primary} /> : null}
                </Pressable>
              );
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 18, fontWeight: "700", flex: 1 },
  searchRow: { paddingHorizontal: 16, marginBottom: 8 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  loader: { paddingVertical: 40 },
  list: { paddingHorizontal: 16, paddingBottom: 16 },
  empty: { textAlign: "center", paddingVertical: 24 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1 },
  rowText: { fontSize: 14 },
});
