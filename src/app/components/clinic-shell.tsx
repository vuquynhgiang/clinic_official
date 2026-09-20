"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

type NavItem = { href: string; label: string; icon: "home" | "patient" | "visit" | "box" | "bell" | "report" };

const navItems: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "home" },
  { href: "/patients", label: "Bệnh nhân", icon: "patient" },
  { href: "/visits", label: "Phiếu khám", icon: "visit" },
  { href: "/inventory", label: "Danh sách thuốc", icon: "box" },
  { href: "/reminders", label: "Nhắc hẹn", icon: "bell" },
  { href: "/reports", label: "Báo cáo", icon: "report" },
];

const inventoryNavItems: NavItem[] = [
  { href: "/inventory/stock", label: "Tồn kho", icon: "box" },
  { href: "/inventory/count", label: "Kiểm kê", icon: "box" },
  { href: "/inventory/operations", label: "Chuyển kho", icon: "box" },
  { href: "/inventory/receipts", label: "Nhập kho", icon: "box" },
  { href: "/inventory/dispatch", label: "Xuất kho", icon: "box" },
];

type Theme = "light" | "dark";
const themeStorageKey = "thclinic.theme";
function getTheme(): Theme { if (typeof window === "undefined") return "light"; const stored = window.localStorage.getItem(themeStorageKey); return stored === "dark" ? "dark" : "light"; }
function subscribeTheme(callback: () => void) { window.addEventListener("thclinic-theme-change", callback); return () => window.removeEventListener("thclinic-theme-change", callback); }

type NotificationState = { total: number; expiryAlerts: Array<{ id: string; medicineName: string; lotNumber: string; severityLabel: string }>; lowStockAlerts: Array<{ id: string; medicineName: string; qtyOnHand: number; reorderThreshold: number }> };

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<NotificationState | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/inventory/alerts");
      if (!response.ok) throw new Error("alerts");
      setState(await response.json() as NotificationState);
      setError(false);
    } catch { setError(true); }
    finally { setLoading(false); }
  }

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, []);

  return <div className="notification-control">
    <button type="button" className="notification-button" aria-label={`Thông báo tồn kho${state?.total ? `, ${state.total} cảnh báo` : ""}`} aria-expanded={open} onClick={() => { setOpen((current) => !current); void load(); }}><Icon name="bell" />{state?.total ? <span className="notification-badge" aria-label={`${state.total} cảnh báo`}>{state.total > 99 ? "99+" : state.total}</span> : null}</button>
    {open ? <div className="notification-popover" role="dialog" aria-label="Thông báo tồn kho">
      <div className="notification-popover-heading"><strong>Cảnh báo tồn kho</strong><button type="button" className="icon-button" aria-label="Đóng thông báo" title="Đóng" onClick={() => setOpen(false)}>×</button></div>
      {loading ? <p className="table-hint">Đang tải cảnh báo…</p> : error ? <div><p className="inline-error" role="alert">Không thể tải cảnh báo.</p><button type="button" className="secondary-button compact-button" onClick={() => void load()}>Thử lại</button></div> : state && state.total === 0 ? <p className="table-hint">Không có cảnh báo cần xử lý.</p> : <div className="notification-list">{state?.expiryAlerts.slice(0, 5).map((alert) => <Link key={alert.id} href="/reports?tab=stock" onClick={() => setOpen(false)}><strong>{alert.medicineName}</strong><span>Lô {alert.lotNumber} · {alert.severityLabel}</span></Link>)}{state?.lowStockAlerts.slice(0, 5).map((alert) => <Link key={alert.id} href="/reports?tab=stock" onClick={() => setOpen(false)}><strong>{alert.medicineName}</strong><span>Tồn {alert.qtyOnHand} / ngưỡng {alert.reorderThreshold}</span></Link>)}<Link className="notification-view-all" href="/reports?tab=stock" onClick={() => setOpen(false)}>Xem báo cáo tồn</Link></div>}
    </div> : null}
  </div>;
}

