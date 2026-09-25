import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cho phép truy cập dev server (HMR) từ máy khác trong LAN, ví dụ khi test trên điện thoại/máy khác.
  allowedDevOrigins: ["172.16.69.163"],
};

export default nextConfig;
