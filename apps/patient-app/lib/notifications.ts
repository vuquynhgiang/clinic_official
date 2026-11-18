import { Platform } from "react-native";
import { router } from "expo-router";
import type { NewVisit } from "./new-visits";
import { ACTION_SNOOZE, ACTION_TAKEN, applyDoseAction, DOSE_CATEGORY, isDoseData, SNOOZE_PREFIX, type DoseData } from "./dose-actions";
import type { KeyValueStore } from "./kv";
import type { Scheduler } from "./reminder-sync";
import type { Notice, ReminderSettings } from "./reminders";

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

/** Hai nút dưới thông báo uống thuốc; nhãn "Nhắc lại" ghi đúng số phút đã cấu hình. Không mở app khi bấm. */
async function registerDoseCategory(settings: ReminderSettings) {
  if (!remindersSupported) return;
  await native().setNotificationCategoryAsync(DOSE_CATEGORY, [
    { identifier: ACTION_TAKEN, buttonTitle: "Đã uống", options: { opensAppToForeground: false } },
    { identifier: ACTION_SNOOZE, buttonTitle: `Nhắc lại sau ${settings.medication.snoozeMinutes} phút`, options: { opensAppToForeground: false } },
  ]);
}

/** Ghi nhận "Đã uống" hoặc hẹn "Nhắc lại" cho một thông báo uống thuốc (dùng chung cho nút trên thông báo và nút trong app). Trả về việc đã làm. */
export async function runDoseAction(store: KeyValueStore, action: string, data: DoseData): Promise<"taken" | "snoozed" | null> {
  if (!remindersSupported) return null;
  const Notifications = native();
  return applyDoseAction(action, data, {
    store,
    now: new Date(),
    cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
    schedule: async ({ id, title, body, at, data: payload }) => {
      await Notifications.scheduleNotificationAsync({ identifier: id, content: { title, body, data: payload, categoryIdentifier: DOSE_CATEGORY }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL } });
    },
  });
}

/**
 * Xử lý nút "Đã uống"/"Nhắc lại" trên thông báo uống thuốc, cả khi bấm lúc app đang chạy lẫn phản hồi còn tồn từ lần bấm trước khi app mở lại.
 * Bấm vào thân thông báo uống thuốc (không phải nút) thì mở app qua `openDose`, để app hiện sẵn hai nút ngay trong màn hình (nút của hệ điều hành chỉ hiện khi giữ hoặc vuốt xuống thông báo).
 * Trả về hàm gỡ đăng ký.
 */
export function listenDoseActions(store: KeyValueStore, handlers: { openVisit: (visitId: string, profileId: string | null) => void; openDose: (data: DoseData) => void }): () => void {
  if (!remindersSupported) return () => undefined;
  const Notifications = native();
  const handle = async (response: import("expo-notifications").NotificationResponse | null) => {
    const data = response?.notification.request.content.data;
    if (response && data?.kind === "visit" && typeof data.visitId === "string") {
      Notifications.clearLastNotificationResponse();
      if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) handlers.openVisit(data.visitId, typeof data.profileId === "string" ? data.profileId : null);
      return;
    }
    if (!response || !isDoseData(data)) return;
    // Bấm vào thân thông báo (không phải nút): mở tab Toa thuốc kèm hộp chọn Đã uống/Nhắc lại; quên phản hồi này để lần mở app sau không nhảy lại.
    if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) { Notifications.clearLastNotificationResponse(); handlers.openDose(data); return; }
    const done = await runDoseAction(store, response.actionIdentifier, data);
    // Đã xử lý nút thì gỡ thông báo khỏi khay và quên phản hồi này để không xử lý lại lần mở app sau.
    if (done) { await Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined); Notifications.clearLastNotificationResponse(); }
  };
  void handle(Notifications.getLastNotificationResponse()).catch(() => undefined);
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => { void handle(response).catch(() => undefined); });
  return () => subscription.remove();
}

/** Báo ngay (thông báo cục bộ) các phiếu khám vừa được phòng khám hoàn thành; trả về id các phiếu đã gửi được (chưa cấp quyền hoặc lỗi thì không có). Nội dung chỉ gồm tên phòng khám và mã phiếu, không có kết quả khám; kèm hồ sơ để bấm vào mở đúng người. */
export async function announceNewVisits(visits: NewVisit[], owner: string | null, profileId: string): Promise<string[]> {
  if (!remindersSupported || !(await nativeScheduler.hasPermission())) return [];
  const Notifications = native();
  const sent: string[] = [];
  for (const visit of visits) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: `visit:${visit.id}`,
        content: { title: `Phiếu khám mới${owner ? ` của ${owner}` : ""}`, body: `${visit.clinicName ?? "Phòng khám"} đã hoàn thành phiếu khám${visit.visitCode ? ` ${visit.visitCode}` : ""}. Mở để xem kết quả và toa thuốc.`, data: { kind: "visit", visitId: visit.id, profileId } },
        trigger: null,
      });
      sent.push(visit.id);
    } catch { /* gửi không được thì lần tải sau thử lại */ }
  }
  return sent;
}

export async function clearScheduled() {
  if (remindersSupported) await native().cancelAllScheduledNotificationsAsync();
}

export const nativeScheduler: Scheduler = {
  supported: remindersSupported,
  async hasPermission() { return remindersSupported ? (await native().getPermissionsAsync()).granted : false; },
  prepare: registerDoseCategory,
  async replace(notices: Notice[], options) {
    if (!remindersSupported) return;
    const Notifications = native();
    if (options?.dropSnoozed) await Notifications.cancelAllScheduledNotificationsAsync();
    else for (const pending of await Notifications.getAllScheduledNotificationsAsync()) if (!pending.identifier.startsWith(SNOOZE_PREFIX)) await Notifications.cancelScheduledNotificationAsync(pending.identifier);
    for (const notice of notices) {
      const data: DoseData = { noticeId: notice.id, title: notice.title, body: notice.body };
      await Notifications.scheduleNotificationAsync({
        identifier: notice.id,
        content: notice.kind === "dose" ? { title: notice.title, body: notice.body, data, categoryIdentifier: DOSE_CATEGORY } : { title: notice.title, body: notice.body },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: notice.at, channelId: CHANNEL },
      });
    }
  },
};
