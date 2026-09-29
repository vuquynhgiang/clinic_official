import type { ReactNode } from "react";

/** Tiêu đề modal gọn một dòng: icon badge (theo token --primary/--surface) + tên. Dùng cho mọi modal form thay vì lặp eyebrow + tiêu đề. */
export function ModalTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <span style={{ display: "inline-grid", width: 28, height: 28, placeItems: "center", borderRadius: 8, background: "color-mix(in srgb, var(--primary) 12%, var(--surface))", color: "var(--primary)", fontSize: 14 }}>
        {icon}
      </span>
      <span>{children}</span>
    </span>
  );
}
