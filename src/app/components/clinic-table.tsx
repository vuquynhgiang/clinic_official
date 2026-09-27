"use client";

import { Table, type TableProps } from "antd";

export function ClinicTable<RecordType extends object>({ className, size = "small", pagination, scroll, ...props }: TableProps<RecordType>) {
  return (
    <Table<RecordType>
      {...props}
      className={className ? `clinic-table ${className}` : "clinic-table"}
      size={size}
      scroll={scroll ?? { x: "max-content" }}
      pagination={pagination === false ? false : { placement: ["bottomCenter"], showSizeChanger: false, ...pagination }}
    />
  );
}
