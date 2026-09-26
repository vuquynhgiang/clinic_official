"use client";

import { App } from "antd";
import type { ReactNode } from "react";
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
  WarningOutlined,
} from "@ant-design/icons";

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

function withIcon(input: ToastInput, icon: ReactNode) {
  const options = resolveToast(input);
  return { ...options, icon };
}

/** Shared project toast API. Use inline Alert only for persistent form/page errors. */
export function useToast() {
  const { message } = App.useApp();

  return {
    success: (input: ToastInput) => message.success(withIcon(input, <CheckCircleOutlined />)),
    error: (input: ToastInput) => message.error(withIcon(input, <CloseCircleOutlined />)),
    warning: (input: ToastInput) => message.warning(withIcon(input, <WarningOutlined />)),
    info: (input: ToastInput) => message.info(withIcon(input, <InfoCircleOutlined />)),
    loading: (input: ToastInput) => message.loading(withIcon(input, <LoadingOutlined spin />)),
  };
}
