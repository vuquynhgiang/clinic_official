import { z } from "zod";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import { listStockReport } from "@/server/inventory/application/inventory-report-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { PrismaInventoryReportRepository } from "@/server/inventory/adapters/prisma-inventory-report-repository";
import { buildOcrProposal, OcrConfigurationError, resolveOcrEngine, type OcrProposal } from "@/server/inventory/ocr/ocr-receipt-service";
import { OcrAllEnginesFailedError } from "@/server/inventory/ocr/fallback-ocr-engine";
import { describeOcrError } from "@/server/inventory/ocr/ocr-errors";
import { getFileStorage } from "@/server/storage";
import { clinicToday, dateToDateOnly, formatDateOnlyVi } from "@/shared/clinic-date";
import { readDailyMovement } from "../adapters/prisma-assistant-queries";
import { listPendingDocuments } from "./pending-documents";
import type { AssistantTool, ToolContext, ToolOutput } from "../domain/assistant-types";
import { AssistantDomainError } from "../domain/permissions";
import { REPORT_TOOLS } from "./report-tools";
import { createDispatchDraft, createReceiptDraft, loadOwnedUpload } from "./draft-service";

const RESULT_LIMIT = 20;

const MOVEMENT_LABEL: Record<string, string> = {
  NHAP: "Nhập kho", XUAT: "Xuất kho", DIEU_CHINH: "Điều chỉnh", CHUYEN_VI_TRI: "Chuyển vị trí", HUY: "Hủy", TRA_NHA_CUNG_CAP: "Trả nhà cung cấp",
};
const REPORT_STATUS_LABEL: Record<string, string> = {
  ALL: "Tất cả", ACTIVE: "Đang dùng", INACTIVE: "Ngừng dùng", LOW_STOCK: "Dưới mức tồn tối thiểu", EXPIRING: "Sắp hết hạn", EXPIRED: "Đã hết hạn", ZERO_STOCK: "Hết hàng",
};

const traTonSchema = z.object({ search: z.string().trim().max(200).optional(), view: z.enum(["product", "location"]).optional() });
const baoCaoTonSchema = z.object({ status: z.enum(["ALL", "ACTIVE", "LOW_STOCK", "EXPIRING", "EXPIRED", "ZERO_STOCK"]).optional() });
const nhapXuatTonSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

const traTon: AssistantTool = {
  name: "tra_ton",
  label: "Tra tồn",
  description: "Tra cứu số lượng tồn theo tên hoặc mã vạch thuốc, có thể xem theo từng lô và vị trí kệ. Chỉ đọc.",
  parameters: {
    type: "object",
    properties: {
      search: { type: "string", description: "Tên thuốc, một phần tên hoặc mã vạch; khớp ở bất kỳ vị trí nào trong tên. Nếu người dùng hỏi \"bắt đầu bằng\", chỉ nêu các thuốc có tên thực sự bắt đầu như vậy khi tóm tắt. Bỏ trống để xem tồn nhiều nhất." },
      view: { type: "string", enum: ["product", "location"], description: "product = tổng theo thuốc (mặc định), location = theo từng lô và vị trí kệ." },
    },
  },
  permission: "stock.read",
  async run(args, { prisma }): Promise<ToolOutput> {
    const input = traTonSchema.parse(args ?? {});
    const view = input.view ?? "product";
    const result = await listStock({ view, search: input.search ?? "", page: 1, pageSize: RESULT_LIMIT }, new PrismaInventoryStockRepository(prisma));
    const note = result.total > result.items.length ? `Hiển thị ${result.items.length}/${result.total} dòng đầu, thu hẹp từ khóa để xem chính xác hơn.` : undefined;
    if (result.view === "product") {
      const rows = result.items.flatMap((item) => item.scope === "product"
        ? [{ name: item.medicine.name, barcode: item.medicine.barcode, unit: item.medicine.unitBase, qty: item.qtyOnHand, usable: item.usableQtyOnHand }]
        : []);
      return {
        data: { view, total: result.total, items: rows },
        card: { type: "table", title: input.search ? `Tồn kho: ${input.search}` : "Tồn kho theo thuốc", note, columns: [{ key: "name", label: "Thuốc" }, { key: "unit", label: "Đơn vị" }, { key: "qty", label: "Tồn", align: "right" }, { key: "usable", label: "Dùng được", align: "right" }], rows },
      };
    }
    const rows = result.items.flatMap((item) => item.scope === "location"
      ? [{ name: item.medicine.name, lot: item.lot.lotNumber, expiry: item.lot.expiredDate ? formatDateOnlyVi(dateToDateOnly(item.lot.expiredDate)) : "—", location: item.location.code, qty: item.qtyOnHand }]
      : []);
    return {
      data: { view, total: result.total, items: rows },
      card: { type: "table", title: input.search ? `Tồn theo lô: ${input.search}` : "Tồn theo lô và vị trí", note, columns: [{ key: "name", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "expiry", label: "Hạn dùng" }, { key: "location", label: "Vị trí" }, { key: "qty", label: "Tồn", align: "right" }], rows },
    };
  },
};

