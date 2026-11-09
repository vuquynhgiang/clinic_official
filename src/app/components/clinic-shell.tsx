"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTheme } from "@/app/theme-provider";
import { GlobalSearch } from "@/app/components/global-search";
import { SubscriptionBanner } from "@/app/components/subscription-banner";
import { SubscriptionReadOnlyProvider } from "@/app/components/subscription-read-only";
import type { SubscriptionNotice } from "@/server/entitlement/subscription-notice";
import {
  Layout, Menu, Avatar, Badge, Button, Popover, Spin, Typography, Switch,
  type MenuProps,
} from "antd";
import {
  UserAddOutlined, UserOutlined, FileTextOutlined, InboxOutlined,
  BellOutlined, BarChartOutlined, LogoutOutlined, SettingOutlined, PlusOutlined, HistoryOutlined,
  MedicineBoxOutlined, DatabaseOutlined, WarningOutlined, AuditOutlined,
  SwapOutlined, ImportOutlined, ExportOutlined, CalendarOutlined, TeamOutlined,
} from "@ant-design/icons";

const { Sider, Content } = Layout;
const { Text } = Typography;

// --- Nav structure ---
const mainItems: MenuProps["items"] = [
  { key: "/patients", icon: <UserAddOutlined />, label: <Link href="/patients">Bệnh nhân</Link> },
  { key: "/appointments", icon: <CalendarOutlined />, label: <Link href="/appointments">Lịch hẹn</Link> },
  { key: "/waiting-room", icon: <TeamOutlined />, label: <Link href="/waiting-room">Phòng chờ</Link> },
  { key: "/visits", icon: <FileTextOutlined />, label: <Link href="/visits">Phiếu khám</Link> },
  {
    key: "/inventory", icon: <InboxOutlined />, label: "Quản lý kho",
    children: [
      { key: "/inventory/medicines", icon: <MedicineBoxOutlined />, label: <Link href="/inventory/medicines">Danh mục thuốc</Link> },
      { key: "/inventory/stock", icon: <DatabaseOutlined />, label: <Link href="/inventory/stock">Tồn kho</Link> },
      { key: "/inventory/alerts", icon: <WarningOutlined />, label: <Link href="/inventory/alerts">Cảnh báo hạn dùng</Link> },
      { key: "/inventory/count", icon: <AuditOutlined />, label: <Link href="/inventory/count">Kiểm kê</Link> },
      { key: "/inventory/operations", icon: <SwapOutlined />, label: <Link href="/inventory/operations">Chuyển kho</Link> },
      { key: "/inventory/receipts", icon: <ImportOutlined />, label: <Link href="/inventory/receipts">Nhập kho</Link> },
      { key: "/inventory/dispatch", icon: <ExportOutlined />, label: <Link href="/inventory/dispatch">Xuất kho</Link> },
    ],
  },
  { key: "/reminders", icon: <BellOutlined />, label: <Link href="/reminders">Nhắc hẹn</Link> },
  { key: "/reports", icon: <BarChartOutlined />, label: <Link href="/reports">Báo cáo</Link> },
];

function selectedKey(pathname: string): string {
  if (pathname === "/") return "/";
  const inventorySubs = ["/inventory/medicines", "/inventory/stock", "/inventory/alerts", "/inventory/count", "/inventory/operations", "/inventory/receipts", "/inventory/dispatch"];
  const sub = inventorySubs.find((s) => pathname === s || pathname.startsWith(s + "/"));
  if (sub) return sub;
  const top = ["/patients", "/visits", "/inventory", "/reminders", "/reports"];
  return top.find((h) => pathname === h || pathname.startsWith(h + "/")) ?? pathname;
}

function openKey(pathname: string): string[] {
  if (pathname.startsWith("/inventory/")) return ["/inventory"];
  return [];
}

// --- Notification types ---
type NotificationState = {
  total: number;
  expiryAlerts: Array<{ id: string; medicineName: string; lotNumber: string; severityLabel: string; acknowledged: boolean }>;
  lowStockAlerts: Array<{ id: string; medicineName: string; qtyOnHand: number; reorderThreshold: number }>;
};

// Tồn thấp không gắn với 1 lô cụ thể nên không có cơ chế "đã xem" (khác cảnh báo hạn dùng,
// acknowledge theo lotId) — không tính vào badge để tránh số đếm không bao giờ về 0 dù đã xem.
function unacknowledgedCount(state: NotificationState | null): number {
  if (!state) return 0;
  return state.expiryAlerts.filter((item) => !item.acknowledged).length;
}

