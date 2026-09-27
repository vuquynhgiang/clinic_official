"use client";

import { App } from "antd";
import type { ReactNode } from "react";

type ConfirmOptions = { title: ReactNode; content?: ReactNode; okText?: string; cancelText?: string; danger?: boolean };

/** Shared themed confirmation dialog. Resolves true only when the user confirms. */
export function useConfirm() {
  const { modal } = App.useApp();
  return (options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    modal.confirm({ ...options, onOk: () => resolve(true), onCancel: () => resolve(false) });
  });
}
