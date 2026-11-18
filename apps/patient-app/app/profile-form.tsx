import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Chip, Field, Hint, Screen, AppText } from "@/components/ui";
import { DateField } from "@/components/date-time-field";
import { GENDER_LABEL } from "@/lib/format";
import type { Profile } from "@/lib/patient-api";
import { RELATIVES_ENABLED } from "@/lib/features";
import { useSession } from "@/lib/session";
import { errorMessage } from "@/lib/use-load";

/** Thêm người thân hoặc sửa hồ sơ (kể cả điền họ tên cho hồ sơ Bản thân). Ngày sinh chọn bằng bộ chọn ngày. */
export default function ProfileForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { patient, profiles, reloadProfiles, selectProfile } = useSession();
  const existing = profiles.find((item) => item.id === id) ?? null;
  const [fullName, setFullName] = useState("");
  const [birth, setBirth] = useState<string | null>(null);
  const [gender, setGender] = useState<Profile["gender"]>(null);
  const [address, setAddress] = useState("");
  const [allergies, setAllergies] = useState("");
  const [conditions, setConditions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!existing) return;
    setFullName(existing.fullName); setBirth(existing.birthDate); setGender(existing.gender);
    setAddress(existing.address ?? ""); setAllergies(existing.allergies ?? ""); setConditions(existing.conditions ?? "");
  }, [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps


  async function save() {
    if (!fullName.trim()) { setError("Vui lòng nhập họ tên."); return; }
    setBusy(true); setError(null);
    const body = { fullName: fullName.trim(), birthDate: birth, gender, address: address.trim() || null, allergies: allergies.trim() || null, conditions: conditions.trim() || null };
    try {
      if (existing) await patient.updateProfile(existing.id, body);
      else { const created = await patient.createProfile({ ...body, fullName: body.fullName }); await reloadProfiles(); selectProfile(created.id); router.back(); return; }
      await reloadProfiles();
      router.back();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }

  // Chưa hỗ trợ tạo hồ sơ người thân (tính năng đang tắt): chỉ sửa được hồ sơ đã có.
  if (!existing && !RELATIVES_ENABLED) return <Screen title="Thông tin hồ sơ"><Hint>Tạm thời chưa hỗ trợ khai báo hồ sơ người thân.</Hint></Screen>;

  return (
    <Screen title="Thông tin hồ sơ">
      <AppText kind="muted">{existing?.relation === "SELF" ? "Thông tin của bạn. Phòng khám dùng họ tên và ngày sinh để nhận ra hồ sơ." : "Thông tin người thân bạn chăm sóc."}</AppText>
      <Field label="Họ tên *" value={fullName} onChangeText={setFullName} maxLength={100} autoCapitalize="words" placeholder="Nguyễn Văn An" />
      <DateField label="Ngày sinh" value={birth} onChange={setBirth} placeholder="Chọn ngày sinh" />
      <View style={{ gap: 6 }}>
        <AppText kind="label">Giới tính</AppText>
        <View style={{ flexDirection: "row", gap: 8 }}>{(Object.keys(GENDER_LABEL) as Array<keyof typeof GENDER_LABEL>).map((key) => <Chip key={key} label={GENDER_LABEL[key]} active={gender === key} onPress={() => setGender(gender === key ? null : key)} />)}</View>
      </View>
      <Field label="Địa chỉ" value={address} onChangeText={setAddress} maxLength={300} />
      <Field label="Dị ứng" value={allergies} onChangeText={setAllergies} maxLength={1000} multiline placeholder="Ví dụ: penicillin" />
      <Field label="Bệnh nền" value={conditions} onChangeText={setConditions} maxLength={1000} multiline />
      {error ? <Hint tone="danger">{error}</Hint> : null}
      <Button label="Lưu" onPress={() => void save()} loading={busy} />
    </Screen>
  );
}
