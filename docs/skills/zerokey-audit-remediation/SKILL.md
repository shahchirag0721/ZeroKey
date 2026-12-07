---
name: zerokey-audit-remediation
description: Remediate or re-verify ZeroKey audit findings, including authentication, tenant access, vault encryption, data migrations, production readiness, and continuation from the repository tracker.
---

# ZeroKey audit remediation

1. Read `AGENTS.md` and the current `REMEDIATION_TRACKER.md`. Compare the audit evidence to the working tree and preserve existing edits. Inspect package scripts, database paths, and the normal entry points before running a check.
2. Prioritize P0 production and cryptographic blockers, then P1 security and integrity, P2 reliability and accessibility, and P3 maintainability. Verify dependencies before changing shared contracts. Keep external release gated by unresolved launch blockers.
3. Use the installed ECC `search-first`, `security-review`, `coding-standards`, and `verification-loop` workflows. Select backend, API, frontend, database, deployment, TDD, and browser skills by finding. Use `iterative-retrieval` and `strategic-compact` to carry finding IDs, exact files, commands, and open dependencies across checkpoints. Record missing capabilities. Treat AgentShield output as harness configuration evidence.
4. Keep personal vault encryption client-side. Keep master passwords, recovery keys, account keys, private keys, and decrypted vault data out of services except where the protocol explicitly requires a client-derived verifier. For organization vaults, use random shared vault keys, grants to verified member public keys, stable envelope bindings, and genuine signatures. Treat membership, permissions, rotation, and revocation as one contract. Verify each active member and tenant boundary.
5. Establish a focused baseline and exercise new or changed behavior with synthetic fixtures. Review security-sensitive diffs independently when reviewers are available. Verify client, API, authorization, persistence, and UI behavior through their normal paths. Check type, lint, build, dependency scanning, and isolated migration integrity as applicable. Preserve the existing ZeroKey visual design.
6. Make migrations additive or versioned. Preserve unknown envelopes and existing ciphertext. Use transactions or conditional updates for concurrent writes, verify backup and rollback on disposable copies, and obtain explicit approval for destructive operations and production deployment.
7. Update `REMEDIATION_TRACKER.md` and `TEST_RESULTS.md` after each batch. Record finding and sub-issue, severity, root cause, files, tests, observed outcomes, review coverage, and blocker or next action. Resume from the last tested checkpoint. Keep secrets and real vault data out of documentation.
8. Mark findings fixed only with implementation and successful verification. Run a fresh defensive re-audit before sign-off. Distinguish code review, isolated runtime evidence, verified external behavior, and unresolved launch blockers.
