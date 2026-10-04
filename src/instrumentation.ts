import type { Instrumentation } from "next";

// Lưới an toàn cuối cùng: bắt mọi lỗi server không được route handler/error boundary nào
// xử lý (vd lỗi trong Server Component render, hoặc throw trước khi vào try/catch của route)
// và log tập trung — không thay response, chỉ đảm bảo không có lỗi nào "biến mất" khỏi log
// production mà không để lại dấu vết.
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const message = error instanceof Error ? error.message : String(error);
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  console.error("unhandled_request_error", {
    message,
    digest,
    path: request.path,
    method: request.method,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
