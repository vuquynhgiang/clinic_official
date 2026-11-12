import type { FormProps } from "antd";

/**
 * Bộ chuẩn form tạo/sửa/xem của hệ thống (trừ Phiếu khám): nhãn bên trái, ô nhập chỉ gạch dưới, dấu * sau nhãn, tiêu đề nhóm màu chủ đạo (class `std-section`).
 * Dùng: `<Form {...STD_FORM_PROPS}>`. Popup chứa form nên `centered`, cho đóng khi bấm ra ngoài, thân popup cuộn bằng class `std-form-scroll`.
 */
export const STD_FORM_PROPS: Pick<FormProps, "layout" | "variant" | "labelCol" | "labelAlign" | "colon" | "className" | "requiredMark"> = {
  layout: "horizontal", variant: "underlined", labelCol: { flex: "190px" }, labelAlign: "left", colon: false, className: "std-form", requiredMark: true,
};
