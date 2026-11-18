import { View } from "react-native";
import { router } from "expo-router";
import { formatDate, formatDateTime } from "@/lib/format";
import { FONT } from "@/lib/fonts";
import type { TimelineItem } from "@/lib/patient-api";
import { AppText, Card, Tag } from "./ui";

const LABEL = { VISIT: "Khám bệnh", PRESCRIPTION: "Toa thuốc", PURCHASE: "Mua thuốc" } as const;

/** Một mục trong lịch sử. Toa thuốc bấm vào xem chi tiết và mã đơn thuốc quốc gia. */
export function TimelineCard({ item }: { item: TimelineItem }) {
  const header = (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexShrink: 1 }}>
        <Tag label={LABEL[item.type]} tone={item.type === "PURCHASE" ? "warning" : "primary"} />
        {item.type === "PURCHASE" && item.status === "VOID" ? <Tag label="Đã hủy" tone="danger" /> : null}
      </View>
      <AppText kind="small">{formatDate(item.occurredAt)}</AppText>
    </View>
  );
  const clinic = item.clinicName ? <AppText kind="muted" numberOfLines={1}>{item.clinicName}</AppText> : null;

  if (item.type === "VISIT") {
    const p = item.payload;
    return (
      <Card>
        {header}{clinic}
        {p.doctorName ? <AppText kind="small">Bác sĩ: {p.doctorName}</AppText> : null}
        {p.diagnosis ? <AppText kind="body"><AppText kind="heading">Chẩn đoán: </AppText>{p.diagnosis}</AppText> : null}
        {p.conclusion ? <AppText kind="body"><AppText kind="heading">Kết luận: </AppText>{p.conclusion}</AppText> : null}
        {p.recommendation ? <AppText kind="muted">Dặn dò: {p.recommendation}</AppText> : null}
        {p.revisitDate ? <AppText kind="body" style={{ fontFamily: FONT.semibold }}>Hẹn tái khám: {formatDate(p.revisitDate)}</AppText> : null}
      </Card>
    );
  }
  if (item.type === "PRESCRIPTION") {
    const lines = item.payload.lines;
    return (
      <Card onPress={() => router.push({ pathname: "/prescription/[id]", params: { id: item.id } })} accessibilityLabel={`Xem toa thuốc ngày ${formatDate(item.occurredAt)}`}>
        {header}{clinic}
        <AppText kind="body">{lines.length} loại thuốc</AppText>
        {lines.slice(0, 3).map((line, index) => <AppText key={index} kind="muted" numberOfLines={1}>• {line.medicineName}</AppText>)}
        {lines.length > 3 ? <AppText kind="small">và {lines.length - 3} thuốc khác</AppText> : null}
      </Card>
    );
  }
  const p = item.payload;
  return (
    <Card style={item.status === "VOID" ? { opacity: 0.65 } : undefined}>
      {header}{clinic}
      <AppText kind="small"><AppText kind="code">{p.saleCode}</AppText> · {formatDateTime(p.soldAt)}</AppText>
      {p.lines.map((line, index) => <AppText key={index} kind="body">• {line.medicineName}: {line.quantity} {line.unit.toLowerCase()}</AppText>)}
    </Card>
  );
}
