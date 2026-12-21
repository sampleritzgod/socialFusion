---
name: socialfusion-project-orchestration
description: Audits and coordinates end-to-end SocialFusion MVP development from the current repository state. Use when asked to build, complete, plan, prioritize, or review the overall SocialFusion project across multiple modules.
---

# SocialFusion Project Orchestration

## Mission
Coordinate implementation of the SocialFusion semester MVP from the current codebase, using the product blueprint and repository evidence. Do not rewrite the application from scratch. Do not claim planned features exist.

## Skills to activate
Read and apply the relevant specialist skills:
- `socialfusion-engineering` for shared architecture, engineering workflow, and definition of done.
- `socialfusion-tenant-security` for auth, organization scope, roles, secrets, and protected data.
- `socialfusion-publishing-workflow` for composer, approval, scheduling, DemoAdapter, worker, and provider integrations.
- `socialfusion-frontend-experience` for pages, forms, responsive UI, accessibility, and interaction states.
- `socialfusion-ojt-delivery` for academic reports, review packs, diagrams, and evidence integrity.

Root `AGENTS.md` is mandatory and has priority over local implementation preferences.

## Stage 1 — Repository audit (do this first)
Inspect:
- Git status, current branch, and recent changes.
- README and all project docs.
- Next.js app routes, layouts, middleware/proxy behavior, components and navigation.
- Auth.js configuration, login/register flows, session callbacks, and protected routes.
- Prisma schema, migrations, seed scripts, generated client conventions, and DB helpers.
- Tenant helpers, RBAC matrix, API handlers, service modules, and Zod schemas.
- Existing tests, lint/typecheck/build scripts, and CI.
- Environment validation and Docker services.

Run available baseline checks where the environment permits. Do not run destructive database resets or migrations against an unknown database.

Produce `docs/IMPLEMENTATION_STATUS.md` with:
1. Current implemented features (with file/route evidence).
2. Partially implemented features and exact gaps.
3. Planned but absent features.
4. Existing defects and blockers.
5. Security/tenant-isolation findings.
6. Schema/API mismatches across code and docs.
7. Actual baseline command results.
8. Prioritized next tasks with dependencies and acceptance criteria.

Use only evidence from the repo and tool output. Mark uncertain findings as unknown and list what must be checked.

## Stage 2 — Turn requirements into verifiable work
Create/update `docs/IMPLEMENTATION_PLAN.md` with a small set of vertical slices. Each task must include:
- ID and priority;
- user-visible outcome;
- files/modules likely affected;
- dependencies;
- data/tenant security implications;
- acceptance criteria;
- tests/verification;
- status (not started / in progress / blocked / done).

Sequence the frozen 11-item semester MVP using stages **A–H** from `docs/FEATURE_ROADMAP.md`:
- **A.** Foundation and authentication
- **B.** Tenant isolation and permissions (hostile-ID cross-tenant integration tests)
- **C.** Social account Demo Mode
- **D.** Composer and media references (with per-platform validation)
- **E.** Approval workflow (reset-on-edit, mandatory reject comment)
- **F.** Scheduling and `DemoAdapter` (UTC + IANA timezone, idempotency, retries, attempt history)
- **G.** Calendar and status dashboard (persisted internal workflow counts)
- **H.** Testing and report completion

Conditional live integration (at most one provider after proof of access), Redis/BullMQ, and Cloudinary wait until **A–G** work and feasibility is proven. Keep deferred scope (billing, inbox/DMs, social listening, AI captions, mobile apps, white-label, advanced analytics, extra live integrations, advanced invitations, email notifications, email verification/password recovery, Google sign-in) out of MVP execution.

## Stage 3 — Implement with vertical slices
After the audit and plan, implement the highest-priority unblocked slice when the user asks for implementation. Do not stop after writing plans if implementation is requested.

For each slice:
1. Inspect current files and preserve user changes.
2. Define the smallest complete end-to-end behavior.
3. Update schema/migrations/API contracts deliberately.
4. Implement server-side auth, tenant scoping, permissions, and validation first.
5. Implement domain service/state transitions.
6. Implement UI and all interaction states.
7. Add unit/integration/security/E2E tests as appropriate.
8. Update docs and task status.
9. Run lint, typecheck, tests, build where feasible.
10. Inspect diff and report actual outcome.

Do not begin multiple dependent slices simultaneously if a foundational boundary is not yet secure.

## Stage 4 — Integration and release readiness
Before declaring the semester MVP complete, verify this end-to-end route:
- User can register/login.
- User can create/select an organization.
- Membership and role are checked on the server.
- User can create a clearly labelled demo social account.
- User can create a post with one or more targets.
- Each target is validated and shows actionable issues.
- User can submit for approval and an authorized approver can decide with a comment.
- Material edits reset approval.
- Approved content can be scheduled/rescheduled/cancelled.
- Due targets execute exactly once through DemoAdapter.
- Demo outcome persists as a distinct demo status, with no real provider ID/URL.
- Calendar/dashboard/history reflect persisted state.
- Another organization's user cannot access any of the above records by guessing IDs.

Prepare a release checklist with actual test results, environment requirements, unresolved external dependencies, and demo instructions.

## Guardrails
Root `AGENTS.md` defines the binding repository guardrails (truthful Demo Mode, server-only tenant authz, no stack migration, no destructive DB resets, no fabricated OJT evidence). In addition, when orchestrating across modules:
- Never claim planned or unverified items are complete.
- Do not silently reconcile conflicting docs; surface the conflict and align to verified code and `AGENTS.md`.

## Status reporting
At the end of each session, update the implementation plan with actual completed/blocked work. Report:
- delivered user behavior;
- files and schema/API changes;
- tests and exact command outcomes;
- known gaps and external blockers;
- next smallest valuable task.

A feature is not done because its component exists. It is done when the persisted user journey works, authorization is enforced, failure modes are handled, and verification evidence exists.
