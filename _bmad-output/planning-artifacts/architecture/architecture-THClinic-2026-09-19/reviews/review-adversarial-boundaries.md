# Architecture Spine Review — Adversarial Boundaries

## Verdict

**No high-risk divergence found.** Two hypothetical units implementing the spine remain convergent on ownership, ledger mutation, clinical versioning and print boundary.

## Checks

- Clinical and prescription cannot write inventory tables directly; inventory is reached through application ports.
- Prescription and inventory share base-unit conversion and FEFO ordering rules.
- Revenue reads confirmed snapshots/postings and cannot restate history silently.
- Print is user-initiated and artifact identity is version/template/idempotency scoped.
- Migration owns manifest/checksum/reconciliation and cannot bypass `OPENING_BALANCE` ledger entry.

## Residual note

- **medium** Future modules must not expose concrete Prisma repositories as public ports. *Fix:* enforce import-boundary lint or code review when new modules are added; AD-1 is the contract.
