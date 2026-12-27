"use client";

import { formatDateOnlyVi } from "@/shared/clinic-date";
import { NAV_PERMISSIONS, ORGANIZATION_PERMISSIONS } from "@/shared/navigation";
import type { Permission } from "@/server/authz/permissions";
import { useCan } from "@/app/components/permissions";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useTheme } from "@/app/theme-provider";
import { GlobalSearch } from "@/app/components/global-search";
import { SubscriptionBanner } from "@/app/components/subscription-banner";
import { SubscriptionReadOnlyProvider } from "@/app/components/subscription-read-only";
import type { SubscriptionNotice } from "@/server/entitlement/subscription-notice";
import { ClinicSwitchModal } from "./clinic-switch-modal";
import { useBrandLogo } from "./brand";
import {
  Layout, Menu, Avatar, Badge, Button, Popover, Spin, Typography, Switch,
  type MenuProps,
} from "antd";
import {
  UserAddOutlined, UserOutlined, FileTextOutlined, InboxOutlined,
  BellOutlined, BarChartOutlined, LogoutOutlined, SettingOutlined, PlusOutlined, HistoryOutlined,
  DatabaseOutlined, AuditOutlined,
  SwapOutlined, ImportOutlined, ExportOutlined, CalendarOutlined, TeamOutlined, DollarOutlined, ApartmentOutlined, ProfileOutlined, ExperimentOutlined, MedicineBoxOutlined,
} from "@ant-design/icons";

const { Sider, Content } = Layout;
const { Text } = Typography;

// --- Nav structure ---
function buildMenu(can: (permission: Permission) => boolean, paymentEnabled: boolean, paraclinicalActive: boolean, inventoryVisible: boolean): MenuProps["items"] {
  const allowed = (path: string) => can(NAV_PERMISSIONS[path]);
  const showOrganization = ORGANIZATION_PERMISSIONS.some((permission) => can(permission));
  const showCatalogs = can("catalog.view") || (paraclinicalActive && can("paraclinical.catalog"));
  const only = (path: string, entry: NonNullable<MenuProps["items"]>[number]) => (allowed(path) ? [entry] : []);
  // Gói không có cờ kho và chưa từng có dữ liệu kho thì không hiện Kho, Quầy dược (D58).
  const inventory = !inventoryVisible ? [] : [
    ...only("/inventory/stock", { key: "/inventory/stock", icon: <DatabaseOutlined />, label: <Link href="/inventory/stock">Tồn kho</Link> }),
    ...only("/inventory/count", { key: "/inventory/count", icon: <AuditOutlined />, label: <Link href="/inventory/count">Kiểm kê</Link> }),
    ...only("/inventory/operations", { key: "/inventory/operations", icon: <SwapOutlined />, label: <Link href="/inventory/operations">Chuyển kho</Link> }),
    ...only("/inventory/receipts", { key: "/inventory/receipts", icon: <ImportOutlined />, label: <Link href="/inventory/receipts">Nhập kho</Link> }),
    ...only("/inventory/dispatch", { key: "/inventory/dispatch", icon: <ExportOutlined />, label: <Link href="/inventory/dispatch">Xuất kho</Link> }),
  ];
  return [
    ...only("/reports", { key: "/reports", icon: <BarChartOutlined />, label: <Link href="/reports">Báo cáo</Link> }),
    ...only("/patients", { key: "/patients", icon: <UserAddOutlined />, label: <Link href="/patients">Bệnh nhân</Link> }),
    ...only("/appointments", { key: "/appointments", icon: <CalendarOutlined />, label: <Link href="/appointments">Lịch hẹn</Link> }),
    ...only("/waiting-room", { key: "/waiting-room", icon: <TeamOutlined />, label: <Link href="/waiting-room">Phòng chờ</Link> }),
    ...only("/visits", { key: "/visits", icon: <FileTextOutlined />, label: <Link href="/visits">Phiếu khám</Link> }),
    ...(paraclinicalActive ? only("/paraclinical", { key: "/paraclinical", icon: <ExperimentOutlined />, label: <Link href="/paraclinical">Cận lâm sàng</Link> }) : []),
    ...(inventoryVisible && (can("pharmacy.dispense") || can("pharmacy.void")) ? [{ key: "/pharmacy", icon: <MedicineBoxOutlined />, label: <Link href="/pharmacy">Quầy dược</Link> }] : []),
    ...(paymentEnabled ? only("/debts", { key: "/debts", icon: <DollarOutlined />, label: <Link href="/debts">Công nợ</Link> }) : []),
    ...(inventory.length > 0 ? [{ key: "/inventory", icon: <InboxOutlined />, label: "Quản lý kho", children: inventory }] : []),
    ...(showOrganization || showCatalogs ? [{
      key: "/settings", icon: <SettingOutlined />, label: "Cấu hình hệ thống",
      children: [
        ...(showOrganization ? [{ key: "settings-org", icon: <ApartmentOutlined />, label: <Link href="/settings">Tổ chức</Link> }] : []),
        // Danh mục chung: thuốc và dụng cụ y tế (ai xem được danh mục thuốc) và dịch vụ cận lâm sàng (khi chặng đang chạy, quyền quản lý danh mục).
        ...(showCatalogs ? [{ key: "settings-catalogs", icon: <ProfileOutlined />, label: <Link href="/settings/catalogs">Danh mục chung</Link> }] : []),
      ],
    }] : []),
  ];
}

