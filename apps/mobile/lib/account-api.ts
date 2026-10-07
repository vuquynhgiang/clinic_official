import { mobileFetch } from "./api";

export function changePassword(input: { currentPassword: string; newPassword: string }) {
  return mobileFetch<{ ok: true }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
