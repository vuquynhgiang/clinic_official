"use client";

import { useEffect, useState } from "react";

/** Chiều cao hiện tại của phần đầu trang đang dính (vd. `.settings-top`), để tiêu đề cột bảng dính ngay dưới nó (`sticky.offsetHeader` của antd). Đổi theo khi đầu trang xuống dòng. */
export function useStickyOffset(selector: string): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) return;
    const update = () => setOffset(Math.round(element.getBoundingClientRect().height));
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [selector]);
  return offset;
}
