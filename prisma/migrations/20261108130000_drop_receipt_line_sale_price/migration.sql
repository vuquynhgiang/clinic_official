-- Phiếu nhập kho chỉ ghi đơn giá mua; giá bán thuộc danh mục thuốc, không phải thuộc tính của dòng nhập.
ALTER TABLE "inventory_receipt_lines" DROP COLUMN "sale_price";
