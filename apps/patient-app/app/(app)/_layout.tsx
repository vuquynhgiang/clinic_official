import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { Redirect, router, Tabs } from "expo-router";
import { DoseActionSheet } from "@/components/dose-action-sheet";
import { Loading } from "@/components/ui";
import type { DoseData } from "@/lib/dose-actions";
import { initNotifications, listenDoseActions, nativeScheduler, requestPermission } from "@/lib/notifications";
import { syncReminders } from "@/lib/reminder-sync";
import { useSession } from "@/lib/session";
import { deviceStore } from "@/lib/storage";
import { FloatingTabBar } from "@/components/floating-tab-bar";
import { useTheme } from "@/lib/theme";

/** Mở app vào Home (giữa thanh), không phải mục đầu tiên. */
export const unstable_settings = { initialRouteName: "index" };

export default function AppTabs() {
  const { status, patient, profiles, selectProfile } = useSession();
  const { colors } = useTheme();
  // Bấm vào thân thông báo uống thuốc: hiện hộp Đã uống / Nhắc lại ngay trong app.
  const [dosePrompt, setDosePrompt] = useState<DoseData | null>(null);
  // Tính lại lịch nhắc từ toa hiện có khi mở app và mỗi lần quay lại app; lỗi mạng thì giữ lịch cũ.
  useEffect(() => {
    if (status !== "signedIn" || profiles.length === 0) return;
    const run = () => { void syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler }).catch(() => undefined); };
    // Nhắc uống thuốc mặc định bật nên xin quyền thông báo ngay lần đầu vào app (hỏi một lần; bị từ chối thì lịch nhắc để trống).
    void initNotifications().then(() => requestPermission()).then(run).catch(() => undefined);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") run(); });
    // Bấm thông báo phiếu khám mới: chuyển sang đúng hồ sơ (bản thân hoặc người thân) rồi mở chi tiết phiếu khám.
    const stopListening = listenDoseActions(deviceStore, { openDose: (data) => { router.navigate("/(app)/prescriptions"); setDosePrompt(data); }, openVisit: (visitId, profileId) => { if (profileId && profiles.some((item) => item.id === profileId)) selectProfile(profileId); router.push({ pathname: "/visit/[id]", params: { id: visitId } }); } });
    return () => { subscription.remove(); stopListening(); };
  }, [status, patient, profiles, selectProfile]);
  if (status === "loading") return <Loading />;
  if (status === "signedOut") return <Redirect href="/login" />;
  return (
    <>
      <Tabs tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
        <Tabs.Screen name="records" />
        <Tabs.Screen name="index" />
        <Tabs.Screen name="prescriptions" />
      </Tabs>
      {dosePrompt ? <DoseActionSheet data={dosePrompt} onClose={() => setDosePrompt(null)} /> : null}
    </>
  );
}
