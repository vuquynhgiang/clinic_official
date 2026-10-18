import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, View, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname } from "expo-router";
import { House, Package, CalendarClock, Users, type LucideIcon } from "lucide-react-native";
import { useTheme } from "../../lib/theme";

// Không import type BottomTabBarProps từ đường dẫn nội bộ expo-router/build/... (dễ vỡ
// giữa các bản expo-router) — chỉ khai báo đúng phần props thực sự dùng tới, TypeScript
// vẫn tự kiểm tra khớp cấu trúc với props thật mà <Tabs tabBar={...}> truyền vào.
type CustomTabBarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: { navigate: (name: string, params?: object) => void };
};

const TABS: { name: string; label: string; Icon: LucideIcon }[] = [
  { name: "index", label: "Trang chủ", Icon: House },
  { name: "patients", label: "Bệnh nhân", Icon: Users },
  { name: "reminders", label: "Lịch hẹn", Icon: CalendarClock },
  { name: "inventory", label: "Kho", Icon: Package },
];

// Màn tạo/sửa phiếu nhập kho và phiếu kho chiếm toàn màn hình, không hiện thanh tab.
export const FULLSCREEN_ROUTES = ["/inventory/receipt", "/inventory/document"];

const BAR_HEIGHT = 58;
const BUBBLE = 44; // bong bóng tròn sau icon đang chọn, nằm trong thanh
const SLOT = 76; // chiều rộng một tab
const PADDING = 8;
const SIDE_MARGIN = 16; // khoảng cách bong bóng đã thu gọn tới mép màn hình
const OPEN_BOTTOM = 22;
const POSITION_KEY = "tab-bubble-position";
const TAP_SLOP = 6; // kéo ngắn hơn ngưỡng này được tính là chạm

/**
 * Thanh nổi chỉ có icon (cổng từ homecare). Icon tab đang chọn nằm trong bong bóng xanh trượt tới tab được
 * bấm. Bấm lại tab đang chọn thì thanh thu thành một bong bóng; bấm bong bóng để mở lại. Bong bóng kéo thả
 * được, tự bám mép trái/phải gần nhất và nhớ vị trí.
 */