const baoCaoTon: AssistantTool = {
  name: "bao_cao_ton",
  label: "Báo cáo tồn",
  description: "Báo cáo tồn kho theo trạng thái: dưới mức tồn tối thiểu, sắp hết hạn, đã hết hạn, hết hàng. Chỉ đọc.",
  parameters: {
    type: "object",
    properties: { status: { type: "string", enum: ["ALL", "ACTIVE", "LOW_STOCK", "EXPIRING", "EXPIRED", "ZERO_STOCK"], description: "Trạng thái cần lọc. Mặc định ALL." } },
  },
  permission: "report.read",
  async run(args, { prisma, now }): Promise<ToolOutput> {
    const input = baoCaoTonSchema.parse(args ?? {});
    const status = input.status ?? "ALL";
    const result = await listStockReport({ status, page: 1, pageSize: RESULT_LIMIT }, new PrismaInventoryReportRepository(prisma), now);
    const rows = result.items.map((item) => ({
      name: item.medicineName, lot: item.lotNumber, expiry: item.expiryDate ? formatDateOnlyVi(item.expiryDate) : "—",
      days: item.daysUntilExpiry, location: item.locationCode, qty: item.qtyOnHand, status: REPORT_STATUS_LABEL[item.status] ?? item.status,
    }));
    return {
      data: { status, clinicDate: result.clinicDate, totalRows: result.totalRows, totalQty: result.totalQty, items: rows },
      card: {
        type: "table", title: `Báo cáo tồn: ${REPORT_STATUS_LABEL[status]} (${result.totalRows} dòng)`,
        note: result.totalRows > rows.length ? `Hiển thị ${rows.length}/${result.totalRows} dòng đầu. Xem đầy đủ ở menu Báo cáo.` : undefined,
        columns: [{ key: "name", label: "Thuốc" }, { key: "lot", label: "Lô" }, { key: "expiry", label: "Hạn dùng" }, { key: "location", label: "Vị trí" }, { key: "qty", label: "Tồn", align: "right" }, { key: "status", label: "Trạng thái" }],
        rows,
      },
    };
  },
};

