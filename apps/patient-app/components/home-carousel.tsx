import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GreetingTyper } from "@/components/greeting-typer";
import { HeaderActions } from "@/components/header-actions";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";

const SLIDES = [
  { key: "health", source: require("../assets/banners/banner-health.png"), top: ["#E8F9F6", "#ECFAF9", "#E8F9F6"], label: "Sức khỏe của bạn là ưu tiên hàng đầu. Khám phá ngay", go: () => router.navigate("/(app)/records") },
  { key: "medicine", source: require("../assets/banners/banner-medicine.png"), top: ["#F1FAF9", "#F2FAFA", "#E3F8F2"], label: "Đừng quên lịch uống thuốc hôm nay. Xem lịch uống thuốc", go: () => router.navigate("/(app)/prescriptions") },
  { key: "revisit", source: require("../assets/banners/banner-revisit.png"), top: ["#E9F8FD", "#EBF8FE", "#C3EBFD"], label: "Đã đến lúc kiểm tra sức khỏe. Xem lịch tái khám", go: () => router.navigate({ pathname: "/(app)/records", params: { revisit: "1" } }) },
] as const;
/** Ảnh banner 698 x 224 px. */
const RATIO = 224 / 698;
const AUTO_MS = 4500;
const HEADER_ROW = 48; // hàng chứa chuông và biểu tượng menu, nằm đè lên phần trên của banner
/** Vòng lặp vô hạn: thêm bản sao banner cuối ở đầu và banner đầu ở cuối rồi nhảy (không hoạt ảnh) về bản thật khi trượt tới bản sao. */
const LOOP = [SLIDES[SLIDES.length - 1], ...SLIDES, SLIDES[0]] as const;
const realIndex = (position: number) => (position - 1 + SLIDES.length) % SLIDES.length;

/**
 * Đầu Home: dải banner tràn hết bề ngang và lên sát mép trên màn hình; chuông thông báo và biểu tượng ba sọc ngang mở menu nằm đè lên banner.
 * Phần banner nằm dưới thanh trạng thái được nối dài bằng màu của chính ảnh, nên banner liền mạch lên tới mép trên. Ba gạch chỉ trang đè lên đáy banner.
 * Chạy vòng tròn (cuối nối với đầu), tự trượt mỗi vài giây khi tab Home đang hiện, vuốt tay để xem ngay (tạm dừng tự trượt trong lúc vuốt). Bấm vào banner mở màn tương ứng.
 */
export function HomeTop() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Lời chào ở góc trái trên cùng, theo tên của tài khoản đăng nhập (hồ sơ bản thân), kể cả khi đang xem hồ sơ người thân.
  const { profiles } = useSession();
  const accountName = profiles.find((item) => item.relation === "SELF")?.fullName.trim() ?? "";
  const { width: screen } = useWindowDimensions();
  const imageHeight = screen * RATIO;
  const extension = insets.top + HEADER_ROW;
  const height = extension + imageHeight;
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
    // Bo hai góc dưới để khớp với các góc bo trắng còn sót trong ảnh gốc.
    <View style={{ borderBottomLeftRadius: 22, borderBottomRightRadius: 22, overflow: "hidden" }}>
      <ScrollView ref={scroll} horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentOffset={{ x: screen, y: 0 }} onScrollBeginDrag={() => { dragging.current = true; }} onMomentumScrollEnd={settle}>
        {LOOP.map((slide, i) => (
          <Pressable key={`${slide.key}-${i}`} onPress={slide.go} accessibilityRole="button" accessibilityLabel={slide.label} style={({ pressed }) => ({ width: screen, height, opacity: pressed ? 0.92 : 1 })}>
            <LinearGradient colors={[...slide.top]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", left: 0, right: 0, top: 0, height: extension + 2 }} />
            <Image source={slide.source} style={{ position: "absolute", left: 0, top: extension, width: screen, height: imageHeight }} resizeMode="cover" />
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ position: "absolute", right: 16, top: insets.top + 6, height: HEADER_ROW - 12, justifyContent: "center" }}><HeaderActions /></View>
      {accountName ? <View pointerEvents="none" style={{ position: "absolute", left: 16, right: 120, top: insets.top + 6, height: HEADER_ROW - 12, justifyContent: "center" }}><GreetingTyper key={accountName} text={`Chào ${accountName}!`} /></View> : null}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 8, flexDirection: "row", justifyContent: "center", gap: 6 }} accessibilityElementsHidden>
        {SLIDES.map((slide, i) => <View key={slide.key} style={{ width: i === active ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === active ? colors.primary : `${colors.primary}55` }} />)}
      </View>
    </View>
  );
}
