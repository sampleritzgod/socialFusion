# SocialFusion — Three-Member Team Plan

Ownership is by **vertical area** with clear interfaces, so developers can work in parallel. Every member also writes tests for their own code.

## 1. Developer A — Platform Core, Identity & Tenancy (Backend lead)
- Repo scaffold, TypeScript/ESLint config, env module, Docker Compose, Prisma schema & migrations, seed
- Auth.js (credentials, Google), email verification/reset, session handling
- Workspaces, memberships, invitations, RBAC permission matrix, `withApi` wrapper, tenant-scoped repo helpers
- Audit log, rate limiting, security headers, error envelope
- Cross-tenant isolation test suite
- Database design owner; schema change reviewer
- **Key interfaces owned:** `Ctx`, `withApi`, `can()`, Prisma schema
- Phases: 0, 1, then security hardening (5)

## 2. Developer B — Frontend, UX & Content Experience
- Design system (shadcn/ui theme), app shell, workspace switcher, responsive layouts, accessibility
- Auth pages, onboarding, team/settings pages
- Composer (per-platform previews & validation messages), media library UI, posts list, approval UI
- Calendar (month/week, drag-to-reschedule), dashboard, notifications UI, analytics charts (Recharts)
- TanStack Query hooks and API client typed from Zod schemas
- Playwright E2E tests for UI flows; axe accessibility checks
- **Key interfaces owned:** shared Zod form schemas (`src/lib`), UI component library
- Works against mock handlers/Demo adapter until real endpoints land

## 3. Developer C — Integrations, Queue & Publishing Engine
- Crypto/token vault (AES-256-GCM, key rotation), OAuth start/callback framework, `OAuthState`
- Platform adapter interface + registry, **Demo adapter**, LinkedIn, YouTube, Meta (FB/IG), X adapters
- BullMQ queues, publish worker, sweeper, retry/backoff, token-refresh job, idempotency, post state machine
- Cloudinary signed upload + webhook
- Analytics sync jobs (Phase 6)
- MSW-based platform fixtures; worker reliability tests; manual live-API smoke checklist
- Platform app registrations (Google Cloud, Meta, LinkedIn, X), app-review submission materials
- **Key interfaces owned:** `PlatformAdapter`, job payload schemas, `PostService` state transitions

## 4. Shared Responsibilities
| Area | Rule |
|---|---|
| Code review | Every PR needs ≥1 review from a different member; cross-area PRs reviewed by the area owner |
| API contract | Backend (A/C) and frontend (B) agree on Zod schemas + `API_DESIGN.md` **before** implementing; changes via PR touching the doc |
| Testing | Authors write unit/integration tests; B owns E2E; C owns worker tests; A owns isolation/RBAC tests |
| Security | No secrets in repo; `.env.example` kept current; secret scanning in CI; everyone follows the engineering rules (official APIs only, never fake success) |
| Documentation | Update docs with the change; maintain ADRs in `docs/adr/` for decisions D-1…D-10 |
| Project management | GitHub Projects board; 2-week sprints; weekly sync + sprint review/retro; rotating "integration captain" each sprint (merges `develop`, runs smoke test) |
| Worklog | Weekly OJT worklog entries per member (needed for guide sign-off) |
| Demo prep | Joint ownership of demo script and final report; each writes the section on their area |
| Pairing | A↔C on post/publish state machine; B↔A on auth/tenant UI; B↔C on composer validation |

Rotation: in Sprint 4+ each member takes one cross-area ticket per sprint to avoid knowledge silos (bus factor).

## 5. Git Branching Strategy
Lightweight GitHub Flow with a protected integration branch.

```
main        ← production/demo; protected; tagged releases (v0.1-midterm, v1.0-final)
 └─ develop ← integration branch; protected; CI must pass
     ├─ feature/<area>-<short-desc>   e.g. feature/auth-credentials-login
     ├─ fix/<short-desc>
     ├─ chore/<short-desc>
     └─ docs/<short-desc>
 hotfix/<desc> ← from main, merged to main and develop
```
Rules:
- No direct pushes to `main`/`develop`; PRs only, **squash merge**, branch auto-deleted.
- Branches live ≤ 3 days where possible; rebase on `develop` before opening PR.
- Conventional Commits: `feat(auth): …`, `fix(worker): …`, `docs: …`, `test: …`, `chore: …`. Scope = module.
- PR template: summary, linked issue, screenshots, test evidence, checklist (tenant isolation, permissions, Demo Mode, docs).
- `develop → main` at sprint end after regression run; tag release.
- DB migrations: one migration per PR; conflicts resolved by the schema owner (A); never edit applied migrations.
- CODEOWNERS: `prisma/` and `src/server/security/` → A; `src/components/`, `src/app/(app)/` → B; `src/server/platforms/`, `src/worker/`, `src/server/queue/` → C.
- CI on PR: install, lint, typecheck, unit/integration (Postgres+Redis services), build; Playwright on PRs to `main`.

## 6. Workload Balance Notes
- Early phases are heavy for A; B starts with design system + mock-driven UI; C starts with crypto, adapter interface and Demo adapter, so all three are productive from week 1.
- Phase 3 (publishing) is the critical path: C owns the engine, B the composer, A the permissions/approval rules.