const baoCaoNhapXuatTon: AssistantTool = {
  name: "bao_cao_nhap_xuat_ton_ngay",
  label: "Nhập xuất tồn ngày",
  description: "Tổng hợp số lượng nhập, xuất và tồn kho hiện tại trong một ngày nghiệp vụ. Chỉ đọc.",
  parameters: { type: "object", properties: { date: { type: "string", description: "Ngày YYYY-MM-DD. Bỏ trống = hôm nay." } } },
  permission: "report.read",
  async run(args, { prisma, now }): Promise<ToolOutput> {
    const input = nhapXuatTonSchema.parse(args ?? {});
    const date = input.date ?? clinicToday(now);
    const movement = await readDailyMovement(prisma, date);
    return {
      data: movement,
      card: {
        type: "table", title: `Nhập, xuất, tồn ngày ${formatDateOnlyVi(date)}`,
        note: `Tổng nhập ${movement.totalIn}, tổng xuất ${movement.totalOut}, tồn hiện tại ${movement.stockOnHand}.`,
        columns: [{ key: "type", label: "Loại biến động" }, { key: "movements", label: "Số bút toán", align: "right" }, { key: "qtyIn", label: "Vào", align: "right" }, { key: "qtyOut", label: "Ra", align: "right" }],
        rows: movement.byType.map((row) => ({ type: MOVEMENT_LABEL[row.type] ?? row.type, movements: row.movements, qtyIn: row.qtyIn, qtyOut: row.qtyOut })),
      },
    };
  },
};

const lietKePhieuCho: AssistantTool = {
  name: "liet_ke_phieu_cho_xac_nhan",
  label: "Phiếu chờ xác nhận",
  description: "Liệt kê các phiếu kho đang ở trạng thái nháp, chờ xác nhận (nhập, kiểm kê, chuyển, xuất). Chỉ đọc. Thẻ kết quả cho người dùng xem chi tiết và tự bấm Duyệt; bạn không có công cụ duyệt phiếu, hãy hướng dẫn người dùng bấm nút trên thẻ.",
  parameters: { type: "object", properties: {} },
  permission: "stock.read",
  async run(_args, ctx): Promise<ToolOutput> {
    const { total, items } = await listPendingDocuments(ctx);
    return {
      data: { total, items: items.map((item) => ({ kind: item.kind, code: item.code, date: item.date, line_count: item.lineCount, total_amount: item.totalAmount })) },
      // Thẻ có nút Duyệt và xem chi tiết từng phiếu; LLM không có công cụ duyệt, việc ghi kho chỉ xảy ra khi người dùng bấm.
      card: { type: "pending", title: `Phiếu đang chờ xác nhận (${total})`, note: total > items.length ? `Hiển thị ${items.length}/${total} phiếu mới nhất.` : undefined, items },
    };
  },
};

const DRAFT_NOTICE = "Đã tạo phiếu NHÁP, CHƯA ghi vào kho. Người dùng phải kiểm tra và bấm Xác nhận trên thẻ phiếu để ghi nhận.";

const docChungTuSchema = z.object({ upload_id: z.string().uuid() });
const receiptLineSchema = z.object({
  name: z.string().trim().min(1).max(200), quantity: z.number().int().min(1).max(100_000), lot_number: z.string().max(100).optional(), expiry_date: z.string().optional(),
  purchase_price: z.number().int().min(0).optional(),
});
const taoPhieuNhapSchema = z.object({
  source_upload_id: z.string().uuid().optional(), location_code: z.string().max(100).optional(), receipt_date: z.string().optional(), note: z.string().max(500).optional(),
  lines: z.array(receiptLineSchema).max(100).optional(),
}).refine((value) => value.source_upload_id || (value.lines && value.lines.length > 0), { message: "Cần source_upload_id hoặc lines." });
const taoPhieuXuatSchema = z.object({
  dispatch_type: z.enum(["HUY", "TRA_NHA_CUNG_CAP"]), supplier_name: z.string().max(200).optional(), reason: z.string().trim().min(1).max(500),
  lines: z.array(z.object({ name: z.string().trim().min(1).max(200), quantity: z.number().int().min(1).max(100_000), lot_number: z.string().max(100).optional(), location_code: z.string().max(100).optional() })).min(1).max(100),
});

