import { Platform } from "react-native";
import type { Scheduler } from "./reminder-sync";
import type { Notice } from "./reminders";

/** Thông báo cục bộ của hệ điều hành (chạy cả khi mất mạng). Bản web chỉ để thử giao diện nên không hỗ trợ. */
const native = () => require("expo-notifications") as typeof import("expo-notifications");
const CHANNEL = "reminders";

export const remindersSupported = Platform.OS !== "web";

/** Gọi một lần khi mở app: hiện thông báo cả khi app đang mở và tạo kênh trên Android. */
export async function initNotifications() {
  if (!remindersSupported) return;
  const Notifications = native();
  Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
  if (Platform.OS === "android") await Notifications.setNotificationChannelAsync(CHANNEL, { name: "Nhắc uống thuốc và tái khám", importance: Notifications.AndroidImportance.HIGH });
}

/** Xin quyền gửi thông báo (hỏi một lần; bị từ chối thì trả false). */
export async function requestPermission(): Promise<boolean> {
  if (!remindersSupported) return false;
  const Notifications = native();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function clearScheduled() {
  if (remindersSupported) await native().cancelAllScheduledNotificationsAsync();
}

export const nativeScheduler: Scheduler = {
  supported: remindersSupported,
  async hasPermission() { return remindersSupported ? (await native().getPermissionsAsync()).granted : false; },
  async replace(notices: Notice[]) {
    if (!remindersSupported) return;
    const Notifications = native();
    await Notifications.cancelAllScheduledNotificationsAsync();
    for (const notice of notices) {
      await Notifications.scheduleNotificationAsync({
        content: { title: notice.title, body: notice.body },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: notice.at, channelId: CHANNEL },
      });
    }
  },
};
