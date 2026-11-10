"use client";

import type { ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HolderOutlined } from "@ant-design/icons";

/** Thẻ kéo thả được trong một cột; chỉ tay nắm ở góc thẻ nhận kéo, các nút trên thẻ vẫn bấm bình thường. */
export function SortableCard({ id, label, disabled, children }: { id: string; label: string; disabled: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  return (
    <div ref={setNodeRef} className="queue-card" style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.55 : 1, zIndex: isDragging ? 2 : undefined }}>
      {!disabled && (
        <button type="button" ref={setActivatorNodeRef} className="queue-card-handle" aria-label={`Kéo để đổi thứ tự ${label}`} {...attributes} {...listeners}><HolderOutlined /></button>
      )}
      {children}
    </div>
  );
}