async function readInvoiceWithOcr(context: ToolContext, image: Buffer, contentType: string): Promise<OcrProposal> {
  try {
    if (context.readInvoice) return await context.readInvoice(context.prisma, image, contentType);
    return await buildOcrProposal(context.prisma, resolveOcrEngine("auto"), image, contentType, "auto");
  } catch (error) {
    if (error instanceof OcrConfigurationError) throw new AssistantDomainError("INTERNAL_ERROR", "Chưa cấu hình đọc ảnh chứng từ (OCR).");
    if (error instanceof OcrAllEnginesFailedError) throw new AssistantDomainError("INTERNAL_ERROR", "Không đọc được chứng từ, bạn thử ảnh rõ nét hơn nhé.");
    const described = describeOcrError(error);
    throw new AssistantDomainError("INTERNAL_ERROR", described ? `Không đọc được chứng từ: ${described}.` : "Không đọc được chứng từ lúc này.");
  }
}

const docChungTu: AssistantTool = {
  name: "doc_chung_tu",
  label: "Đọc chứng từ",
  description: "Đọc ảnh chứng từ (phiếu giao hàng, hóa đơn) người dùng đã đính kèm và trích các dòng hàng. Chỉ đọc, chưa tạo phiếu. Dùng upload_id do hệ thống cung cấp.",
  parameters: { type: "object", properties: { upload_id: { type: "string", description: "Mã tệp đính kèm do hệ thống cung cấp trong tin nhắn." } }, required: ["upload_id"] },
  permission: "receipt.draft.create",
  async run(args, context): Promise<ToolOutput> {
    const input = docChungTuSchema.parse(args ?? {});
    const upload = await loadOwnedUpload(context, input.upload_id);
    const image = await getFileStorage().get(upload.storageKey);
    if (!image) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy tệp đã tải lên.");
    const proposal = await readInvoiceWithOcr(context, image, upload.mimeType);
    // Chữ trong ảnh là dữ liệu không tin cậy: JSONB của Postgres từ chối ký tự NUL (\u0000) nên bỏ trước khi lưu.
    await context.prisma.assistantUpload.update({ where: { id: upload.id }, data: { proposal: JSON.parse(JSON.stringify(proposal).replace(/\\u0000/g, "")) } });
    const rows = proposal.lines.map((line) => ({
      name: line.rawProductName, quantity: line.quantity, lot: line.lotNumber || "—", expiry: line.expiryDate ? formatDateOnlyVi(line.expiryDate) : "—",
      match: !line.included ? "Bỏ qua" : line.match ? line.match.name : "Không có trong danh mục",
    }));
    return {
      data: { invoiceDate: proposal.invoiceDate, providerName: proposal.providerName, lineCount: rows.length, matched: proposal.lines.filter((line) => line.included && line.match).length, lines: rows.slice(0, 40) },
      card: {
        type: "table", title: `Đã đọc chứng từ${proposal.providerName ? ` của ${proposal.providerName}` : ""} (${rows.length} dòng)`,
        columns: [{ key: "name", label: "Tên trên chứng từ" }, { key: "quantity", label: "SL", align: "right" }, { key: "lot", label: "Lô" }, { key: "expiry", label: "Hạn dùng" }, { key: "match", label: "Khớp danh mục" }],
        rows, note: "Dòng không khớp danh mục sẽ không vào phiếu nháp.",
      },
    };
  },
};

