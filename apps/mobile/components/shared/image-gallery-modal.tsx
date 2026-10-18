import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { AuthImage } from "../ui/auth-image";

export type GalleryImage = { key: string; path: string };

/** Popup xem ảnh toàn màn hình: vuốt trái/phải để chuyển giữa các ảnh, hiện số thứ tự "1/3". */
export function ImageGalleryModal({ visible, images, startIndex = 0, onClose }: {
  visible: boolean; images: GalleryImage[]; startIndex?: number; onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  const listRef = useRef<FlatList<GalleryImage>>(null);

  useEffect(() => {
    if (visible) setIndex(startIndex);
  }, [visible, startIndex]);

  function onScrollEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / width));
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        {visible ? (
          <FlatList
            ref={listRef}
            data={images}
            keyExtractor={(item) => item.key}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={Math.min(startIndex, Math.max(images.length - 1, 0))}
            getItemLayout={(_, itemIndex) => ({ length: width, offset: width * itemIndex, index: itemIndex })}
            onMomentumScrollEnd={onScrollEnd}
            renderItem={({ item }) => (
              <Pressable style={{ width }} onPress={onClose} accessibilityLabel="Đóng ảnh">
                <View style={styles.page}>
                  <AuthImage path={item.path} style={styles.image} resizeMode="contain" />
                </View>
              </Pressable>
            )}
          />
        ) : null}
        <View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <Text style={styles.counter}>{images.length > 1 ? `${index + 1}/${images.length}` : ""}</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Đóng" style={styles.close}>
            <X size={22} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)" },
  page: { flex: 1, alignItems: "center", justifyContent: "center" },
  image: { width: "100%", height: "78%" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20 },
  counter: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" },
});
