"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTheme } from "@/app/theme-provider";
import {
  Layout, Menu, Avatar, Badge, Button, Popover, Spin, Typography, Switch,
  Tooltip,
  type MenuProps,
} from "antd";
import {
  HomeOutlined, UserAddOutlined, UserOutlined, FileTextOutlined, InboxOutlined,
  BellOutlined, BarChartOutlined, LogoutOutlined, DownOutlined,
  MedicineBoxOutlined, DatabaseOutlined, WarningOutlined, AuditOutlined,
  SwapOutlined, ImportOutlined, ExportOutlined,
} from "@ant-design/icons";

const { Sider, Header, Content } = Layout;
const { Text } = Typography;

// --- Nav structure ---
const mainItems: MenuProps["items"] = [
  { key: "/", icon: <HomeOutlined />, label: <Link href="/">Dashboard</Link> },
  { key: "/patients", icon: <UserAddOutlined />, label: <Link href="/patients">Bệnh nhân</Link> },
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

// --- Main shell ---
export function ClinicShell({ children, displayName }: { children: ReactNode; displayName: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifState, setNotifState] = useState<NotificationState | null>(null);
  const [notifError, setNotifError] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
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

  // Health check backend mỗi 30s, hiển thị ở cuối sidebar — không gắn vào DB, chỉ xác nhận
  // app Next.js đang trả lời được (xem src/app/api/health/route.ts).
  useEffect(() => {
    let cancelled = false;
    async function checkHealth() {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (!cancelled) setBackendOnline(res.ok);
      } catch { if (!cancelled) setBackendOnline(false); }
    }
    void checkHealth();
    const interval = window.setInterval(checkHealth, 30_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }


  const active = selectedKey(pathname);
  const openKeys = openKey(pathname);

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider
        collapsible collapsed={collapsed} onCollapse={setCollapsed} width={248} trigger={null}
        style={{ background: "var(--sidebar)", position: "fixed", insetBlock: 0, left: 0, zIndex: 20, overflowY: "auto" }}
      >
        <Link href="/" aria-label="TH Clinic, về Dashboard" style={{ display: "flex", alignItems: "center", gap: 11, padding: collapsed ? "16px 0" : "16px 20px", justifyContent: collapsed ? "center" : "flex-start" }}>
          <div style={{ display: "grid", width: 34, height: 34, placeItems: "center", flexShrink: 0, borderRadius: 8, background: "#b65947", color: "#fff", fontFamily: '"Fira Code", monospace', fontSize: 12, fontWeight: 700 }}>TH</div>
          {!collapsed && (
            <div>
              <div style={{ color: "#fff", fontFamily: '"Fira Code", monospace', fontSize: 13, fontWeight: 700, letterSpacing: "0.08em" }}>TH CLINIC</div>
              <div style={{ color: "#ffffffa6", fontSize: 11 }}>Clinical workspace</div>
            </div>
          )}
        </Link>
        <Menu mode="inline" theme="dark" selectedKeys={[active]} defaultOpenKeys={openKeys} items={mainItems} style={{ background: "transparent", border: "none" }} />
        <div style={{ borderTop: "1px solid #ffffff1f", padding: collapsed ? "12px 8px" : "12px 16px", display: "flex", alignItems: "center", gap: 10, marginTop: "auto" }}>
          <Avatar style={{ background: "var(--avatar-bg)", color: "var(--primary-dark)", fontWeight: 700, flexShrink: 0 }}>{displayName.slice(0, 1)}</Avatar>
          {!collapsed && (
            <div style={{ flex: 1, overflow: "hidden" }}>
              <div style={{ color: "#fff", fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</div>
              <div style={{ color: "#ffffffa6", fontSize: 11 }}>Chủ phòng khám</div>
            </div>
          )}
          {!collapsed && <Button type="text" icon={<LogoutOutlined />} onClick={logout} aria-label="Đăng xuất" style={{ color: "#ffffffa6" }} />}
        </div>
        <div style={{ padding: collapsed ? "8px 0" : "8px 16px 14px", display: "flex", alignItems: "center", gap: 8, justifyContent: collapsed ? "center" : "flex-start" }}>
          <span style={{ position: "relative", width: 7, height: 7, flexShrink: 0 }}>
            {backendOnline && (
              <span
                className="clinic-status-dot-ping"
                style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "#52c41a" }}
              />
            )}
            <span
              style={{
                position: "relative", width: 7, height: 7, borderRadius: "50%", display: "block",
                background: backendOnline === null ? "#8c8c8c" : backendOnline ? "#52c41a" : "#ff4d4f",
                boxShadow: backendOnline === null ? "0 0 0 3px #8c8c8c33" : backendOnline ? "0 0 0 3px #52c41a33" : "0 0 0 3px #ff4d4f33",
              }}
            />
          </span>
          {!collapsed && (
            <span style={{ color: "#ffffffa6", fontSize: 11 }}>
              {backendOnline === null ? "Đang kiểm tra kết nối..." : backendOnline ? "Phòng khám đang hoạt động" : "Mất kết nối máy chủ"}
            </span>
          )}
        </div>
      </Sider>

      <Layout style={{ marginLeft: collapsed ? 80 : 248, transition: "margin-left 0.2s" }}>
        <Header style={{ display: "flex", alignItems: "center", gap: 16, padding: "0 32px", background: "var(--surface)", borderBottom: "1px solid var(--line)", position: "sticky", top: 0, zIndex: 10 }}>
          <Button type="text" icon={<DownOutlined rotate={collapsed ? -90 : 90} />} onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Mở sidebar" : "Thu sidebar"} style={{ fontSize: 16 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginLeft: "auto" }}>
            <Popover open={notifOpen} onOpenChange={setNotifOpen} title="Cảnh báo tồn kho" content={<NotificationContent state={notifState} error={notifError} loading={notifLoading} onClose={() => setNotifOpen(false)} />} trigger="click" placement="bottomRight">
              <Badge count={unacknowledgedCount(notifState)} overflowCount={99} size="small">
                <Button shape="circle" icon={<BellOutlined />} aria-label="Thông báo tồn kho" />
              </Badge>
            </Popover>
            <Tooltip title={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}>
              <Switch checkedChildren="☀" unCheckedChildren="☾" checked={theme === "light"} onChange={toggleTheme} aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"} />
            </Tooltip>
            <Link href="/profile" aria-label="Mở hồ sơ cá nhân" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600 }}>
              <Avatar size={30} style={{ background: "var(--avatar-bg)", color: "var(--primary-dark)", fontWeight: 700, fontSize: 12 }}>{displayName.slice(0, 1)}</Avatar>
              <span>{displayName}</span>
              <UserOutlined />
            </Link>
          </div>
        </Header>
        <Content style={{ padding: "32px 32px 64px", width: "100%" }}>
          {children}
        </Content>
      </Layout>
    </Layout>
  );
}
