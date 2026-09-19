import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/domain/password";
import { createSessionToken, hashSessionToken, sessionExpiry, SESSION_IDLE_TIMEOUT_MS } from "@/server/auth/domain/session";

describe("auth primitives", () => {
  it("hashes and verifies a password without storing the clear text", async () => {
    const password = "correct horse battery staple";
    const encoded = await hashPassword(password);
    await expect(verifyPassword(password, encoded)).resolves.toBe(true);
    await expect(verifyPassword("wrong password", encoded)).resolves.toBe(false);
    expect(encoded).not.toContain(password);
  });

  it("creates opaque tokens and a 30-minute idle expiry", () => {
    const now = new Date("2026-09-19T10:00:00.000Z");
    const token = createSessionToken();
    expect(token).toHaveLength(43);
    expect(hashSessionToken(token)).toHaveLength(64);
    expect(sessionExpiry(now).getTime() - now.getTime()).toBe(SESSION_IDLE_TIMEOUT_MS);
  });
});
