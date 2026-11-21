import { Prisma } from "@/generated/prisma/client";

/**
 * Thay cho `delegate.upsert` ở các bảng có ràng buộc duy nhất THEO TENANT (tenant_id, khóa): `upsert` của Prisma sinh
 * `INSERT ... ON CONFLICT (khóa)` và hỏng vì khóa đó không còn là chỉ mục duy nhất đơn lẻ. Gọi trong transaction; hai yêu cầu
 * cùng tạo một lúc thì một bên gặp lỗi trùng (P2002), vốn đã được `withTransactionRetry` thử lại.
 * Không dùng cho bộ đếm (`increment`): xem `allocateDailySequence`.
 */
type UpsertDelegate = {
  findFirst(args: { where: never }): PromiseLike<unknown>;
  create(args: { data: never }): PromiseLike<unknown>;
  update(args: { where: never; data: never }): PromiseLike<unknown>;
};

export async function upsertBy<R, W, C, U>(
  delegate: { create: (...args: never[]) => PromiseLike<R> },
  where: W,
  create: C,
  update: U,
): Promise<R> {
  const target = delegate as unknown as UpsertDelegate;
  const existing = await target.findFirst({ where: where as never });
  return (existing
    ? await target.update({ where: where as never, data: update as never })
    : await target.create({ data: create as never })) as R;
}

const SEQUENCE_TABLES = { patient_code_sequences: "patient_code_sequences", pharmacy_sale_sequences: "pharmacy_sale_sequences" } as const;

/** Số thứ tự kế tiếp trong ngày của một bảng cấp mã theo ngày (khóa chính (tenant_id, sequence_date)); phải gọi trong transaction tạo bản ghi. */
export async function allocateDailySequence(transaction: Prisma.TransactionClient, table: keyof typeof SEQUENCE_TABLES, sequenceDate: Date): Promise<number> {
  const name = Prisma.raw(`"${SEQUENCE_TABLES[table]}"`);
  const rows = await transaction.$queryRaw<Array<{ last_number: number }>>(Prisma.sql`
    INSERT INTO ${name} ("sequence_date", "last_number") VALUES (${sequenceDate}, 1)
    ON CONFLICT ("tenant_id", "sequence_date") DO UPDATE SET "last_number" = ${name}."last_number" + 1
    RETURNING "last_number"
  `);
  return rows[0].last_number;
}
