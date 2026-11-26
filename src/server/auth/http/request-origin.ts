/**
 * Địa chỉ gốc (scheme + host) mà trình duyệt đang dùng để vào phòng khám, ví dụ `https://pk-a.thclinic.vn`. Ưu tiên header của
 * reverse proxy. Ở database dùng chung, host này đã được proxy đối chiếu với `tenant_domains` (host lạ bị trả 404 trước khi tới đây).
 */
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(/:$/, "");
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}
