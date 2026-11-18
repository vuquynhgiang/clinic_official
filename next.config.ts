import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

/** IPv4 LAN của máy hiện tại (bỏ loopback/interface nội bộ). Tự cập nhật theo mạng đang cắm, không cần sửa tay khi đổi Wi-Fi/mạng. */
function lanIpv4Addresses(): string[] {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((info): info is NonNullable<typeof info> => Boolean(info) && info!.family === "IPv4" && !info!.internal)
    .map((info) => info!.address);
  return [...new Set(addresses)];
}

const lanAddresses = lanIpv4Addresses();
if (lanAddresses.length > 0) {
  console.log(`  - LAN IPv4:     ${lanAddresses.join(", ")} (đã thêm vào allowedDevOrigins)`);
}

const nextConfig: NextConfig = {
  // Chạy thêm một bản TH Clinic thứ hai (tenant khác) trong cùng thư mục: đặt NEXT_DIST_DIR=.next-t2 để hai dev server không dùng chung thư mục build.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Cho phép truy cập dev server (HMR) từ máy khác trong LAN, ví dụ khi test trên điện thoại/máy khác.
  allowedDevOrigins: lanAddresses,
  // Tesseract chạy worker thread/WASM riêng; bundle hóa làm hỏng đường dẫn worker.
  serverExternalPackages: ["tesseract.js", "sharp"],
};

export default nextConfig;
