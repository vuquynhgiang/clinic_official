import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as templateRoute } from "@/app/api/imports/[kind]/template/route";
import { POST as previewRoute } from "@/app/api/imports/[kind]/preview/route";
import { POST as commitRoute } from "@/app/api/imports/[kind]/commit/route";
import { POST as receiptRoute } from "@/app/api/inventory/receipts/route";
import { POST as countRoute } from "@/app/api/inventory/count/route";
import { POST as transferRoute } from "@/app/api/inventory/transfers/route";
import { POST as dispatchRoute } from "@/app/api/inventory/dispatch/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { createPatient } from "@/server/clinical/application/patient-service";
import { disconnectPrisma, getPrismaClient } from "@/server/db/prisma";
import { dateOnly, integer, mapColumns, choice } from "@/server/imports/columns";
import { PATIENT_COLUMNS } from "@/server/imports/patient-import";
import { previewInventoryDocumentImport } from "@/server/imports/inventory-document-import";
import { parseCsv, readImportTable } from "@/server/imports/table";
import { PrismaInventoryRepository } from "@/server/inventory/adapters/prisma-inventory-repository";
import { fingerprintLedgerCommand, parseLedgerCommand } from "@/server/inventory/domain/ledger-command";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));
const prisma = getPrismaClient();
const mockedDoctor = vi.mocked(getCurrentDoctor);
let doctorId = "";

const ctx = (kind: string) => ({ params: Promise.resolve({ kind }) });
const csv = (text: string, name = "data.csv") => new File([text], name, { type: "text/csv" });
async function xlsx(rows: unknown[][], name = "data.xlsx") {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Dữ liệu");
  for (const row of rows) sheet.addRow(row);
  return new File([new Uint8Array(await workbook.xlsx.writeBuffer())], name);
}
async function preview(kind: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await previewRoute(new Request(`http://localhost/api/imports/${kind}/preview`, { method: "POST", body: form }), ctx(kind));
  return { status: response.status, body: await response.json() };
}
async function commit(kind: string, body: unknown) {
  const response = await commitRoute(new Request(`http://localhost/api/imports/${kind}/commit`, { method: "POST", body: JSON.stringify(body) }), ctx(kind));
  return { status: response.status, body: await response.json() };
}
type Row = { rowNumber: number; status: string; errors: string[]; values: Record<string, unknown>; duplicates?: Array<{ id: string }> };

