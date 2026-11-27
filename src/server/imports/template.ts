import ExcelJS from "exceljs";
import type { ColumnSpec } from "./columns";

/**
 * File mẫu .xlsx cho một loại nhập: sheet "Dữ liệu" có dòng tiêu đề (cột bắt buộc có dấu *) và một dòng ví dụ; sheet
 * "Hướng dẫn" giải thích từng cột. Người dùng xóa dòng ví dụ, điền dữ liệu, lưu rồi tải lên.
 */
export async function buildImportTemplate(title: string, columns: ReadonlyArray<ColumnSpec>): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TH Clinic";
  const data = workbook.addWorksheet("Dữ liệu");
  data.columns = columns.map((column) => ({ header: column.required ? `${column.header} *` : column.header, key: column.key, width: Math.max(14, column.header.length + 6) }));
  data.getRow(1).font = { bold: true };
  data.addRow(Object.fromEntries(columns.map((column) => [column.key, column.example])));
  data.getRow(2).font = { italic: true, color: { argb: "FF888888" } };
  data.views = [{ state: "frozen", ySplit: 1 }];

  const guide = workbook.addWorksheet("Hướng dẫn");
  guide.columns = [{ header: "Cột", key: "column", width: 26 }, { header: "Bắt buộc", key: "required", width: 10 }, { header: "Cách điền", key: "hint", width: 90 }];
  guide.getRow(1).font = { bold: true };
  for (const column of columns) guide.addRow({ column: column.header, required: column.required ? "Có" : "", hint: column.hint });
  guide.addRow({});
  guide.addRow({ column: "Lưu ý", hint: `${title}: dòng 2 của sheet Dữ liệu là ví dụ, hãy xóa trước khi nhập. Chỉ sheet đầu tiên được đọc; cột được nhận theo tên tiêu đề nên có thể đổi thứ tự hoặc thêm cột riêng. Sau khi tải lên, hệ thống cho xem trước từng dòng và chỉ ghi khi bạn xác nhận.` });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
