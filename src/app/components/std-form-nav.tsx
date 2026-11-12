"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Tabs } from "antd";

export type SectionTab = { key: string; label: string };

/**
 * Tab neo ở đầu form dài nhiều nhóm: bấm tab thì vùng cuộn (class `std-form-scroll`) cuộn tới nhóm đó, cuộn tay thì tab đổi theo vị trí.
 * Nhóm đầu tiên không có tiêu đề riêng vì tên của nó đã là tab đầu; dùng `<SectionAnchor nav id first>` để đánh dấu từng nhóm.
 */
export function useSectionNav(keys: string[]) {
  const container = useRef<HTMLDivElement>(null);
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const [active, setActive] = useState(keys[0] ?? "");

  function jump(key: string) {
    setActive(key);
    const box = container.current;
    const target = anchors.current[key];
    if (box && target) box.scrollTo({ top: key === keys[0] ? 0 : Math.max(0, target.offsetTop - 4), behavior: "smooth" });
  }

  function onScroll() {
    const box = container.current;
    if (!box) return;
    const present = keys.filter((key) => anchors.current[key]);
    if (present.length === 0) return;
    const nearBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    let current = present[0];
    for (const key of present) if ((anchors.current[key]?.offsetTop ?? 0) <= box.scrollTop + 24) current = key;
    setActive(nearBottom ? present[present.length - 1] : current);
  }

  const setAnchor = (key: string) => (node: HTMLElement | null) => { anchors.current[key] = node; };
  return { container, active, jump, onScroll, setAnchor, setActive };
}

export type SectionNav = ReturnType<typeof useSectionNav>;

export function SectionTabs({ nav, items }: { nav: SectionNav; items: SectionTab[] }) {
  return <Tabs size="small" activeKey={nav.active} onChange={nav.jump} style={{ marginBottom: 4 }} items={items.map((item) => ({ key: item.key, label: item.label }))} />;
}

/** Vùng cuộn chứa các nhóm (thay cho `std-form-scroll` thuần): gắn ref và theo dõi cuộn để tab đổi theo vị trí. */
export function SectionScroll({ nav, children }: { nav: SectionNav; children: ReactNode }) {
  // Điểm duy nhất gắn ref của hook vào DOM; quy tắc refs của React Compiler không phân biệt được ref truyền qua props.
  // eslint-disable-next-line react-hooks/refs
  return <div ref={nav.container} onScroll={nav.onScroll} className="std-form-scroll std-form-scroll-tabs">{children}</div>;
}

/** Điểm neo của một nhóm. `first`: không vẽ tiêu đề (đã có ở tab đầu), chỉ giữ điểm neo. */
export function SectionAnchor({ nav, id, title, first = false, style, children }: { nav: SectionNav; id: string; title: string; first?: boolean; style?: CSSProperties; children?: ReactNode }) {
  return first
    ? <div ref={nav.setAnchor(id)} aria-label={title} />
    : <h3 className="std-section" style={style} ref={nav.setAnchor(id)}>{title}{children}</h3>;
}
