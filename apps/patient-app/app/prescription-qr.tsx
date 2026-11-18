import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import { Hint, Loading, Screen } from "@/components/ui";
import { FONT } from "@/lib/fonts";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { useLoad } from "@/lib/use-load";

/** Mã đơn thuốc quốc gia 14 ký tự, chia nhóm cho dễ đọc. */
const groupCode = (code: string) => code.replace(/(.{5})(.{5})(.*)/, "$1 $2 $3").trim();

/** Trang riêng để nhà thuốc quét mã QR đơn thuốc quốc gia của một toa (mở từ biểu tượng QR ở đầu chi tiết toa). */
export default function PrescriptionQr() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { patient } = useSession();
  const { colors } = useTheme();
  const { data, error, loading } = useLoad(() => patient.prescription(String(id)), [id]);
  if (loading && !data) return <Screen title="Mã đơn thuốc quốc gia"><Loading /></Screen>;
  if (!data) return <Screen title="Mã đơn thuốc quốc gia"><Hint tone="danger">{error ?? "Không tìm thấy toa thuốc."}</Hint></Screen>;
  const p = data.payload;
  return (
    <Screen title="Mã đơn thuốc quốc gia">
      <Hint>Đưa mã này cho nhà thuốc quét khi mua thuốc theo toa{p.visitCode ? ` ${p.visitCode}` : ` ngày ${formatDate(p.visitDate)}`}.</Hint>
      {p.nationalCodes.length === 0 ? <Hint>Toa này chưa có mã đơn thuốc quốc gia.</Hint> : p.nationalCodes.map((code) => (
        <View key={code} style={{ alignItems: "center", gap: 14, paddingVertical: 16 }}>
          <View style={{ backgroundColor: "#FFFFFF", padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border }}><QRCode value={code} size={248} /></View>
          <Text selectable style={{ letterSpacing: 1, fontSize: 18, fontFamily: FONT.bold, color: colors.primaryDark }}>{groupCode(code)}</Text>
        </View>
      ))}
    </Screen>
  );
}
