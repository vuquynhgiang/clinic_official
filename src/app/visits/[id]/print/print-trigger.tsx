"use client";

import { useEffect } from "react";
import { PrinterOutlined } from "@ant-design/icons";

export function PrintTrigger({ label = "In phiếu" }: { label?: string }) {
  useEffect(() => {
    const timer = window.setTimeout(() => { window.print(); }, 200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <button type="button" className="print-trigger-button no-print" onClick={() => window.print()}>
      <PrinterOutlined /> {label}
    </button>
  );
}
