"use client";

import type { ReactNode } from "react";
import { CheckOutlined } from "@ant-design/icons";

/** Một nhóm dữ liệu lớn của phiếu khám: chỉ nhóm có viền, các trường bên trong chỉ có đường gạch dưới. */
export function Group({ id, title, icon, extra, children }: { id: string; title: string; icon?: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="vp-group">
      <header className="vp-group-head"><h3>{icon}{title}</h3>{extra}</header>
      {children}
    </section>
  );
}

export function FieldGrid({ children }: { children: ReactNode }) { return <div className="vp-grid">{children}</div>; }

/** Một trường: nhãn nhỏ phía trên, giá trị (hoặc ô nhập kiểu gạch dưới) bên dưới, cùng một đường gạch dưới ở cả chế độ xem và sửa. */
export function Field({ label, wide, required, children }: { label: string; wide?: boolean; required?: boolean; children: ReactNode }) {
  return (
    <div className={`vp-field${wide ? " vp-field-wide" : ""}`}>
      <span className="vp-label">{label}{required && <span style={{ color: "var(--danger)" }}> *</span>}</span>
      <div className="vp-value">{children}</div>
    </div>
  );
}

export const Empty = () => <span className="vp-empty">—</span>;
export const orEmpty = (value: string | null | undefined) => value && value.trim() ? value : <Empty />;

/** Tiến độ khám dạng ngang: chấm tròn (đã xong có dấu tích, đang làm có vòng sáng) nối nhau bằng đường kẻ; đường nối tô màu chủ đạo tới bước đang làm. */
export function ProgressStepper({ steps }: { steps: Array<{ title: string; status: "finish" | "process" | "wait" }> }) {
  return (
    <ol className="vp-stepper" aria-label="Tiến độ phiếu khám">
      {steps.map((step, index) => (
        <li key={step.title} className="vp-step-wrap" aria-current={step.status === "process" ? "step" : undefined}>
          {index > 0 && <span className="vp-step-line" data-done={steps[index - 1].status === "finish"} aria-hidden />}
          <span className="vp-step" data-state={step.status}>
            <span className="vp-step-dot">{step.status === "finish" ? <CheckOutlined /> : index + 1}</span>
            <span className="vp-step-label">{step.title}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