function NotificationContent({ state, error, loading, onClose }: {
  state: NotificationState | null; error: boolean; loading: boolean; onClose: () => void;
}) {
  if (loading) return <Spin size="small" style={{ display: "block", padding: "16px 0" }} />;
  if (error) return <Text type="danger">Không thể tải cảnh báo.</Text>;
  if (!state || state.total === 0) return <Text type="secondary">Không có cảnh báo cần xử lý.</Text>;
  return (
    <div style={{ display: "grid", gap: 6, width: 320 }}>
      {state.expiryAlerts.slice(0, 5).map((a) => (
          <Link key={a.id} href="/inventory/alerts" onClick={onClose} style={{ display: "grid", gap: 2, borderRadius: 8, padding: "8px 10px", background: "var(--muted-surface)" }}>
          <Text strong style={{ fontSize: 13 }}>{a.medicineName}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>Lô {a.lotNumber} · {a.severityLabel}</Text>
        </Link>
      ))}
      {state.lowStockAlerts.slice(0, 5).map((a) => (
        <Link key={a.id} href="/inventory/alerts" onClick={onClose} style={{ display: "grid", gap: 2, borderRadius: 8, padding: "8px 10px", background: "var(--muted-surface)" }}>
          <Text strong style={{ fontSize: 13 }}>{a.medicineName}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>Tồn {a.qtyOnHand} / ngưỡng {a.reorderThreshold}</Text>
        </Link>
      ))}
      <Link href="/inventory/alerts" onClick={onClose} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 4, fontSize: 13, fontWeight: 700, color: "var(--primary-dark)" }}>
        Xem tất cả cảnh báo →
      </Link>
    </div>
  );
}

// --- Nút Trợ lý AI nổi: Trợ lý là trang chủ cố định (/). Ở trang khác bấm để quay về; ở chính trang Trợ lý bấm để mở menu lịch sử / cuộc trò chuyện mới ---
export const ASSISTANT_NEW_EVENT = "thclinic:assistant-new-conversation";
export const ASSISTANT_HISTORY_EVENT = "thclinic:assistant-open-history";

