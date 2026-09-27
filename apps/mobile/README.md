# TH Clinic Mobile

Expo Router mobile client for TH Clinic. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the reachable Next.js host on the local network.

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
