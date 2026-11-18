import { View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Button, Card, Screen } from "@/components/ui";
import { GENDER_LABEL, formatDate, formatPhone, profileTitle } from "@/lib/format";
import { RELATIVES_ENABLED } from "@/lib/features";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";

/** Quản lý hồ sơ: thông tin tài khoản, chọn hồ sơ đang xem (bản thân hoặc người thân), sửa thông tin, thêm người thân. */
export default function Profiles() {
  const { colors } = useTheme();
  const { phone, profiles, profile, selectProfile } = useSession();
  return (
    <Screen title="Quản lý hồ sơ">
      <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primaryTint, alignItems: "center", justifyContent: "center" }}>
          <AppText kind="heading" style={{ color: colors.primaryDark }}>{(profiles.find((item) => item.relation === "SELF")?.fullName?.[0] ?? "T").toUpperCase()}</AppText>
        </View>
        <View style={{ flex: 1 }}>
          <AppText kind="heading">{phone ? formatPhone(phone) : ""}</AppText>
          <AppText kind="small">Tài khoản TH Health</AppText>
        </View>
      </Card>
      <AppText kind="label">Hồ sơ trong tài khoản</AppText>
      {[...profiles].sort((a, b) => Number(b.relation === "SELF") - Number(a.relation === "SELF")).map((item) => {
        const selected = item.id === profile?.id;
        const extra = [item.birthDate ? formatDate(item.birthDate) : null, item.gender ? GENDER_LABEL[item.gender] : null].filter(Boolean).join(" · ");
        return (
          <Card key={item.id} onPress={() => { selectProfile(item.id); router.back(); }} accessibilityLabel={`Xem hồ sơ ${profileTitle(item)}`} style={selected ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={22} color={selected ? colors.primary : colors.muted} />
              <View style={{ flex: 1 }}>
                <AppText kind="heading">{profileTitle(item)}</AppText>
                <AppText kind="small">{item.relation === "SELF" ? "Bản thân" : "Người thân"}{extra ? ` · ${extra}` : ""}</AppText>
                {!item.fullName.trim() ? <AppText kind="small" style={{ color: colors.warning }}>Chưa có họ tên, bấm Sửa để hoàn thiện</AppText> : null}
              </View>
              <Button kind="text" label="Sửa" onPress={() => router.push({ pathname: "/profile-form", params: { id: item.id } })} />
            </View>
          </Card>
        );
      })}
      {RELATIVES_ENABLED ? <Button kind="secondary" label="Thêm người thân" onPress={() => router.push("/profile-form")} icon={<Ionicons name="add" size={18} color={colors.text} />} /> : null}
      <AppText kind="small" style={{ textAlign: "center" }}>TH Health · phiên bản 0.1.0</AppText>
    </Screen>
  );
}
