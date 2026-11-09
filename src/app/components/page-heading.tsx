import type { ReactNode } from "react";

/** Đầu trang nghiệp vụ dùng chung: tiêu đề + ghi chú ngắn bên dưới. */
export function PageHeading({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return (
    <div>
      <h2 className="page-heading-title">{title}</h2>
      {note && <p className="page-heading-note">{note}</p>}
    </div>
  );
}