function selectedKey(pathname: string): string {
  if (pathname === "/") return "/";
  const inventorySubs = ["/inventory/stock", "/inventory/count", "/inventory/operations", "/inventory/receipts", "/inventory/dispatch"];
  if (pathname === "/settings/catalogs" || pathname.startsWith("/settings/paraclinical") || pathname.startsWith("/settings/medicines") || pathname.startsWith("/settings/diagnosis")) return "settings-catalogs";
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return "settings-org";
  const sub = inventorySubs.find((s) => pathname === s || pathname.startsWith(s + "/"));
  if (sub) return sub;
  const top = ["/patients", "/appointments", "/waiting-room", "/visits", "/paraclinical", "/pharmacy", "/debts", "/inventory", "/reports", "/settings"];
  return top.find((h) => pathname === h || pathname.startsWith(h + "/")) ?? pathname;
}

function openKey(pathname: string): string[] {
  if (pathname.startsWith("/inventory/")) return ["/inventory"];
  if (pathname.startsWith("/settings")) return ["/settings"];
  return [];
}

// Cảnh báo kho dẫn tới mẫu báo cáo hệ thống tương ứng (khóa mẫu ở reports/report-templates.ts).
const EXPIRY_REPORT_HREF = "/reports?template=stock-expiring";
const LOW_STOCK_REPORT_HREF = "/reports?template=stock-low";

// --- Notification types ---
type RevisitNotice = { visitId: string; patientName: string; patientCode: string; revisitDate: string; group: "DUE_TODAY" | "OVERDUE"; overdueDays: number };
type NotificationState = {
  total: number;
  revisits: RevisitNotice[];
  expiryAlerts: Array<{ id: string; lotId: string; severity: string; medicineName: string; lotNumber: string; severityLabel: string; acknowledged: boolean }>;
  lowStockAlerts: Array<{ id: string; medicineName: string; qtyOnHand: number; reorderThreshold: number }>;
};

// Tồn thấp không gắn với 1 lô cụ thể nên không có cơ chế "đã xem" (khác cảnh báo hạn dùng,
// acknowledge theo lotId) — không tính vào badge để tránh số đếm không bao giờ về 0 dù đã xem.
function unacknowledgedCount(state: NotificationState | null): number {
  if (!state) return 0;
  return state.expiryAlerts.filter((item) => !item.acknowledged).length + state.revisits.length;
}

