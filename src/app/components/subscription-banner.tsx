import { ExclamationCircleOutlined, WarningOutlined } from "@ant-design/icons";
import type { SubscriptionNotice } from "@/server/entitlement/subscription-notice";

/** Banner thuê bao đầu trang; màu qua token --warning / --danger (tự đổi theo giao diện sáng/tối). */
export function SubscriptionBanner({ notice }: { notice: SubscriptionNotice | null }) {
  if (!notice) return null;
  const Icon = notice.tone === "danger" ? ExclamationCircleOutlined : WarningOutlined;
  return (
    <div role="status" className={`subscription-banner subscription-banner-${notice.tone}`}>
      <Icon aria-hidden /> <span>{notice.message}</span>
      {notice.action && <a className="subscription-banner-action" href={notice.action.href} target="_blank" rel="noopener noreferrer">{notice.action.label}</a>}
    </div>
  );
}
