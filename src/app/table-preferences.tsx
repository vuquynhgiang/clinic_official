"use client";

import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from "react";

const MIN_COLUMN_WIDTH = 96;
const MAX_COLUMN_WIDTH = 480;
const KEYBOARD_RESIZE_STEP = 16;

function clampWidth(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, value)) : fallback;
}

function readOrder<T extends string>(key: string, defaultOrder: readonly T[]): T[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "null") as unknown;
    if (Array.isArray(parsed) && parsed.length === defaultOrder.length && new Set(parsed.map(String)).size === defaultOrder.length && parsed.every((column) => defaultOrder.includes(String(column) as T))) {
      return parsed.map(String) as T[];
    }
  } catch { /* Preference bị hỏng hoặc trình duyệt chặn storage; dùng thứ tự mặc định. */ }
  return [...defaultOrder];
}

function readWidths<T extends string>(key: string, defaultOrder: readonly T[], defaultWidths: Readonly<Record<T, number>>): Record<T, number> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "null") as Partial<Record<T, number>> | null;
    return Object.fromEntries(defaultOrder.map((column) => [column, clampWidth(Number(parsed?.[column]), defaultWidths[column])])) as Record<T, number>;
  } catch {
    return { ...defaultWidths };
  }
}

function readHidden<T extends string>(key: string, defaultOrder: readonly T[], defaultHidden: readonly T[]): T[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "null") as unknown;
    if (Array.isArray(parsed)) return parsed.map(String).filter((column): column is T => defaultOrder.includes(column as T));
  } catch { /* Preference bị hỏng; dùng cột ẩn mặc định. */ }
  return [...defaultHidden];
}

function writePreference(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Không làm hỏng thao tác khi trình duyệt chặn storage. */ }
}

/**
 * Preference dùng chung cho bảng dữ liệu: thứ tự cột và độ rộng cột, lưu vào localStorage,
 * kéo thả để đổi vị trí, kéo mép hoặc dùng phím mũi tên trái/phải để resize.
 *
 * Đọc preference sau khi mount (không đọc trong render) để tránh hydration mismatch giữa
 * server và client — xem "Known pitfalls" trong AGENTS.md.
 */
export function useTableColumns<T extends string>(storageKey: string, defaultOrder: readonly T[], defaultWidths: Readonly<Record<T, number>>, defaultHidden: readonly T[] = []) {
  const [order, setOrder] = useState<T[]>(() => [...defaultOrder]);
  const [widths, setWidths] = useState<Record<T, number>>(() => ({ ...defaultWidths }));
  const [hidden, setHidden] = useState<T[]>(() => [...defaultHidden]);
  const [draggedColumn, setDraggedColumn] = useState<T | null>(null);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const widthsRef = useRef(widths);
  useEffect(() => { widthsRef.current = widths; }, [widths]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setOrder(readOrder(`${storageKey}.order`, defaultOrder));
      setWidths(readWidths(`${storageKey}.widths`, defaultOrder, defaultWidths));
      setHidden(readHidden(`${storageKey}.hidden`, defaultOrder, defaultHidden));
      setPreferencesReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storageKey xác định bảng nào; default* chỉ dùng làm fallback ban đầu.
  }, [storageKey]);

  useEffect(() => {
    if (!preferencesReady) return;
    writePreference(`${storageKey}.order`, order);
  }, [order, preferencesReady, storageKey]);
  useEffect(() => {
    if (!preferencesReady) return;
    writePreference(`${storageKey}.widths`, widths);
  }, [preferencesReady, storageKey, widths]);

  useEffect(() => {
    if (!preferencesReady) return;
    writePreference(`${storageKey}.hidden`, hidden);
  }, [hidden, preferencesReady, storageKey]);

  function toggleColumn(column: T) {
    setHidden((current) => current.includes(column) ? current.filter((item) => item !== column) : [...current, column]);
  }

  function startDrag(event: DragEvent<HTMLTableCellElement | HTMLTableRowElement>, column: T) {
    event.dataTransfer.effectAllowed = "move";
    setDraggedColumn(column);
  }
  function endDrag() { setDraggedColumn(null); }
  function moveColumn(target: T) {
    if (!draggedColumn || draggedColumn === target) return;
    setOrder((current) => {
      const next = [...current];
      const from = next.indexOf(draggedColumn);
      const to = next.indexOf(target);
      if (from < 0 || to < 0) return current;
      next.splice(from, 1);
      next.splice(to, 0, draggedColumn);
      return next;
    });
    setDraggedColumn(null);
  }
  function startResize(event: PointerEvent<HTMLSpanElement>, column: T) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = widthsRef.current[column];
    function move(moveEvent: globalThis.PointerEvent) {
      const next = { ...widthsRef.current, [column]: clampWidth(startWidth + moveEvent.clientX - startX, defaultWidths[column]) };
      widthsRef.current = next;
      setWidths(next);
    }
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }
  function keyboardResize(column: T, direction: "left" | "right") {
    const delta = direction === "right" ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP;
    setWidths((current) => ({ ...current, [column]: clampWidth(current[column] + delta, defaultWidths[column]) }));
  }
  function handleResizeKeyDown(event: { key: string; preventDefault: () => void }, column: T) {
    if (event.key === "ArrowLeft") { event.preventDefault(); keyboardResize(column, "left"); }
    else if (event.key === "ArrowRight") { event.preventDefault(); keyboardResize(column, "right"); }
  }

  return { columns: order, hidden, toggleColumn, widths, draggedColumn, startDrag, endDrag, moveColumn, startResize, handleResizeKeyDown };
}

export type TableColumnPreferences<T extends string> = ReturnType<typeof useTableColumns<T>>;

/** Header cột dùng chung: kéo thả để đổi vị trí, kéo mép hoặc phím mũi tên để resize. */
export function ColumnHeader<T extends string>({ column, label, preferences, draggable = true, resizerClassName = "column-resizer" }: { column: T; label: string; preferences: TableColumnPreferences<T>; draggable?: boolean; resizerClassName?: string }) {
  return (
    <th
      draggable={draggable}
      onDragStart={draggable ? (event) => preferences.startDrag(event, column) : undefined}
      onDragEnd={draggable ? preferences.endDrag : undefined}
      onDragOver={draggable ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } : undefined}
      onDrop={draggable ? () => preferences.moveColumn(column) : undefined}
      className={preferences.draggedColumn === column ? "is-dragging" : ""}
      title={draggable ? "Kéo để đổi vị trí cột" : undefined}
    >
      {label}
      <span
        className={resizerClassName}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={`Điều chỉnh độ rộng cột ${label}`}
        aria-valuemin={MIN_COLUMN_WIDTH}
        aria-valuemax={MAX_COLUMN_WIDTH}
        aria-valuenow={preferences.widths[column]}
        onPointerDown={(event) => preferences.startResize(event, column)}
        onKeyDown={(event) => preferences.handleResizeKeyDown(event, column)}
      />
    </th>
  );
}