const taoPhieuNhap: AssistantTool = {
  name: "tao_phieu_nhap",
  label: "Tạo phiếu nhập nháp",
  description: "Tạo NHÁP phiếu nhập kho. Không ghi tồn kho thật; người dùng phải bấm Xác nhận trên giao diện. Từ ảnh chứng từ: gọi doc_chung_tu trước rồi truyền source_upload_id (không tự chép dòng hàng). Từ lời người dùng: truyền lines.",
  parameters: {
    type: "object",
    properties: {
      source_upload_id: { type: "string", description: "Mã tệp đã đọc bằng doc_chung_tu. Khi có, dòng hàng lấy đúng từ kết quả đọc." },
      location_code: { type: "string", description: "Vị trí nhập đúng như người dùng nói: mã đầy đủ, hoặc cách gọi tự nhiên như \"kệ 2\", \"tầng 2\", \"kệ A tầng 3\" (số = tầng, chữ cái = kệ). Bỏ trống nếu người dùng chưa nói." },
      receipt_date: { type: "string", description: "Ngày nhập YYYY-MM-DD. Bỏ trống = hôm nay." },
      note: { type: "string", description: "Ghi chú phiếu." },
      lines: {
        type: "array", description: "Dòng hàng khi không có ảnh.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Tên thuốc" }, quantity: { type: "integer", description: "Số lượng" }, lot_number: { type: "string" },
            expiry_date: { type: "string", description: "YYYY-MM-DD" }, purchase_price: { type: "integer", description: "Đơn giá nhập (giá mua) theo Cái. Bỏ trống nếu người dùng không nói." },
          },
          required: ["name", "quantity"],
        },
      },
    },
  },
  permission: "receipt.draft.create",
  async run(args, context): Promise<ToolOutput> {
    const input = taoPhieuNhapSchema.parse(args ?? {});
    const draft = await createReceiptDraft(context, {
      uploadId: input.source_upload_id, locationCode: input.location_code, receiptDate: input.receipt_date, note: input.note,
      lines: input.lines?.map((line) => ({ name: line.name, quantity: line.quantity, lotNumber: line.lot_number, expiryDate: line.expiry_date, purchasePrice: line.purchase_price })),
    });
    return { data: { draft_id: draft.id, status: draft.status, line_count: draft.payload.lines.length, warnings: draft.warnings, blocking_issues: [...draft.issues, ...Object.values(draft.lineIssues).flat()], notice: DRAFT_NOTICE }, card: { type: "draft", draft } };
  },
};

const taoPhieuXuat: AssistantTool = {
  name: "tao_phieu_xuat",
  label: "Tạo phiếu xuất nháp",
  description: "Tạo NHÁP phiếu xuất kho loại HUY (hủy thuốc) hoặc TRA_NHA_CUNG_CAP. Không ghi tồn kho thật; người dùng phải bấm Xác nhận. Không dùng cho xuất theo toa.",
  parameters: {
    type: "object",
    properties: {
      dispatch_type: { type: "string", enum: ["HUY", "TRA_NHA_CUNG_CAP"] },
      supplier_name: { type: "string", description: "Bắt buộc khi trả nhà cung cấp." },
      reason: { type: "string", description: "Lý do xuất kho." },
      lines: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string", description: "Tên thuốc" }, quantity: { type: "integer" }, lot_number: { type: "string", description: "Số lô nếu có nhiều lô" }, location_code: { type: "string", description: "Mã vị trí nếu có nhiều vị trí" } },
          required: ["name", "quantity"],
        },
      },
    },
    required: ["dispatch_type", "reason", "lines"],
  },
  permission: "issue.draft.create",
  async run(args, context): Promise<ToolOutput> {
    const input = taoPhieuXuatSchema.parse(args ?? {});
    const draft = await createDispatchDraft(context, {
      dispatchType: input.dispatch_type, supplierName: input.supplier_name, reason: input.reason,
      lines: input.lines.map((line) => ({ name: line.name, quantity: line.quantity, lotNumber: line.lot_number, locationCode: line.location_code })),
    });
    return { data: { draft_id: draft.id, status: draft.status, line_count: draft.payload.lines.length, warnings: draft.warnings, blocking_issues: [...draft.issues, ...Object.values(draft.lineIssues).flat()], notice: DRAFT_NOTICE }, card: { type: "draft", draft } };
  },
};

export const ASSISTANT_TOOLS: readonly AssistantTool[] = [traTon, baoCaoTon, baoCaoNhapXuatTon, ...REPORT_TOOLS, lietKePhieuCho, docChungTu, taoPhieuNhap, taoPhieuXuat];

export function findTool(name: string): AssistantTool | undefined {
  return ASSISTANT_TOOLS.find((tool) => tool.name === name);
}