function AssistantFab({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const inner = (
    <>
      <span className="assistant-fab-halo" aria-hidden />
      <span className="assistant-fab-core" aria-hidden>
        <img src="/th-clinic-logo.png" alt="" width={30} height={24} />
      </span>
      <span className="assistant-fab-spark assistant-fab-spark-a" aria-hidden />
      <span className="assistant-fab-spark assistant-fab-spark-b" aria-hidden />
      <span className="assistant-fab-label">Trợ lý AI</span>
    </>
  );
  if (pathname !== "/") return <Link href="/" className="assistant-fab" aria-label="Mở Trợ lý AI">{inner}</Link>;
  const choose = (eventName: string) => { setOpen(false); window.dispatchEvent(new Event(eventName)); };
  return (
    <Popover
      open={open} onOpenChange={setOpen} trigger="click" placement="topRight" arrow={false}
      content={(
        <div style={{ display: "grid", gap: 4, width: 220 }}>
          <button type="button" className="account-menu-item assistant-fab-item" onClick={() => choose(ASSISTANT_NEW_EVENT)}><PlusOutlined /> <span>Cuộc trò chuyện mới</span></button>
          <button type="button" className="account-menu-item assistant-fab-item" onClick={() => choose(ASSISTANT_HISTORY_EVENT)}><HistoryOutlined /> <span>Lịch sử trò chuyện</span></button>
        </div>
      )}
    >
      <button type="button" className="assistant-fab" aria-label="Menu Trợ lý AI" aria-haspopup="menu" aria-expanded={open}>{inner}</button>
    </Popover>
  );
}

// --- Main shell ---
export function ClinicShell({ children, displayName, subscriptionNotice = null, subscriptionReadOnly = false }: { children: ReactNode; displayName: string; subscriptionNotice?: SubscriptionNotice | null; subscriptionReadOnly?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifState, setNotifState] = useState<NotificationState | null>(null);
  const [notifError, setNotifError] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setNotifLoading(true);
      try {
        const res = await fetch("/api/inventory/alerts");
        if (!res.ok) throw new Error("alerts");
        setNotifState(await res.json() as NotificationState);
        setNotifError(false);
      } catch { setNotifError(true); }
      finally { setNotifLoading(false); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }


  const active = selectedKey(pathname);
  const openKeys = openKey(pathname);

  return (
    <Layout className="clinic-shell-layout" style={{ minHeight: "100vh" }}>
      <Sider className="clinic-sider"
        collapsible collapsed={collapsed} onCollapse={setCollapsed} width={248} trigger={null}
        style={{ background: "var(--sidebar)", borderRight: "1px solid var(--line)", position: "fixed", insetBlock: 0, left: 0, zIndex: 20, overflowY: "auto" }}
      >
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Mở sidebar" : "Thu sidebar"} aria-expanded={!collapsed} style={{ width: "100%", border: 0, background: "transparent", textAlign: "left", display: "flex", alignItems: "center", gap: 11, padding: collapsed ? "16px 0" : "16px 20px", justifyContent: collapsed ? "center" : "flex-start" }}>
          <img src="/th-clinic-logo.png" alt="" width={34} height={28} style={{ flexShrink: 0, objectFit: "contain" }} />
          {!collapsed && (
            <div>
              <div style={{ color: "var(--ink)", fontFamily: '"Fira Code", monospace', fontSize: 13, fontWeight: 700, letterSpacing: "0.08em" }}>TH CLINIC</div>
              <div style={{ color: "var(--muted)", fontSize: 11 }}>Clinical workspace</div>
            </div>
          )}
        </button>
        <Menu mode="inline" theme="light" className="clinic-menu" selectedKeys={[active]} defaultOpenKeys={openKeys} items={mainItems} style={{ background: "transparent", border: "none" }} />
        <div style={{ borderTop: "1px solid var(--line)", padding: collapsed ? "12px 8px" : "12px 16px", display: "flex", alignItems: "center", justifyContent: collapsed ? "center" : "flex-start", gap: 10, marginTop: "auto" }}>
          <Popover
            open={accountOpen} onOpenChange={setAccountOpen} trigger="click" placement={collapsed ? "rightBottom" : "topRight"} arrow={false}
            content={(
              <div style={{ display: "grid", gap: 4, width: 220 }}>
                <Link href="/profile" onClick={() => setAccountOpen(false)} style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 8, padding: "8px 10px", color: "var(--ink)" }} className="account-menu-item">
                  <UserOutlined /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
                </Link>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 10px" }}>
                  <span>Giao diện {theme === "dark" ? "tối" : "sáng"}</span>
                  <Switch checkedChildren="☀" unCheckedChildren="☾" checked={theme === "light"} onChange={toggleTheme} aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"} />
                </div>
                <button type="button" onClick={logout} className="account-menu-item" style={{ display: "flex", alignItems: "center", gap: 10, border: 0, borderRadius: 8, padding: "8px 10px", background: "transparent", color: "var(--danger)", font: "inherit", textAlign: "left", width: "100%" }}>
                  <LogoutOutlined /> <span>Đăng xuất</span>
                </button>
              </div>
            )}
          >
            <button type="button" aria-label="Tài khoản và cài đặt" style={{ display: "flex", alignItems: "center", gap: 10, flex: collapsed ? "none" : 1, minWidth: 0, border: 0, background: "transparent", padding: 0, textAlign: "left", color: "inherit" }}>
              <Avatar style={{ background: "var(--avatar-bg)", color: "var(--primary-dark)", fontWeight: 700, flexShrink: 0 }}>{displayName.slice(0, 1)}</Avatar>
              {!collapsed && (
                <span style={{ flex: 1, overflow: "hidden" }}>
                  <span style={{ display: "block", color: "var(--ink)", fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
                  <span style={{ display: "block", color: "var(--muted)", fontSize: 11 }}>Chủ phòng khám</span>
                </span>
              )}
              {!collapsed && <SettingOutlined style={{ color: "var(--muted)" }} />}
            </button>
          </Popover>
        </div>
      </Sider>

      <Layout style={{ marginLeft: collapsed ? 80 : 248, transition: "margin-left 0.2s" }}>
        <div style={{ position: "fixed", top: 14, right: 24, zIndex: 15, display: "flex", alignItems: "center", gap: 4 }}>
          <GlobalSearch />
          <Popover open={notifOpen} onOpenChange={setNotifOpen} title="Cảnh báo tồn kho" content={<NotificationContent state={notifState} error={notifError} loading={notifLoading} onClose={() => setNotifOpen(false)} />} trigger="click" placement="bottomRight">
              <Badge count={unacknowledgedCount(notifState)} overflowCount={99} size="small" offset={[-8, 8]}>
                <Button type="text" shape="circle" icon={<BellOutlined style={{ fontSize: 22 }} />} aria-label="Thông báo tồn kho" style={{ width: 44, height: 44 }} />
              </Badge>
            </Popover>
        </div>
        <Content style={{ padding: "64px 32px 64px", width: "100%" }}>
          <SubscriptionBanner notice={subscriptionNotice} />
          <SubscriptionReadOnlyProvider readOnly={subscriptionReadOnly}>{children}</SubscriptionReadOnlyProvider>
        </Content>
        <AssistantFab pathname={pathname} />
      </Layout>
    </Layout>
  );
}
