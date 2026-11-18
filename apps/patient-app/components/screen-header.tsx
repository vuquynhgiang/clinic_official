import { Text, View } from "react-native";
import { HeaderActions } from "@/components/header-actions";
import { FONT } from "@/lib/fonts";
import { useTheme } from "@/lib/theme";

/** Đầu mỗi tab: tiêu đề, chuông thông báo và logo mở menu. Hồ sơ đang xem được chọn trong menu, mục Quản lý hồ sơ. */
export function ScreenHeader({ title }: { title: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ flex: 1, fontSize: 24, fontFamily: FONT.bold, letterSpacing: -0.4, color: colors.text }} accessibilityRole="header">{title}</Text>
      <HeaderActions />
    </View>
  );
}
