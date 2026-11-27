import { useState } from "react";
import { clinicLabel } from "@/lib/records";
import { View } from "react-native";
import { AppText, Button, Card, confirmAction, Empty, Hint, Loading, Screen, Tag } from "@/components/ui";
import { formatDate, profileTitle } from "@/lib/format";
import { useSession } from "@/lib/session";
import { errorMessage, useLoad } from "@/lib/use-load";

/** Quản lý đơn vị: các phòng khám đã liên kết: ngày gần nhất có dữ liệu và nút ngừng chia sẻ (thu hồi). */
export default function Clinics() {
  const { patient, profiles } = useSession();
  const { data, error, loading, reload } = useLoad(() => patient.clinics(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const nameOf = (profileId: string) => { const found = profiles.find((item) => item.id === profileId); return found ? profileTitle(found) : ""; };

  async function revoke(linkId: string, clinicName: string | null) {
    if (!(await confirmAction("Ngừng chia sẻ?", `${clinicLabel(clinicName)} sẽ không gửi thêm lịch sử cho bạn, và lịch sử đã nhận từ nơi này sẽ bị xóa khỏi ứng dụng. Bạn có thể xác nhận lại sau.`, "Ngừng chia sẻ"))) return;
    setBusy(linkId); setFailure(null);
    try { await patient.revokeLink(linkId); await reload(); } catch (caught) { setFailure(errorMessage(caught)); } finally { setBusy(null); }
  }

  const items = data ?? [];
  return (
    <Screen title="Quản lý đơn vị">
      {error || failure ? <Hint tone="danger">{failure ?? error}</Hint> : null}
      {loading && !data ? <Loading /> : items.length === 0 ? <Empty title="Chưa liên kết đơn vị nào" hint="Khi bạn xác nhận hồ sơ khám trùng số điện thoại, phòng khám sẽ hiện ở đây." /> : items.map((item) => (
        <Card key={item.linkId} style={item.status === "REVOKED" ? { opacity: 0.7 } : undefined}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <AppText kind="heading">{clinicLabel(item.clinicName)}</AppText>
            <Tag label={item.status === "LINKED" ? "Đang chia sẻ" : "Đã ngừng"} tone={item.status === "LINKED" ? "primary" : "neutral"} />
          </View>
          <AppText kind="muted">Hồ sơ: {nameOf(item.profileId)}</AppText>
          <AppText kind="small">{item.lastEventAt ? `Lần gần nhất: ${formatDate(item.lastEventAt)}` : "Chưa có dữ liệu"}</AppText>
          {item.status === "LINKED" ? <Button kind="danger" label="Ngừng chia sẻ" onPress={() => void revoke(item.linkId, item.clinicName)} loading={busy === item.linkId} /> : null}
        </Card>
      ))}
    </Screen>
  );
}
