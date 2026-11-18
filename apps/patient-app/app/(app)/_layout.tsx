import { useEffect } from "react";
import { AppState } from "react-native";
import { Redirect, Tabs } from "expo-router";
import { Loading } from "@/components/ui";
import { initNotifications, listenDoseActions, nativeScheduler, requestPermission } from "@/lib/notifications";
import { syncReminders } from "@/lib/reminder-sync";
import { useSession } from "@/lib/session";
import { deviceStore } from "@/lib/storage";
import { FloatingTabBar } from "@/components/floating-tab-bar";
import { useTheme } from "@/lib/theme";

/** Mở app vào Home (giữa thanh), không phải mục đầu tiên. */
export const unstable_settings = { initialRouteName: "index" };

export default function AppTabs() {
  const { status, patient, profiles } = useSession();
  const { colors } = useTheme();
  // Tính lại lịch nhắc từ toa hiện có khi mở app và mỗi lần quay lại app; lỗi mạng thì giữ lịch cũ.
  useEffect(() => {
    if (status !== "signedIn" || profiles.length === 0) return;
    const run = () => { void syncReminders({ patient, profiles, store: deviceStore, scheduler: nativeScheduler }).catch(() => undefined); };
    // Nhắc uống thuốc mặc định bật nên xin quyền thông báo ngay lần đầu vào app (hỏi một lần; bị từ chối thì lịch nhắc để trống).
    void initNotifications().then(() => requestPermission()).then(run).catch(() => undefined);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") run(); });
    const stopListening = listenDoseActions(deviceStore);
    return () => { subscription.remove(); stopListening(); };
  }, [status, patient, profiles]);
  if (status === "loading") return <Loading />;
  if (status === "signedOut") return <Redirect href="/login" />;
  return (
      <Tabs tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
        <Tabs.Screen name="records" />
        <Tabs.Screen name="index" />
        <Tabs.Screen name="prescriptions" />
      </Tabs>
  );
}
