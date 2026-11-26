# TH Clinic Mobile

Expo Router mobile client for TH Clinic. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the reachable Next.js host on the local network.

## Chạy ứng dụng

Từ thư mục gốc `TH-Clinic`:

```powershell
# Chạy web Next.js
npm run dev:web

# Chạy Expo mobile qua LAN
npm run dev:mobile

# Chạy web và mobile cùng lúc
npm run dev:all
```

Nếu vừa cài package hoặc thay đổi cấu hình Expo, xoá cache:

```powershell
npm run dev:mobile -- --clear
```

Điện thoại và máy tính phải cùng mạng LAN. Trong `apps/mobile/.env`, đặt địa chỉ web mà điện thoại truy cập được:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.9:3000
```

Đăng nhập bằng tài khoản hệ thống (một email cho mọi phòng khám, SSO): đặt thêm địa chỉ API Ecosystem mà máy truy cập được. Bỏ trống thì app chỉ có đăng nhập tài khoản phòng khám như cũ.

```
EXPO_PUBLIC_ECOSYSTEM_API_URL=http://192.168.1.9:3002
```

Mở QR code bằng Expo Go. Nếu port Metro `8081` bị chiếm, `npm run dev:all` sẽ in lệnh `taskkill /PID <PID> /T /F` để bạn tự dừng tiến trình.

Nhấn `Ctrl+C` trong terminal để dừng Expo hoặc Next.js.

The app contains the navigation shell, login screen, secure refresh-token storage, refresh queue, Dashboard, Bệnh nhân and Tồn kho tabs. Patient and inventory lists support search, pull-to-refresh, pagination and loading/error states. Theme follows the device light/dark setting through `useColorScheme`; status bar, tab bar and screen tokens update with it. From the repository root, use `npm run dev:mobile` for Expo or `npm run dev:all` to start web and mobile together. Use `--clear` after dependency or theme changes:

```powershell
npm run dev:mobile -- --clear
```

Set `EXPO_PUBLIC_API_URL` to a host reachable from the phone (for example `http://192.168.1.9:3000`). Mobile auth uses dedicated JSON-token endpoints:

- `POST /api/auth/mobile/login`
- `POST /api/auth/mobile/refresh`
- `POST /api/auth/mobile/logout`

Data endpoints used by the tabs:

- `GET /api/clinical/patients?page=1&pageSize=20&search=...`
- `GET /api/inventory/stock?view=product&page=1&pageSize=20&search=...`
