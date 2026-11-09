"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Input, type InputRef } from "antd";
import { CheckOutlined, CloseOutlined, FilterOutlined, SearchOutlined } from "@ant-design/icons";
import { hasActiveSearch, useSearchConfig, type SearchFilterGroup, type SearchState } from "@/app/components/page-search/search-store";

const DEBOUNCE_MS = 350;

function toggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

function groupLabel(group: SearchFilterGroup, selected: string[]): string {
  return group.options.filter((option) => selected.includes(option.value)).map((option) => option.label).join(" hoặc ");
}

/**
 * Icon tìm kiếm cạnh chuông thông báo; bấm thì mở thanh tìm kiếm (con trỏ đã nằm sẵn trong ô nhập) và nút Bộ lọc.
 * Thanh chung cho mọi trang danh sách, nhận cấu hình của trang đang mở qua search-store. Trợ lý AI không dùng.
 */
export function GlobalSearch() {
  const config = useSearchConfig();
  const pathname = usePathname();
  // Mở theo trang: chuyển trang thì thanh tự đóng, không bật lại khi trang khác đăng ký cấu hình.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<InputRef>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const open = Boolean(config) && openFor === pathname;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(event.target as Node)) { setPanelOpen(false); setOpenFor(null); } };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { if (panelOpen) setPanelOpen(false); else setOpenFor(null); } };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("mousedown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open, panelOpen]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  if (!config) return null;
  const active = hasActiveSearch(config.state);

  function commit(next: SearchState) { clearTimeout(timerRef.current); configRef.current?.onChange(next); }
  function openBar() { setDraft(config?.state.query ?? ""); setPanelOpen(false); setOpenFor(pathname); }
  function onType(value: string) {
    setDraft(value);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { const latest = configRef.current; if (latest) latest.onChange({ query: value, filters: latest.state.filters }); }, DEBOUNCE_MS);
  }
  function setFilters(filters: Record<string, string[]>) { commit({ query: draft, filters }); }
  function clearGroup(key: string) { setFilters({ ...config!.state.filters, [key]: [] }); }

  return (
    <>
      <Badge dot={active} offset={[-8, 8]} color="var(--primary)">
        <Button type="text" shape="circle" icon={<SearchOutlined style={{ fontSize: 22 }} />} aria-label="Tìm kiếm" aria-expanded={open} onClick={() => (open ? setOpenFor(null) : openBar())} style={{ width: 44, height: 44 }} />
      </Badge>
      {open && (
        <div ref={rootRef} className="global-search" role="search">
          <div className="global-search-bar">
            <SearchOutlined className="global-search-icon" aria-hidden />
            {config.groups.map((group) => {
              const selected = config.state.filters[group.key] ?? [];
              if (selected.length === 0) return null;
              return (
                <span key={group.key} className="global-search-chip">
                  <FilterOutlined aria-hidden />
                  <span>{groupLabel(group, selected)}</span>
                  <button type="button" aria-label={`Bỏ lọc ${groupLabel(group, selected)}`} onClick={() => clearGroup(group.key)}><CloseOutlined /></button>
                </span>
              );
            })}
            <Input
              ref={inputRef} autoFocus variant="borderless" className="global-search-input" value={draft} maxLength={200} allowClear
              placeholder={config.placeholder} aria-label={config.placeholder}
              onChange={(event) => onType(event.target.value)} onPressEnter={() => commit({ query: draft, filters: config.state.filters })}
            />
            {config.groups.length > 0 && (
              <>
                <span className="global-search-divider" aria-hidden />
                <Button type="text" shape="round" icon={<FilterOutlined />} aria-expanded={panelOpen} onClick={() => setPanelOpen((value) => !value)}>Bộ lọc</Button>
              </>
            )}
          </div>
          {panelOpen && (
            <div className="global-search-panel">
              <div className="global-search-panel-title"><FilterOutlined aria-hidden /> Bộ lọc</div>
              {config.groups.map((group, index) => (
                <div key={group.key} className={index > 0 ? "global-search-group global-search-group-divided" : "global-search-group"}>
                  {group.options.map((option) => {
                    const selected = (config.state.filters[group.key] ?? []).includes(option.value);
                    return (
                      <button key={option.value} type="button" role="checkbox" aria-checked={selected} className="global-search-option" onClick={() => setFilters({ ...config.state.filters, [group.key]: toggle(config.state.filters[group.key] ?? [], option.value) })}>
                        <span className="global-search-check">{selected && <CheckOutlined aria-hidden />}</span>
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
