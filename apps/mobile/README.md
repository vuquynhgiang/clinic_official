# TH Clinic Mobile

Expo Router mobile client for TH Clinic. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the reachable Next.js host on the local network.

The current app contains the navigation shell, login screen, secure refresh-token storage, refresh queue, Dashboard placeholder, and Bệnh nhân placeholder. Mobile auth uses dedicated JSON-token endpoints:

- `POST /api/auth/mobile/login`
- `POST /api/auth/mobile/refresh`
- `POST /api/auth/mobile/logout`
