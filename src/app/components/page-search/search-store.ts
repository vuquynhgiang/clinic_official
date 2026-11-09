"use client";

import { useEffect, useSyncExternalStore } from "react";

export type SearchFilterOption = { value: string; label: string };
/** Cùng nhóm là HOẶC, khác nhóm là VÀ (quy ước của backend). */
export type SearchFilterGroup = { key: string; options: SearchFilterOption[] };
export type SearchState = { query: string; filters: Record<string, string[]> };
export type SearchConfig = {
  placeholder: string;
  groups: SearchFilterGroup[];
  state: SearchState;
  onChange: (next: SearchState) => void;
};

/**
 * Mỗi trang danh sách đăng ký ô tìm kiếm + bộ lọc của chính nó; thanh tìm kiếm chung (GlobalSearch, mở từ icon cạnh chuông) chỉ là
 * giao diện. Trang không đăng ký thì icon bị ẩn. Dùng store ngoài React để đăng ký trong effect mà không cần setState.
 */
let current: SearchConfig | null = null;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function registerSearch(config: SearchConfig): () => void {
  current = config;
  const mine = ++version;
  emit();
  return () => {
    // Chờ hết lượt cập nhật hiện tại: nếu cùng lúc có đăng ký mới (cấu hình mới, hoặc React Strict Mode chạy lại effect với đúng
    // cấu hình cũ) thì version đã tăng và không được xóa, nếu không icon tìm kiếm biến mất.
    queueMicrotask(() => { if (version === mine) { current = null; emit(); } });
  };
}

/** Chỉ để test và đọc đồng bộ ngoài React. */
export function getSearchConfig(): SearchConfig | null {
  return current;
}

export function useSearchConfig(): SearchConfig | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => current,
    () => null,
  );
}

/** Trang gọi hook này với `config` đã useMemo. */
export function usePageSearch(config: SearchConfig) {
  useEffect(() => registerSearch(config), [config]);
}

export function hasActiveSearch(state: SearchState): boolean {
  return state.query.trim() !== "" || Object.values(state.filters).some((values) => values.length > 0);
}
