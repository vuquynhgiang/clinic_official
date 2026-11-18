import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypeScript,
  // apps/mobile và apps/patient-app là package Expo/React Native riêng (Reanimated dùng ref `.value` nên quy tắc refs của React Compiler báo nhầm); lint ở đó cần cấu hình Expo riêng.
  globalIgnores([".next/**", "coverage/**", "src/generated/**", "apps/mobile/**", "apps/patient-app/**"]),
]);