export function CustomTabBar({ state, navigation }: CustomTabBarProps) {
  const { mode } = useTheme();
  const isDark = mode === "dark";
  const pathname = usePathname();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const count = TABS.length;
  const slot = Math.min(SLOT, (screenWidth - 24 - 2 * PADDING) / count);
  const fullWidth = slot * count + 2 * PADDING;
  const bubbleLeft = (index: number) => PADDING + index * slot + (slot - BUBBLE) / 2;
  const foldedBubbleLeft = (BAR_HEIGHT - BUBBLE) / 2;

  // Danh mục thuốc nằm trong nhóm Kho: tô sáng tab Kho khi đang ở đó.
  const rawName = state.routes[state.index]?.name;
  const focusedName = rawName === "medicines" ? "inventory" : rawName;
  // Route ẩn khỏi thanh tab (vd. profile/đổi mật khẩu) thì giữ tab sáng lần trước thay vì nhảy về Trang chủ.
  const foundIndex = TABS.findIndex((tab) => tab.name === focusedName);
  const lastIndexRef = useRef(0);
  if (foundIndex >= 0) lastIndexRef.current = foundIndex;
  const activeIndex = foundIndex >= 0 ? foundIndex : lastIndexRef.current;

  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  collapsedRef.current = collapsed;

  // Vị trí bong bóng đã thu gọn: x cạnh trái và khoảng cách tới đáy (nhớ giữa các phiên)
  const rightX = screenWidth - BAR_HEIGHT - SIDE_MARGIN;
  const dragX = useRef(new Animated.Value(SIDE_MARGIN)).current;
  const dragBottom = useRef(new Animated.Value(OPEN_BOTTOM)).current;
  const resting = useRef({ x: SIDE_MARGIN, bottom: OPEN_BOTTOM });
  const moved = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(POSITION_KEY).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as { side?: "left" | "right"; bottom?: number };
        const x = saved.side === "right" ? rightX : SIDE_MARGIN;
        const bottom = Math.min(Math.max(saved.bottom ?? OPEN_BOTTOM, OPEN_BOTTOM), screenHeight - 220);
        resting.current = { x, bottom };
        dragX.setValue(x);
        dragBottom.setValue(bottom);
      } catch { /* bỏ qua giá trị hỏng */ }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => collapsedRef.current,
    onMoveShouldSetPanResponder: () => collapsedRef.current,
    onPanResponderGrant: () => { moved.current = false; },
    onPanResponderMove: (_, gesture) => {
      if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > TAP_SLOP) moved.current = true;
      dragX.setValue(resting.current.x + gesture.dx);
      dragBottom.setValue(resting.current.bottom - gesture.dy);
    },
    onPanResponderRelease: (_, gesture) => {
      if (!moved.current) { setCollapsed(false); return; }
      const centre = resting.current.x + gesture.dx + BAR_HEIGHT / 2;
      const side: "left" | "right" = centre > screenWidth / 2 ? "right" : "left";
      const x = side === "right" ? rightX : SIDE_MARGIN;
      const bottom = Math.min(Math.max(resting.current.bottom - gesture.dy, OPEN_BOTTOM), screenHeight - 220);
      resting.current = { x, bottom };
      Animated.spring(dragX, { toValue: x, friction: 7, tension: 90, useNativeDriver: false }).start();
      Animated.spring(dragBottom, { toValue: bottom, friction: 7, tension: 90, useNativeDriver: false }).start();
      AsyncStorage.setItem(POSITION_KEY, JSON.stringify({ side, bottom })).catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [screenWidth, screenHeight]);

  const fold = useRef(new Animated.Value(0)).current; // 0 mở … 1 thu gọn
  const slide = useRef(new Animated.Value(bubbleLeft(activeIndex))).current;
  const pop = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(slide, { toValue: bubbleLeft(activeIndex), duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    pop.setValue(0.7);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, slot]);

  useEffect(() => {
    Animated.timing(fold, { toValue: collapsed ? 1 : 0, duration: 320, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
  }, [collapsed, fold]);

  // Bấm bong bóng: đang ở màn con (chi tiết bệnh nhân, danh sách phiếu...) thì về đầu tab; đang ở đầu tab thì thu gọn thanh.
  const ROOT_PATHS: Record<string, string[]> = { patients: ["/patients", "/patients/index"], reminders: ["/reminders"], inventory: ["/inventory", "/inventory/index"] };
  function onBubblePress() {
    const tab = TABS[activeIndex];
    // Trang chủ không có màn con nên luôn thu gọn, không phụ thuộc chuỗi pathname của route index.
    if (tab.name !== "index" && !ROOT_PATHS[tab.name].includes(pathname)) navigation.navigate(tab.name, { screen: "index" });
    else setCollapsed(true);
  }

  if (FULLSCREEN_ROUTES.includes(pathname)) return null;

  const width = fold.interpolate({ inputRange: [0, 1], outputRange: [fullWidth, BAR_HEIGHT] });
  const openLeft = (screenWidth - fullWidth) / 2;
  const left = Animated.add(Animated.multiply(Animated.subtract(1, fold), openLeft), Animated.multiply(fold, dragX));
  const bottom = Animated.add(Animated.multiply(Animated.subtract(1, fold), OPEN_BOTTOM), Animated.multiply(fold, dragBottom));
  const bubbleX = Animated.add(Animated.multiply(slide, Animated.subtract(1, fold)), Animated.multiply(fold, foldedBubbleLeft));
  const othersOpacity = fold.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: "clamp" });
  const ActiveIcon = TABS[activeIndex].Icon;

  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}>
      <Animated.View
        {...pan.panHandlers}
        style={{
          position: "absolute", left, bottom, width, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, overflow: "hidden",
          backgroundColor: isDark ? "#14202B" : "#FFFFFF",
          shadowColor: "#0C3E45", shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 12,
        }}
      >
        {/* các tab còn lại mờ dần khi thanh thu gọn */}
        <Animated.View pointerEvents={collapsed ? "none" : "auto"} style={{ position: "absolute", left: PADDING, top: 0, flexDirection: "row", height: BAR_HEIGHT, opacity: othersOpacity }}>
          {TABS.map((tab, index) => {
            const focused = activeIndex === index;
            return (
              <Pressable
                key={tab.name} onPress={() => { if (!focused) navigation.navigate(tab.name, { screen: "index" }); }}
                accessibilityRole="button" accessibilityState={{ selected: focused }} accessibilityLabel={tab.label}
                style={{ width: slot, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center" }}
              >
                {focused ? null : <tab.Icon size={23} color={isDark ? "#8FA3AD" : "#668087"} />}
              </Pressable>
            );
          })}
        </Animated.View>

        {/* bong bóng tab đang chọn: bấm để thu gọn thanh, bấm bong bóng đã thu gọn để mở lại */}
        <Animated.View style={{ position: "absolute", top: (BAR_HEIGHT - BUBBLE) / 2, left: bubbleX, width: BUBBLE, height: BUBBLE }}>
          <Animated.View style={{ transform: [{ scale: pop }] }}>
            <Pressable disabled={collapsed} onPress={onBubblePress} accessibilityRole="button" accessibilityLabel={collapsed ? "Mở thanh điều hướng" : "Thu gọn thanh điều hướng"} hitSlop={6}>
              <LinearGradient colors={["#12C596", "#048E68"]} start={{ x: 0.1, y: 0 }} end={{ x: 0.8, y: 1 }} style={{ width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2, alignItems: "center", justifyContent: "center" }}>
                <ActiveIcon size={23} color="#FFFFFF" />
              </LinearGradient>
            </Pressable>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}
