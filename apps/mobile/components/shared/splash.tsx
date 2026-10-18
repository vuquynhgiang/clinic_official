import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Easing, Text, View, useColorScheme } from "react-native";
import { LogoMark } from "./logo-mark";

/** Màn mở đầu khi app khởi động: logo hiện dần kèm tên phòng khám, nền theo theme hệ thống. */
export function Splash() {
  const dark = useColorScheme() === "dark";
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [fade]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: dark ? "#0B0F19" : "#FDFAF5" }}>
      <Animated.View style={{ alignItems: "center", opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
        <LogoMark width={150} />
        <Text style={{ marginTop: 14, fontSize: 28, fontWeight: "800", color: dark ? "#75C6C0" : "#007A7A" }}>TH Clinic</Text>
        <Text style={{ marginTop: 4, fontSize: 11, letterSpacing: 2.5, color: dark ? "#94A3B8" : "#5F7470" }}>HEALTHIER PEOPLE · BRIGHTER TOMORROWS</Text>
      </Animated.View>
      <ActivityIndicator style={{ position: "absolute", bottom: 80 }} color={dark ? "#75C6C0" : "#159B72"} />
    </View>
  );
}
