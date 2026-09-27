"use client";

import { Table, type TableProps } from "antd";

export function ClinicTable<RecordType extends object>({ className, size = "small", pagination, scroll, locale, tableLayout = "fixed", ...props }: TableProps<RecordType>) {
  return (
    <Table<RecordType>
      {...props}
      className={className ? `clinic-table ${className}` : "clinic-table"}
      size={size}
      tableLayout={tableLayout}
      scroll={scroll ?? { x: "max-content" }}
      locale={{ emptyText: "Không có dữ liệu", ...locale }}
      pagination={pagination === false ? false : { placement: ["bottomCenter"], showSizeChanger: false, showTotal: (total, range) => `${range[0]}–${range[1]} / ${total}`, ...pagination }}
    />
  );
}
