# SocialFusion implementation checklist

Use for substantial feature work. This complements the project-level instructions in `AGENTS.md` and the `socialfusion-engineering` skill.

## Before coding
- [ ] Read root `AGENTS.md` and relevant files under `docs/`.
- [ ] Inspect current code and git status/diff; do not overwrite user work.
- [ ] Confirm the feature is in MVP scope or explicitly requested.
- [ ] Identify data owner, organization boundary, role permissions, state transitions, and failure cases.
- [ ] Read installed Next.js 16 docs for any framework API being used.
- [ ] Check whether the schema, API contract, or migrations need to change.

## While coding
- [ ] Keep route handlers thin and business rules in services.
- [ ] Validate external inputs using Zod.
- [ ] Resolve session and membership on the server.
- [ ] Scope all tenant-owned queries and nested writes by organizationId.
- [ ] Enforce permissions server-side; UI gating is not security.
- [ ] Use transactions for multi-record updates.
- [ ] Keep server modules and secrets out of client bundles.
- [ ] Reuse existing components and design conventions.
- [ ] Implement loading, empty, error, success, and disabled states.
- [ ] Keep LIVE and DEMO execution separate.

## Before declaring complete
- [ ] Add happy-path and failure-path tests.
- [ ] Add role and cross-tenant tests when data access is involved.
- [ ] Verify Demo outcomes cannot create a real PUBLISHED state, ID, or URL.
- [ ] Run relevant lint, typecheck, test, and build commands.
- [ ] Review the final diff for secrets, generated files, lockfile churn, and unrelated edits.
- [ ] Update API, architecture, database, or setup docs as needed.
- [ ] Report exact commands and outcomes, known limitations, and next steps.
