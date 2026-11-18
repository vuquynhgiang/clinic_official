# TH Health (app bệnh nhân)

App Expo/React Native cho bệnh nhân: đăng nhập bằng số điện thoại + OTP (SMS), xem lịch sử khám, toa thuốc (kèm mã QR đơn thuốc quốc gia), mua thuốc, quản lý hồ sơ bản thân và người thân, xác nhận hồ sơ phòng khám trùng số điện thoại, ngừng chia sẻ với từng phòng khám. Thiết kế: `docs/patient-app-giai-doan-1.md`. Gọi **patient-api** (trong monorepo Ecosystem), không gọi API TH Clinic.

## Chạy

```bash
cd apps/patient-app
cp .env.example .env     # đặt EXPO_PUBLIC_PATIENT_API_URL là địa chỉ patient-api mà điện thoại truy cập được (ví dụ http://192.168.1.9:3003)
npm install
npm run start            # quét QR bằng Expo Go; hoặc từ thư mục gốc: npm run patient:start
npm run typecheck && npm test
```

Chạy cục bộ patient-api ở chế độ `SMS_PROVIDER=console` thì mã OTP được in ra log của patient-api (không gửi tin thật).

## Thử bằng trình duyệt (không cần điện thoại)

```bash
EXPO_PUBLIC_PATIENT_API_URL=http://localhost:3003 npx expo export --platform web   # ra thư mục dist/
```

Phục vụ `dist/` bằng một máy chủ tĩnh có fallback về `index.html`, và chạy patient-api với `PATIENT_APP_WEB_ORIGINS=<địa chỉ máy chủ tĩnh>` để bật CORS (chỉ ngoài production). Bản web chỉ để kiểm tra giao diện: token lưu bằng localStorage thay vì Keychain/Keystore.

## Cấu trúc
- `app/`: màn hình (expo-router): `login`, `(app)` (tab Lịch sử, Toa thuốc, Đơn vị, Cài đặt), `prescription/[id]`, `link`, `profiles`, `profile-form`.
- `lib/api.ts`: client có làm mới phiên tự động (refresh token xoay vòng, một lần làm mới dùng chung); `lib/patient-api.ts`: các hàm gọi và kiểu dữ liệu; `lib/session.tsx`: phiên và hồ sơ đang chọn.
- Test (`lib/*.test.ts`) chỉ phủ phần thuần TypeScript (client, định dạng); giao diện kiểm tra bằng bản web và trên máy thật.
