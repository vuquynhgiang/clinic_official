"use client";

import { App } from "antd";
import type { ReactNode } from "react";

type ToastOptions = {
  content: ReactNode;
  duration?: number;
};

type ToastInput = ReactNode | ToastOptions;

function resolveToast(input: ToastInput) {
  return typeof input === "object" && input !== null && "content" in input
    ? input
    : { content: input };
}

/** Shared project toast API. Use inline Alert only for persistent form/page errors. */
export function useToast() {
  const { message } = App.useApp();

  return {
    success: (input: ToastInput) => { const options = resolveToast(input); return message.success(options.content, options.duration); },
    error: (input: ToastInput) => { const options = resolveToast(input); return message.error(options.content, options.duration); },
    warning: (input: ToastInput) => { const options = resolveToast(input); return message.warning(options.content, options.duration); },
    info: (input: ToastInput) => { const options = resolveToast(input); return message.info(options.content, options.duration); },
    loading: (input: ToastInput) => { const options = resolveToast(input); return message.loading(options.content, options.duration); },
  };
}
