import { useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Pill, X } from "lucide-react-native";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

/**
 * Ảnh thuốc do phòng khám khai báo (ảnh thu nhỏ) làm biểu tượng đầu thẻ thuốc, để nhận ra thuốc bằng hình dạng và màu sắc; chưa có ảnh thì hiện biểu tượng viên thuốc.
 * Bấm vào ảnh mở cửa sổ xem ảnh lớn hơn (vuốt ngang nếu thuốc có nhiều ảnh); bấm ra ngoài hoặc nút đóng để tắt.
 */
export function MedicineThumb({ uris, size = 52, name }: { uris: string[]; size?: number; name: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const has = uris.length > 0;
  const box = { width: size, height: size, borderRadius: 14, overflow: "hidden" as const, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: `${colors.primary}1F` };
  if (!has) return <View style={box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Pill size={size * 0.46} color={colors.primary} /></View>;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Xem hình ảnh thuốc ${name}${uris.length > 1 ? `, ${uris.length} ảnh` : ""}`} hitSlop={6} style={({ pressed }) => [box, { opacity: pressed ? 0.85 : 1 }]}>
        <Image source={{ uri: uris[0] }} style={{ width: size, height: size }} resizeMode="cover" />
        {uris.length > 1 ? <View style={{ position: "absolute", right: 3, bottom: 3, minWidth: 18, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.6)" }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontFamily: FONT.bold }}>{uris.length}</Text></View> : null}
      </Pressable>
      {open ? <ImageViewer uris={uris} name={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Cửa sổ xem ảnh thuốc: nền mờ phủ kín (bấm vào đó để tắt), thẻ ảnh ở giữa vuốt ngang xem từng ảnh kèm chấm báo trang. */
function ImageViewer({ uris, name, onClose }: { uris: string[]; name: string; onClose: () => void }) {
  const { colors } = useTheme();
  const { width: screen } = useWindowDimensions();
  const size = Math.min(screen - 72, 360);
  const [index, setIndex] = useState(0);
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(event.nativeEvent.contentOffset.x / size));
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng ảnh" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.6)" }} />
        <View style={{ width: size + 24, borderRadius: 20, padding: 12, gap: 10, backgroundColor: colors.surface }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text numberOfLines={2} style={{ flex: 1, fontSize: 15, fontFamily: FONT.bold, color: colors.text }}>{name}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Đóng"><X size={22} color={colors.muted} /></Pressable>
          </View>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={settle} style={{ width: size, borderRadius: 14 }}>
            {uris.map((uri, i) => <Image key={i} source={{ uri }} accessibilityLabel={`Hình ${i + 1} của thuốc ${name}`} style={{ width: size, height: size, backgroundColor: "#FFFFFF" }} resizeMode="contain" />)}
          </ScrollView>
          {uris.length > 1 ? (
            <View style={{ flexDirection: "row", justifyContent: "center", gap: 6 }}>
              {uris.map((_, i) => <View key={i} style={{ width: i === index ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === index ? colors.primary : colors.border }} />)}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
