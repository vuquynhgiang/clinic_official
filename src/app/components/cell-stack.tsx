import type { ReactNode } from "react";

/** Ô bảng hai dòng: dòng chính đậm và dòng phụ nhỏ, mờ ngay bên dưới (mã bệnh nhân dưới tên, ghi chú dưới tên dịch vụ), sát nhau, không có khoảng hở của dòng đôi. */
export function CellStack({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  return (
    <div className="cell-stack">
      <div className="cell-stack-primary">{primary}</div>
      {secondary ? <div className="cell-stack-secondary">{secondary}</div> : null}
    </div>
  );
}