function NotificationContent({ state, error, loading, onClose, onAcknowledge, canOpenVisit }: {
  state: NotificationState | null; error: boolean; loading: boolean; onClose: () => void; onAcknowledge: (alert: NotificationState["expiryAlerts"][number]) => void; canOpenVisit: boolean;
}) {
  if (loading) return <Spin size="small" style={{ display: "block", padding: "16px 0" }} />;
  if (error) return <Text type="danger">Không thể tải thông báo.</Text>;
  if (!state || state.total + state.revisits.length === 0) return <Text type="secondary">Không có thông báo cần xử lý.</Text>;
  return (
    <div style={{ display: "grid", gap: 6, width: 320 }}>
      {state.revisits.slice(0, 5).map((r) => (
        <Link key={r.visitId} href={canOpenVisit ? `/visits/${r.visitId}` : "/appointments"} onClick={onClose} style={{ display: "grid", gap: 2, borderRadius: 8, padding: "8px 10px", background: "var(--muted-surface)" }}>
          <Text strong style={{ fontSize: 13 }}>{r.patientName}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>{r.group === "OVERDUE" ? `Quá hạn tái khám ${r.overdueDays} ngày` : "Cần nhắc tái khám hôm nay"} · {formatDateOnlyVi(r.revisitDate)}</Text>
        </Link>
      ))}
      {state.revisits.length > 5 && <Text type="secondary" style={{ fontSize: 12 }}>và {state.revisits.length - 5} lịch tái khám khác</Text>}
      {state.expiryAlerts.slice(0, 5).map((a) => (
        <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, borderRadius: 8, padding: "8px 10px", background: "var(--muted-surface)", opacity: a.acknowledged ? 0.6 : 1 }}>
          <Link href={`${EXPIRY_REPORT_HREF}`} onClick={onClose} style={{ display: "grid", gap: 2, flex: 1, minWidth: 0 }}>
            <Text strong style={{ fontSize: 13 }}>{a.medicineName}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>Lô {a.lotNumber} · {a.severityLabel}</Text>
          </Link>
          {!a.acknowledged && <Button size="small" onClick={() => onAcknowledge(a)}>Đã xem</Button>}
        </div>
      ))}
      {state.lowStockAlerts.slice(0, 5).map((a) => (
        <Link key={a.id} href={LOW_STOCK_REPORT_HREF} onClick={onClose} style={{ display: "grid", gap: 2, borderRadius: 8, padding: "8px 10px", background: "var(--muted-surface)" }}>
          <Text strong style={{ fontSize: 13 }}>{a.medicineName}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>Tồn {a.qtyOnHand} / ngưỡng {a.reorderThreshold}</Text>
        </Link>
      ))}
      {state.total > 0 && (
        <div style={{ display: "flex", gap: 16, borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 4, fontSize: 13, fontWeight: 700 }}>
          <Link href={EXPIRY_REPORT_HREF} onClick={onClose} style={{ color: "var(--primary-dark)" }}>Báo cáo hạn dùng →</Link>
          <Link href={LOW_STOCK_REPORT_HREF} onClick={onClose} style={{ color: "var(--primary-dark)" }}>Báo cáo tồn thấp →</Link>
        </div>
      )}
    </div>
  );
}

// --- Nút Trợ lý AI nổi: Trợ lý là trang chủ cố định (/). Ở trang khác bấm để quay về; ở chính trang Trợ lý bấm để mở menu lịch sử / cuộc trò chuyện mới ---
export const ASSISTANT_NEW_EVENT = "thclinic:assistant-new-conversation";
export const ASSISTANT_HISTORY_EVENT = "thclinic:assistant-open-history";

