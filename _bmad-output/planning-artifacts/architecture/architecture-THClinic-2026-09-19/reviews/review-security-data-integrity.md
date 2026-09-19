# Architecture Spine Review — Security & Data Integrity

## Verdict

**Adequate for planning, with implementation gates preserved.** Private health data, append-only inventory, versioned clinical records, idempotency and environment separation are explicit.

## Findings

- **medium** Exact auth/session provider is deferred (§Deferred), so production session timeout, cookie policy and password-change implementation remain a delivery concern. *Fix:* Story 1.1 must choose an adapter and prove NFR-11 before production.
- **medium** Object storage provider is deferred; signed URL expiry and retention policy must be verified before private assets leave the local/test boundary. *Fix:* documents/file story has a production-hardening gate and must not default to public URLs.
- **low** Audit event persistence is named by PRD/UX but not a dedicated architecture map row. *Fix:* keep audit port owned by `auth`/platform boundary and require all sensitive commands to emit it in Definition of Done.
