import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HeaderActions } from "@/components/header-actions";
import { useTheme } from "@/lib/theme";

const SLIDES = [
  { key: "health", source: require("../assets/banners/banner-health.png"), label: "Sức khỏe của bạn là ưu tiên hàng đầu. Khám phá ngay", go: () => router.navigate("/(app)/records") },
  { key: "medicine", source: require("../assets/banners/banner-medicine.png"), label: "Đừng quên lịch uống thuốc hôm nay. Xem lịch uống thuốc", go: () => router.navigate("/(app)/prescriptions") },
  { key: "revisit", source: require("../assets/banners/banner-revisit.png"), label: "Đã đến lúc kiểm tra sức khỏe. Xem lịch tái khám", go: () => router.navigate({ pathname: "/(app)/records", params: { revisit: "1" } }) },
] as const;
/** Ảnh banner 698 x 224 px. */
const RATIO = 224 / 698;
const AUTO_MS = 4500;
/** Vòng lặp vô hạn: thêm bản sao banner cuối ở đầu và banner đầu ở cuối rồi nhảy (không hoạt ảnh) về bản thật khi trượt tới bản sao. */
const LOOP = [SLIDES[SLIDES.length - 1], ...SLIDES, SLIDES[0]] as const;
const realIndex = (position: number) => (position - 1 + SLIDES.length) % SLIDES.length;

/**
 * Đầu Home: chuông thông báo, logo mở menu và dải banner tràn hết bề ngang màn hình (ba mẫu: chăm sóc sức khỏe, nhắc uống thuốc, lịch tái khám).
 * Ba gạch chỉ trang nằm đè lên đáy banner. Chạy vòng tròn (cuối nối với đầu), tự trượt mỗi vài giây khi tab Home đang hiện,
 * vuốt tay để xem ngay (tạm dừng tự trượt trong lúc vuốt). Bấm vào banner mở màn tương ứng.
 */
export function HomeTop() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  const height = screen * RATIO;
  const scroll = useRef<ScrollViewInstance>(null);
  const position = useRef(1); // vị trí trong LOOP (1 là banner thật đầu tiên)
  const dragging = useRef(false);
  const [active, setActive] = useState(0);

  const jump = useCallback((to: number) => {
    position.current = to;
    setActive(realIndex(to));
    scroll.current?.scrollTo({ x: to * screen, animated: false });
  }, [screen]);

  const goTo = useCallback((to: number) => { scroll.current?.scrollTo({ x: to * screen, animated: true }); position.current = to; setActive(realIndex(to)); }, [screen]);

  // Bắt đầu ở banner thật đầu tiên (bỏ qua bản sao ở đầu).
  useEffect(() => { jump(1); }, [jump]);

  // Tự trượt chỉ khi tab Home đang được xem; rời tab thì dừng hẳn.
  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => { if (!dragging.current) goTo(Math.min(position.current + 1, LOOP.length - 1)); }, AUTO_MS);
    return () => clearInterval(timer);
  }, [goTo]));

  function settle(event: NativeSyntheticEvent<NativeScrollEvent>) {
    dragging.current = false;
    const at = Math.min(LOOP.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / screen)));
    if (at === 0) jump(SLIDES.length);
    else if (at === LOOP.length - 1) jump(1);
    else { position.current = at; setActive(realIndex(at)); }
  }

  return (
    <LinearGradient colors={[colors.primarySoft, colors.background]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}>
      <View style={{ alignItems: "flex-end", paddingHorizontal: 16 }}><HeaderActions /></View>
      {/* Bo hai góc dưới để khớp với các góc bo trắng còn sót trong ảnh gốc. */}
      <View style={{ marginTop: 8, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: "hidden" }}>
        <ScrollView ref={scroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentOffset={{ x: screen, y: 0 }} onScrollBeginDrag={() => { dragging.current = true; }} onMomentumScrollEnd={settle}>
          {LOOP.map((slide, i) => (
            <Pressable key={`${slide.key}-${i}`} onPress={slide.go} accessibilityRole="button" accessibilityLabel={slide.label} style={({ pressed }) => ({ width: screen, height, opacity: pressed ? 0.92 : 1, overflow: "hidden" })}>
              <Image source={slide.source} style={{ width: screen, height }} resizeMode="cover" />
            </Pressable>
          ))}
        </ScrollView>
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 8, flexDirection: "row", justifyContent: "center", gap: 6 }} accessibilityElementsHidden>
          {SLIDES.map((slide, i) => <View key={slide.key} style={{ width: i === active ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === active ? colors.primary : `${colors.primary}55` }} />)}
        </View>
      </View>
    </LinearGradient>
  );
}