function AssistantFab({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const logoUrl = useBrandLogo();
  const inner = (
    <>
      <span className="assistant-fab-halo" aria-hidden />
      <span className="assistant-fab-core" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- logo SVG tĩnh, không cần tối ưu ảnh của next/image */}
        <img src={logoUrl} alt="" width={30} height={24} style={{ objectFit: "contain" }} />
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
export function ClinicShell({ children, displayName, paymentEnabled = false, paraclinicalActive = false, inventoryVisible = true, roleText = "Chủ phòng khám", subscriptionNotice = null, subscriptionReadOnly = false, assistantEnabled = true, canSwitchClinic = false, clinicName = null }: { children: ReactNode; displayName: string; paymentEnabled?: boolean; paraclinicalActive?: boolean; inventoryVisible?: boolean; roleText?: string; subscriptionNotice?: SubscriptionNotice | null; subscriptionReadOnly?: boolean; assistantEnabled?: boolean; canSwitchClinic?: boolean; clinicName?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifState, setNotifState] = useState<NotificationState | null>(null);
  const [notifError, setNotifError] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const logoUrl = useBrandLogo();
  const { theme, toggleTheme } = useTheme();
  const can = useCan();
  const menuItems = buildMenu(can, paymentEnabled, paraclinicalActive, inventoryVisible);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setNotifLoading(true);
      try {
        // Cảnh báo kho và nhắc tái khám đọc độc lập: một nguồn lỗi vẫn hiển thị nguồn còn lại.
        const [alertsRes, revisitsRes] = await Promise.all([fetch("/api/inventory/alerts"), fetch("/api/reminders/revisits")]);
        if (!alertsRes.ok && !revisitsRes.ok) throw new Error("notifications");
        const alerts = alertsRes.ok ? await alertsRes.json() as Omit<NotificationState, "revisits"> : { total: 0, expiryAlerts: [], lowStockAlerts: [] };
        const revisits = revisitsRes.ok ? await revisitsRes.json() as { overdue: RevisitNotice[]; dueToday: RevisitNotice[] } : { overdue: [], dueToday: [] };
        setNotifState({ ...alerts, revisits: [...revisits.overdue, ...revisits.dueToday] });
        setNotifError(false);
      } catch { setNotifError(true); }
      finally { setNotifLoading(false); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  async function acknowledgeAlert(alert: NotificationState["expiryAlerts"][number]) {
    const res = await fetch("/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: alert.lotId, severity: alert.severity }) });
    if (res.ok) setNotifState((current) => current ? { ...current, expiryAlerts: current.expiryAlerts.map((item) => item.id === alert.id ? { ...item, acknowledged: true } : item) } : current);
  }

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
          {/* eslint-disable-next-line @next/next/no-img-element -- logo SVG tĩnh, không cần tối ưu ảnh của next/image */}
          <img src={logoUrl} alt="" width={34} height={28} style={{ flexShrink: 0, objectFit: "contain" }} />
          {!collapsed && (
            clinicName ? (
              // Tên phòng khám (tenant) thay chữ TH CLINIC; dòng dưới ghi nền tảng.
              <div style={{ minWidth: 0, textAlign: "left" }} title={clinicName}>
                <div style={{ color: "var(--ink)", fontSize: 14, fontWeight: 700, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{clinicName}</div>
                <div style={{ color: "var(--muted)", fontSize: 11 }}>{/^th\s*clinic$/i.test(clinicName.trim()) ? "Clinical workspace" : "TH Clinic"}</div>
              </div>
            ) : (
              <div>
                <div style={{ color: "var(--ink)", fontFamily: '"Fira Code", monospace', fontSize: 13, fontWeight: 700, letterSpacing: "0.08em" }}>TH CLINIC</div>
                <div style={{ color: "var(--muted)", fontSize: 11 }}>Clinical workspace</div>
              </div>
            )
          )}
        </button>
        <Menu mode="inline" theme="light" className="clinic-menu" selectedKeys={[active]} defaultOpenKeys={openKeys} items={menuItems} style={{ background: "transparent", border: "none" }} />
        <div style={{ borderTop: "1px solid var(--line)", padding: collapsed ? "12px 8px" : "12px 16px", display: "flex", alignItems: "center", justifyContent: collapsed ? "center" : "flex-start", gap: 10, marginTop: "auto" }}>
          <Popover
            open={accountOpen} onOpenChange={setAccountOpen} trigger="click" placement={collapsed ? "rightBottom" : "topRight"} arrow={false}
            content={(
              <div style={{ display: "grid", gap: 4, width: 220 }}>
                <Link href="/profile" onClick={() => setAccountOpen(false)} style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 8, padding: "8px 10px", color: "var(--ink)" }} className="account-menu-item">
                  <UserOutlined /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
                </Link>
                {canSwitchClinic && (
                  <button type="button" onClick={() => { setAccountOpen(false); setSwitchOpen(true); }} style={{ display: "flex", alignItems: "center", gap: 10, border: 0, borderRadius: 8, padding: "8px 10px", background: "transparent", color: "var(--ink)", cursor: "pointer", font: "inherit", textAlign: "left" }} className="account-menu-item">
                    <SwapOutlined /> <span>Đổi phòng khám</span>
                  </button>
                )}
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
                  <span style={{ display: "block", color: "var(--muted)", fontSize: 11 }}>{roleText}</span>
                </span>
              )}
              {!collapsed && <SettingOutlined style={{ color: "var(--muted)" }} />}
            </button>
          </Popover>
        </div>
      </Sider>

      {/* minWidth 0: khung nội dung không tự giãn theo bảng rộng (bảng cuộn ngang trong khung của nó, trang không tràn ở màn 13 inch). */}
      <Layout style={{ marginLeft: collapsed ? 80 : 248, transition: "margin-left 0.2s", minWidth: 0 }}>
        <div style={{ position: "fixed", top: 14, right: 24, zIndex: 15, display: "flex", alignItems: "center", gap: 4 }}>
          <GlobalSearch />
          <Popover open={notifOpen} onOpenChange={setNotifOpen} title="Thông báo" content={<NotificationContent state={notifState} error={notifError} loading={notifLoading} onClose={() => setNotifOpen(false)} onAcknowledge={(alert) => void acknowledgeAlert(alert)} canOpenVisit={can("visit.view")} />} trigger="click" placement="bottomRight">
              <Badge count={unacknowledgedCount(notifState)} overflowCount={99} size="small" offset={[-8, 8]}>
                <Button type="text" shape="circle" icon={<BellOutlined style={{ fontSize: 22 }} />} aria-label="Thông báo" style={{ width: 44, height: 44 }} />
              </Badge>
            </Popover>
        </div>
        <Content style={{ padding: "64px 32px 64px", width: "100%", minWidth: 0 }}>
          <SubscriptionBanner notice={subscriptionNotice} />
          <SubscriptionReadOnlyProvider readOnly={subscriptionReadOnly}>{children}</SubscriptionReadOnlyProvider>
        </Content>
        {assistantEnabled && can("assistant.use") && <AssistantFab pathname={pathname} />}
      </Layout>
      {canSwitchClinic && <ClinicSwitchModal open={switchOpen} onClose={() => setSwitchOpen(false)} />}
    </Layout>
  );
}