function Icon({ name }: { name: NavItem["icon"] }) {
  const paths = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9" /><path d="M9 20v-6h6v6" /></>,
    patient: <><circle cx="9" cy="8" r="3" /><path d="M3 20c.4-3 2.4-5 6-5s5.6 2 6 5" /><path d="M16 11h5M18.5 8.5v5" /></>,
    visit: <><path d="M6 3h12v18H6z" /><path d="M9 7h6M9 11h6M9 15h3" /><path d="M9 3v3h6V3" /></>,
    box: <><path d="m3 7 9-4 9 4-9 4z" /><path d="M3 7v10l9 4 9-4V7M12 11v10" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    report: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function ClinicShell({ children, displayName }: { children: ReactNode; displayName: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(true);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => "light" as Theme);

  function closeMenu() {
    setMenuOpen(false);
    window.setTimeout(() => menuButtonRef.current?.focus(), 0);
  }

  useEffect(() => {
    if (!menuOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeMenu();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem(themeStorageKey, next);
    window.dispatchEvent(new Event("thclinic-theme-change"));
  }

  function navigation(className: string) {
    return <nav className={className} aria-label="Điều hướng chính">
      <p className="nav-section-label">VẬN HÀNH</p>
      {navItems.map((item) => {
        const active = item.href === "/" ? pathname === "/" : item.href === "/inventory" ? pathname === "/inventory" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return <Link key={item.href} href={item.href} className={`nav-item${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined} onClick={menuOpen ? closeMenu : undefined}>
          <Icon name={item.icon} /><span>{item.label}</span>
        </Link>;
      })}
      <div className={`nav-group${inventoryOpen ? " is-open" : " is-collapsed"}`} aria-label="Quản lý kho">
        <button type="button" className={`nav-parent${inventoryNavItems.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)) ? " is-active" : ""}`} aria-expanded={inventoryOpen} aria-controls="inventory-submenu" onClick={() => setInventoryOpen((open) => !open)}><Icon name="box" /><span>Quản lý kho</span><span className="nav-parent-chevron" aria-hidden="true">{inventoryOpen ? "⌃" : "⌄"}</span></button>
        {inventoryOpen ? <div id="inventory-submenu" className="nav-submenu">{inventoryNavItems.map((item) => { const active = pathname === item.href || pathname.startsWith(`${item.href}/`); return <Link key={item.href} href={item.href} className={`nav-subitem${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined} onClick={menuOpen ? closeMenu : undefined}><span>{item.label}</span></Link>; })}</div> : null}
      </div>
    </nav>;
  }

  return <div className="clinic-shell">
    <aside className="clinic-sidebar"> 
      <Link className="clinic-brand" href="/" aria-label="TH Clinic, về Dashboard"><span className="brand-mark">TH</span><span><strong>TH CLINIC</strong><small>Clinical workspace</small></span></Link>
      {navigation("desktop-nav")}
      <div className="sidebar-footer"><span className="doctor-avatar" aria-hidden="true">{displayName.slice(0, 1)}</span><div><strong>{displayName}</strong><small>Chủ phòng khám</small></div><button className="logout-icon-button" type="button" onClick={logout} aria-label="Đăng xuất"><span aria-hidden="true">↪</span></button></div>
    </aside>
    <div className="clinic-main">
      <header className="clinic-topbar">
        <button ref={menuButtonRef} type="button" className="menu-trigger" aria-label="Mở điều hướng" aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen((open) => !open)}><span aria-hidden="true">☰</span></button>
        <div className="topbar-context"><span className="status-dot" aria-hidden="true" /> <span>Phòng khám đang hoạt động</span></div>
        <div className="topbar-actions"><NotificationBell /><button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}>{theme === "dark" ? "☼" : "☾"}</button><div className="topbar-user"><span className="doctor-avatar small" aria-hidden="true">{displayName.slice(0, 1)}</span><span>{displayName}</span></div></div>
      </header>
      {menuOpen ? <div className="mobile-nav-backdrop" aria-hidden="true" onClick={closeMenu} /> : null}
      <aside id="mobile-navigation" className={`mobile-navigation${menuOpen ? " is-open" : ""}`} aria-label="Điều hướng di động">{navigation("mobile-nav")}<button type="button" className="mobile-logout" onClick={logout}>Đăng xuất</button></aside>
      <main className="clinic-content">{children}</main>
    </div>
  </div>;
}
