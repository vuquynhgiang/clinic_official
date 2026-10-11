export const OCR_INVOICE_PROMPT = `Đọc phiếu giao hàng/hóa đơn nhập thuốc trong ảnh. Mỗi sản phẩm là một dòng cha có đơn giá, giá sau chiết khấu, đã đặt, đã giao, thành tiền; bên dưới có thể có các dòng con là từng lô (số lô, HSD, số lượng). Sản phẩm chỉ có một dòng chứa luôn số lô và HSD thì tạo đúng một lô.
Bỏ qua dòng bị gạch tay và STT. Số "Tạm tính" cuối hóa đơn ghi vào subtotal; số tiền "Voucher giảm giá" ghi vào voucherAmount (số dương). Chép HSD NGUYÊN VĂN như in (vd 230428), không đổi định dạng. Số tiền là số nguyên, không dấu phân cách.
Trả đúng JSON:
{"providerName": string|null, "invoiceDate": "YYYY-MM-DD"|null, "subtotal": integer, "voucherAmount": integer, "products": [{"rawProductName": string, "unitPrice": integer, "discountedPrice": integer, "orderedQuantity": integer, "deliveredQuantity": integer, "totalAmount": integer, "lots": [{"lotNumber": string, "expiryRaw": string, "quantity": integer}]}]}
Không có thông tin thì để 0 hoặc "". Chỉ trả JSON.`;
