# SocialFusion Implementation Plan

**Updated:** 28 Dec 2026. Work is sequenced around the current local `main` branch and the production release gates.

## Current work completed

1. Fast-forwarded `main` to the fetched remote state, backed up discovered branch refs, and integrated the Facebook publishing branch without replacing the Vercel pooling configuration.
2. Added a public homepage and public draft legal/deletion routes.
3. Updated release-facing documentation to distinguish local evidence from unverified Production configuration.
4. Ran install, lint, typecheck, tests, build, and read-only migration status checks.

## Next work, in order

1. **Vercel access and mapping:** authenticate the local CLI, link the existing project, and inspect the Production branch, domains, deployment commit, and environment-variable names/environments without pulling secret values.
2. **Neon Production verification:** identify the exact Production database, verify pooled runtime/direct migration URL mapping and backup/restore readiness, then inspect migration status read-only. Keep Preview/local separate.
3. **OAuth console verification:** check Google client pairing, consent screen, verified domain and exact callback; check Meta product/callback/permission setup and App Review status. Do not copy credential values into the repository or chat.
4. **Legal and deletion operations:** complete policy and operator fields, get policy review, publish a monitored request channel, and decide ownership transfer, shared workspace, provider-token, media, history, backup, and audit behavior before implementing deletion.
5. **Deployed smoke tests:** after a reviewed release is authorized, verify auth, tenant boundaries, media upload, provider connection, and controlled publishing on the deployed target. Record real outcomes and provider review limits.
6. **Release and branch cleanup:** after every critical gate passes, commit and push `main` normally, verify the resulting Vercel Production deployment and domains, then remove obsolete branches while preserving backup refs until release is confirmed.

## Deferred product work

- Durable scheduling worker, provider analytics ingestion, broader platform adapters, and notification/invitation/audit product flows remain separate roadmap work. Redis/BullMQ is optional until a durable worker design and operational need are approved.
- Do not treat code presence or mocked-provider tests as evidence of external provider approval or live publishing readiness.
