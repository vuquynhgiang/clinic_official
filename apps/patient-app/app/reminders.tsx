import { ReminderSettingsCard } from "@/components/reminder-settings-card";
import { Screen } from "@/components/ui";

/** Hẹn giờ: nhắc uống thuốc (giờ từng buổi) và nhắc tái khám (nhắc trước mấy ngày, giờ nhắc). */
export default function Reminders() {
  return <Screen title="Hẹn giờ"><ReminderSettingsCard /></Screen>;
}
