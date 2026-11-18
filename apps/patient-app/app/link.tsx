import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { AppText, Button, Card, Chip, Empty, Field, Hint, Loading, Screen } from "@/components/ui";
import { RELATIVES_ENABLED } from "@/lib/features";
import { profileTitle } from "@/lib/format";
import type { Candidate } from "@/lib/patient-api";
import { useSession } from "@/lib/session";
import { errorMessage, useLoad } from "@/lib/use-load";

const keyOf = (candidate: Candidate) => `${candidate.tenantId}:${candidate.externalPatientId}`;

/**
 * Bệnh nhân xác nhận từng hồ sơ phòng khám trùng số điện thoại: "Đây là tôi", "Người thân" (chọn hồ sơ người thân có sẵn hoặc nhập tên
 * mới) hoặc "Không phải". Thông tin hiện đã che bớt cho đến khi xác nhận.
 */
export default function LinkCandidates() {
  const { patient, profiles, reloadProfiles } = useSession();
  const { data, error, loading, reload } = useLoad(() => patient.candidates(), []);
  const [open, setOpen] = useState<string | null>(null);
  const [dependentId, setDependentId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const dependents = profiles.filter((item) => item.relation === "DEPENDENT" && item.fullName.trim());

  async function answer(candidate: Candidate, kind: "SELF" | "NONE" | "DEPENDENT") {
    setBusy(keyOf(candidate)); setFailure(null);
    try {
      const base = { tenantId: candidate.tenantId, externalPatientId: candidate.externalPatientId };
      if (kind === "DEPENDENT") await patient.answerLink({ ...base, answer: "DEPENDENT", ...(dependentId ? { profileId: dependentId } : { fullName: newName.trim() }) });
      else await patient.answerLink({ ...base, answer: kind });
      if (kind !== "NONE") setLinked(true);
      setOpen(null); setDependentId(null); setNewName("");
      await reloadProfiles();
      await reload();
    } catch (caught) { setFailure(errorMessage(caught)); } finally { setBusy(null); }
  }

  const list = data ?? [];
  return (
    <Screen title="Xác nhận hồ sơ">
      {loading && !data ? <Loading /> : null}
      {error ? <Hint tone="danger">{error}</Hint> : null}
      {!loading && list.length === 0 ? <Empty title={linked ? "Đã xác nhận" : "Không có hồ sơ cần xác nhận"} hint={linked ? "Lịch sử khám và toa thuốc sẽ hiện sau khi phòng khám đồng bộ, thường trong vài phút." : undefined} /> : null}
      {list.length > 0 ? <Hint>{RELATIVES_ENABLED ? "Đây là các hồ sơ ở phòng khám dùng cùng số điện thoại với bạn. Tên được che bớt; chỉ khi bạn xác nhận mới xem được lịch sử." : "Đây là các hồ sơ ở phòng khám dùng cùng số điện thoại với bạn. Tên được che bớt. Chỉ chọn \"Đây là tôi\" nếu đó là hồ sơ của chính bạn; hồ sơ của người khác thì chọn \"Không phải\"."}</Hint> : null}
      {list.map((candidate) => {
        const key = keyOf(candidate);
        const working = busy === key;
        return (
          <Card key={key}>
            <AppText kind="small">{candidate.clinicName ?? "Phòng khám"}</AppText>
            <AppText kind="title">{candidate.maskedName}</AppText>
            {candidate.birthYear ? <AppText kind="muted">Sinh năm {candidate.birthYear}</AppText> : null}
            {open === key ? (
              <View style={{ gap: 10, paddingTop: 8 }}>
                <AppText kind="heading">Đây là người thân nào của bạn?</AppText>
                {dependents.length > 0 ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{dependents.map((item) => <Chip key={item.id} label={profileTitle(item)} active={dependentId === item.id} onPress={() => { setDependentId(dependentId === item.id ? null : item.id); setNewName(""); }} />)}</View> : null}
                <Field label={dependents.length > 0 ? "Hoặc nhập tên người thân mới" : "Họ tên người thân"} value={newName} onChangeText={(value) => { setNewName(value); if (value) setDependentId(null); }} maxLength={100} placeholder="Nguyễn Bé An" />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}><Button kind="secondary" label="Hủy" onPress={() => setOpen(null)} disabled={working} /></View>
                  <View style={{ flex: 1 }}><Button label="Xác nhận" onPress={() => void answer(candidate, "DEPENDENT")} loading={working} disabled={!dependentId && !newName.trim()} /></View>
                </View>
              </View>
            ) : (
              <View style={{ gap: 8, paddingTop: 8 }}>
                <Button label="Đây là tôi" onPress={() => void answer(candidate, "SELF")} loading={working} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {RELATIVES_ENABLED ? <View style={{ flex: 1 }}><Button kind="secondary" label="Người thân" onPress={() => { setOpen(key); setDependentId(null); setNewName(""); }} disabled={working} /></View> : null}
                  <View style={{ flex: 1 }}><Button kind="secondary" label="Không phải" onPress={() => void answer(candidate, "NONE")} disabled={working} /></View>
                </View>
              </View>
            )}
          </Card>
        );
      })}
      {failure ? <Hint tone="danger">{failure}</Hint> : null}
      {linked || list.length === 0 ? <Button kind="text" label="Xong" onPress={() => router.back()} /> : null}
    </Screen>
  );
}