beforeEach(async () => {
  await resetTestDatabase(prisma);
  await prisma.doctorAccount.deleteMany();
  const doctor = await prisma.doctorAccount.create({ data: { username: "chu", displayName: "Chủ", passwordHash: "x", isOwner: true } });
  doctorId = doctor.id;
  mockedDoctor.mockResolvedValue({ id: doctor.id, username: "chu", displayName: "Chủ", sessionId: "s", isOwner: true, roles: [] });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

describe("đọc file", () => {
  it("CSV: BOM, dấu chấm phẩy (Excel tiếng Việt), ô có ngoặc kép, xuống dòng trong ô", () => {
    expect(parseCsv(Buffer.from("﻿Họ tên;Ghi chú\r\nAn;\"a; b\"\"c\"\"\nd\"\r\n"))).toEqual([["Họ tên", "Ghi chú"], ["An", 'a; b"c"\nd']]);
  });
  it("xlsx: đọc theo tên cột, bỏ dòng trống, ô ngày và số giữ kiểu", async () => {
    const file = await xlsx([["Họ và tên *", "Ngày sinh"], ["An", new Date(Date.UTC(1990, 4, 6))], [], ["Bình", 32999]]);
    const table = await readImportTable(Buffer.from(await file.arrayBuffer()), "x.xlsx");
    expect(table.rows.map((row) => row.rowNumber)).toEqual([2, 4]);
    expect(dateOnly(table.rows[0].cells["Ngày sinh"])).toBe("1990-05-06");
    expect(dateOnly(table.rows[1].cells["Ngày sinh"])).toBe("1990-05-06"); // số sê-ri ngày của Excel (32999 = 06/05/1990)
  });
  it("tên cột không phân biệt dấu/hoa thường, dấu * và tên gọi khác; báo cột bắt buộc còn thiếu", () => {
    const { mapping, missing } = mapColumns(["HO VA TEN *", "phai", "SĐT", "Cột riêng"], PATIENT_COLUMNS);
    expect([...mapping.values()]).toEqual(["fullName", "gender", "phoneRaw"]);
    expect(missing).toEqual([]);
    expect(mapColumns(["Họ tên"], PATIENT_COLUMNS).missing.map((c) => c.key)).toEqual(["gender"]);
  });
  it("giá trị ô: ngày nhiều kiểu, số tiền có dấu ngăn cách, lựa chọn không dấu", () => {
    expect(["15/03/1985", "1985-03-15", "15-3-1985", "31/02/2020", "abc"].map((v) => dateOnly(v))).toEqual(["1985-03-15", "1985-03-15", "1985-03-15", "invalid", "invalid"]);
    expect(["1.200.000", "1,200,000", "1 200 000", "15000đ", "12a", "", 7].map((v) => integer(v))).toEqual([1200000, 1200000, 1200000, 15000, Number.NaN, null, 7]);
    expect(choice("nu", ["Nam", "Nữ"] as const)).toBe("Nữ");
    expect(choice("xyz", ["Nam", "Nữ"] as const)).toBe("invalid");
  });
  it("từ chối: định dạng khác, file trống, không có dòng dữ liệu", async () => {
    expect((await preview("patients", new File(["x"], "a.txt"))).body.error.message).toMatch(/\.xlsx hoặc \.csv/);
    expect((await preview("patients", csv("Họ và tên,Giới tính\n"))).body.error.message).toMatch(/chưa có dòng dữ liệu/);
    expect((await preview("patients", csv("Tên thuốc\nX\n"))).body.error.message).toMatch(/thiếu cột bắt buộc/i);
  });
});

describe("nhập bệnh nhân", () => {
  async function existing() {
    return createPatient({ fullName: "Nguyễn Văn An", gender: "Nam", phoneRaw: "0901234567", address: "Địa chỉ cũ", notes: "Ghi chú cũ" }, doctorId, new PrismaPatientRepository(prisma), { idempotencyKey: randomUUID() });
  }

  it("xem trước: dòng hợp lệ, dòng lỗi (theo ô), dòng trùng hồ sơ đã có, dòng trùng trong file", async () => {
    const old = await existing();
    const result = await preview("patients", csv([
      "Họ và tên,Giới tính,Ngày sinh,Số điện thoại,Địa chỉ",
      "Trần Thị Bình,nữ,06/05/1990,0912000111,Hà Nội",
      ",Nam,,,",
      "Lê Văn C,không rõ giới,32/13/2000,,",
      "Nguyễn Văn An,Nam,,0901234567,Địa chỉ mới",
      "Trần Thị Bình,Nữ,,0912000111,",
    ].join("\n")));
    expect(result.status).toBe(200);
    const rows = result.body.rows as Row[];
    expect(rows.map((row) => [row.rowNumber, row.status])).toEqual([[2, "ok"], [3, "error"], [4, "error"], [5, "duplicate"], [6, "error"]]);
    expect(rows[1].errors.join()).toMatch(/Họ và tên/);
    expect(rows[2].errors.join(" ")).toMatch(/Giới tính.*không hợp lệ.*Ngày sinh.*không đọc được/);
    expect(rows[3].duplicates?.map((d) => d.id)).toEqual([old.id]);
    expect(rows[4].errors).toEqual(["Trùng với dòng 2 trong file."]);
    expect(result.body.counts).toEqual({ total: 5, ok: 1, duplicate: 1, error: 3 });
    expect(result.body.batchId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("xác nhận: tạo mới, ghi đè (ô trống và cột vắng giữ nguyên dữ liệu cũ), bỏ qua; bấm lại không tạo trùng", async () => {
    const old = await existing();
    const { body } = await preview("patients", csv("Họ và tên,Giới tính,Số điện thoại,Địa chỉ\nTrần Thị Bình,Nữ,0912000111,Hà Nội\nNguyễn Văn An,Nam,0901234567,\nPhạm D,Nam,0933000222,\n"));
    const rows = body.rows as Row[];
    const decisions = [
      { rowNumber: 2, values: rows[0].values, action: "create" },
      { rowNumber: 3, values: { ...rows[1].values, address: "Địa chỉ mới" }, action: "overwrite", targetId: old.id },
      { rowNumber: 4, values: rows[2].values, action: "skip" },
    ];
    const first = await commit("patients", { batchId: body.batchId, rows: decisions });
    expect(first.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(["created", "updated", "skipped"]);
    const updated = await prisma.patient.findUniqueOrThrow({ where: { id: old.id } });
    expect([updated.address, updated.notes]).toEqual(["Địa chỉ mới", "Ghi chú cũ"]); // cột Ghi chú vắng: giữ nguyên
    await commit("patients", { batchId: body.batchId, rows: decisions.slice(0, 1) });
    expect(await prisma.patient.count({ where: { fullName: "Trần Thị Bình" } })).toBe(1); // idempotent theo lần nhập + dòng
    expect(await prisma.auditEvent.count({ where: { action: "import.patients" } })).toBe(2);
  });

  it("xác nhận kiểm tra lại từ đầu: 'tạo mới' một dòng đang trùng bị từ chối; ghi đè hồ sơ không trùng bị từ chối; dữ liệu sửa tay sai bị từ chối", async () => {
    const old = await existing();
    const other = await createPatient({ fullName: "Người Khác", gender: "Nữ", phoneRaw: "0977000333" }, doctorId, new PrismaPatientRepository(prisma), { idempotencyKey: randomUUID() });
    const values = { fullName: "Nguyễn Văn An", gender: "Nam", phoneRaw: "0901234567" };
    const result = await commit("patients", { batchId: randomUUID(), rows: [
      { rowNumber: 2, values, action: "create" },
      { rowNumber: 3, values, action: "overwrite", targetId: other.id },
      { rowNumber: 4, values: { fullName: "", gender: "Nam" }, action: "create" },
    ] });
    expect(result.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(["failed", "failed", "failed"]);
    expect(await prisma.patient.count()).toBe(2);
    expect((await prisma.patient.findUniqueOrThrow({ where: { id: old.id } })).address).toBe("Địa chỉ cũ");
  });
});

describe("nhập danh mục thuốc", () => {
  it("xem trước và xác nhận: trùng theo tên (không dấu) hoặc mã vạch; ghi đè giữ cột vắng; giá bán < giá mua là lỗi", async () => {
    const { body: firstPreview } = await preview("medicines", csv("Tên thuốc,Đơn vị,Quy đổi,Giá bán,Giá mua,Mã vạch,Hoạt chất\nParacetamol 500mg,Hộp,100,1500,120000,893001,Paracetamol\n"));
    await commit("medicines", { batchId: firstPreview.batchId, rows: [{ rowNumber: 2, values: firstPreview.rows[0].values, action: "create" }] });
    const created = await prisma.medicine.findFirstOrThrow({ where: { name: "Paracetamol 500mg" } });

    const { body } = await preview("medicines", csv([
      "Ten thuoc,DVT,Gia ban,Gia mua,Ma vach",
      "PARACETAMOL 500MG,Hộp,2000,120000,",
      "Thuốc khác,Hộp,1000,1000,893001",
      "Thuốc mới,Viên,500,400,",
      "Thuốc lỗ,Viên,100,500,",
      "Thuốc sai đơn vị,Thùng,100,50,",
    ].join("\n")));
    const rows = body.rows as Row[];
    expect(rows.map((row) => row.status)).toEqual(["duplicate", "duplicate", "ok", "error", "error"]);
    expect(rows[0].duplicates?.[0].id).toBe(created.id);
    expect(rows[1].duplicates?.[0].id).toBe(created.id); // trùng mã vạch
    expect(rows[3].errors.join()).toMatch(/Giá bán/);
    expect(rows[4].errors.join()).toMatch(/Đơn vị "Thùng"/);

    const result = await commit("medicines", { batchId: body.batchId, rows: [
      { rowNumber: 2, values: rows[0].values, action: "overwrite", targetId: created.id },
      { rowNumber: 4, values: rows[2].values, action: "create" },
    ] });
    expect(result.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(["updated", "created"]);
    const after = await prisma.medicine.findUniqueOrThrow({ where: { id: created.id } });
    expect([after.price, after.activeIngredient, after.conversionUnit]).toEqual([2000, "Paracetamol", 100]); // cột vắng giữ nguyên
  });
});

describe("phiếu kho từ file", () => {
  async function stock() {
    const location = await prisma.location.create({ data: { code: "A1-01", warehouse: "Kho chính", shelfCode: "A", level: 1, storageType: "KE", active: true } });
    const target = await prisma.location.create({ data: { code: "B2-03", warehouse: "Kho chính", shelfCode: "B", level: 2, storageType: "KE", active: true } });
    const medicine = await prisma.medicine.create({ data: { name: "Amoxicillin 500mg", unitBase: "BOX", active: true, purchasePrice: 900, price: 1500 } });
    const twoLots = await prisma.medicine.create({ data: { name: "Vitamin C", unitBase: "BOX", active: true } });
    const post = async (medicineId: string, lotNumber: string, qty: number) => {
      const lot = await prisma.lot.create({ data: { medicineId, lotNumber, expiredDate: new Date("2030-01-01") } });
      const command = parseLedgerCommand({ type: "NHAP", locationId: location.id, medicineId, lotId: lot.id, qtyDelta: qty, idempotencyKey: randomUUID(), performedBy: "t" });
      await new PrismaInventoryRepository(prisma).postLedgerEntry(command, fingerprintLedgerCommand(command));
    };
    await post(medicine.id, "L1", 30);
    await post(twoLots.id, "V1", 5);
    await post(twoLots.id, "V2", 5);
    return { location, target, medicine };
  }
  const lines = (rows: Row[]) => rows.filter((row) => row.status === "ok").map((row) => row.values.line);
  const send = (route: (request: Request) => Promise<Response>, path: string, body: unknown) => route(new Request(`http://localhost/api/inventory/${path}`, { method: "POST", headers: { "Idempotency-Key": randomUUID() }, body: JSON.stringify(body) }));

  it("phiếu nhập: đối chiếu thuốc theo tên hoặc mã; giá trống lấy giá danh mục; lỗi hạn dùng, thuốc lạ; tạo nháp qua API thật", async () => {
    const { location } = await stock();
    const { body } = await preview("receipt", csv("Thuốc,Số lô,Hạn dùng,Số lượng,Giá nhập,Vị trí\nAmoxicillin 500mg,N1,31/12/2030,10,,A1-01\nThuốc không có,N2,31/12/2030,1,1,\nAmoxicillin 500mg,N3,01/01/2020,5,1,\n"));
    const rows = body.rows as Row[];
    expect(rows.map((row) => row.status)).toEqual(["ok", "error", "error"]);
    expect(rows[0].values.line).toMatchObject({ lotNumber: "N1", expiredDate: "2030-12-31", quantity: 10, purchasePrice: 900, allocations: [{ locationId: location.id, quantity: 10 }] });
    const created = await send(receiptRoute, "receipts", { lines: lines(rows) });
    expect(created.status).toBe(201);
    expect(await prisma.inventoryReceipt.count({ where: { status: "DRAFT" } })).toBe(1);
    expect(await prisma.inventoryLedger.count()).toBe(3); // nháp: chưa ghi sổ cái
  });

  it("phiếu nhập: người không có quyền xem giá vốn thì ô giá trống là lỗi, không lấy giá mua trong danh mục", async () => {
    await stock();
    const table = await readImportTable(Buffer.from("Thuốc,Hạn dùng,Số lượng,Giá nhập\nAmoxicillin 500mg,31/12/2030,10,\nAmoxicillin 500mg,31/12/2031,10,750\n"), "x.csv");
    const hidden = await previewInventoryDocumentImport(prisma, "receipt", table, { canViewCost: false });
    expect(hidden.rows.map((row) => row.status)).toEqual(["error", "ok"]);
    expect(hidden.rows[0].errors).toContain("Thiếu giá nhập.");
    expect(JSON.stringify(hidden)).not.toContain("900"); // giá mua trong danh mục
    expect(hidden.rows[1].values.line).toMatchObject({ purchasePrice: 750 }); // giá người dùng tự điền thì dùng
    const visible = await previewInventoryDocumentImport(prisma, "receipt", table, { canViewCost: true });
    expect(visible.rows[0].values.line).toMatchObject({ purchasePrice: 900 });
  });

  it("kiểm kê, chuyển kho, xuất kho: lô tự chọn khi chỉ có một; nhiều lô phải ghi số lô; vượt tồn bị báo; tạo nháp qua API thật", async () => {
    await stock();
    const count = await preview("count", csv("Vị trí,Thuốc,Số lô,Số lượng thực tế\nA1-01,Amoxicillin 500mg,,28\nA1-01,Vitamin C,,5\nA1-01,Vitamin C,V2,4\nZZ-99,Vitamin C,V1,1\n"));
    expect((count.body.rows as Row[]).map((row) => row.status)).toEqual(["ok", "error", "ok", "error"]);
    expect((count.body.rows as Row[])[1].errors.join()).toMatch(/2 lô.*V1, V2|V2, V1/);
    expect((await send(countRoute, "count", { reason: "Kiểm kê từ file", lines: lines(count.body.rows) })).status).toBe(201);

    const transfer = await preview("transfer", csv("Vị trí nguồn,Vị trí đích,Thuốc,Số lô,Số lượng\nA1-01,B2-03,Amoxicillin 500mg,L1,10\nA1-01,A1-01,Amoxicillin 500mg,L1,1\nA1-01,B2-03,Amoxicillin 500mg,L1,999\n"));
    expect((transfer.body.rows as Row[]).map((row) => row.status)).toEqual(["ok", "error", "error"]);
    expect((transfer.body.rows as Row[])[2].errors.join()).toMatch(/Vượt tồn.*30/);
    expect((await send(transferRoute, "transfers", { reason: "Chuyển từ file", lines: lines(transfer.body.rows) })).status).toBe(201);

    const dispatch = await preview("dispatch", csv("Vị trí,Thuốc,Số lượng\nA1-01,Amoxicillin 500mg,3\n"));
    expect((dispatch.body.rows as Row[]).map((row) => row.status)).toEqual(["ok"]);
    expect((await send(dispatchRoute, "dispatch", { dispatchType: "HUY", reason: "Hủy từ file", lines: lines(dispatch.body.rows) })).status).toBe(201);
    expect(await prisma.inventoryLedger.count()).toBe(3); // chỉ có 3 bút toán nhập ban đầu: phiếu từ file đều là nháp
  });
});

describe("file mẫu và phân quyền", () => {
  it("file mẫu .xlsx: sheet Dữ liệu có tiêu đề (bắt buộc có *) và dòng ví dụ; sheet Hướng dẫn; tải lên lại được", async () => {
    const response = await templateRoute(new Request("http://localhost/api/imports/patients/template"), ctx("patients"));
    expect(response.headers.get("content-disposition")).toContain("mau-nhap-benh-nhan.xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Dữ liệu", "Hướng dẫn"]);
    expect(workbook.worksheets[0].getRow(1).getCell(1).value).toBe("Họ và tên *");
    const roundTrip = await preview("patients", new File([new Uint8Array(await workbook.xlsx.writeBuffer())], "mau.xlsx"));
    expect((roundTrip.body.rows as Row[])[0].status).toBe("ok"); // dòng ví dụ hợp lệ
  });

  it("loại không tồn tại: 404; phiếu kho không xác nhận qua đây; thiếu quyền (chế độ enforce): 403 ở từng loại", async () => {
    expect((await preview("khong-co", csv("a\n1\n"))).status).toBe(404);
    expect((await commit("receipt", { batchId: randomUUID(), rows: [{ rowNumber: 2, values: {}, action: "create" }] })).status).toBe(404);
    vi.stubEnv("RBAC_MODE", "enforce");
    const doctor = await prisma.doctorAccount.create({ data: { username: "bs", displayName: "BS", passwordHash: "x", roles: ["DOCTOR"] } });
    mockedDoctor.mockResolvedValue({ id: doctor.id, username: "bs", displayName: "BS", sessionId: "s", isOwner: false, roles: ["DOCTOR"] });
    for (const kind of ["patients", "medicines", "receipt", "count", "transfer", "dispatch"]) {
      expect((await preview(kind, csv("a\n1\n"))).status, kind).toBe(403);
    }
  });
});
