# SocialFusion — Three-Member Team Plan (Optional Reference)

> **Status: Optional reference allocation — team size, sprints, and ownership are NOT confirmed.**  
> Do not assume three developers, two-week sprints, or assigned ownership until confirmed with the faculty/industry guides. If working solo or in a two-person team, follow the sequential **A–H** build order in [docs/FEATURE_ROADMAP.md](FEATURE_ROADMAP.md) and cut deferred/conditional scope first.

## 1. Purpose
This file is preserved as a reference breakdown in case a three-member OJT group is approved (the SOP allows up to three students at the same organization working on the same modules). It has been aligned with the actual repository stack and frozen semester MVP.

## 2. Suggested Vertical Areas (If 3 Members Are Confirmed)

### Area A — Platform Core, Identity & Tenancy
- Prisma 7 schema & migrations, Docker Compose PostgreSQL 16, `prisma.config.ts`, `src/config/env.ts`
- Auth.js v5 (Credentials + JWT, `bcryptjs`), `src/lib/dal.ts`, `src/lib/permissions.ts`, tenant scoping
- `Organization` / `OrganizationMember` management & 4-role RBAC (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`; `Approver` = `post:approve` capability)
- Hostile-ID cross-tenant integration tests (against `socialfusion_test`)
- *Deferred (do not pull ahead of MVP):* Google sign-in, email verification/password reset, advanced invitations, auth rate-limiting refinements beyond basic protection

### Area B — Frontend, UX & Content Experience
- App shell, Tailwind CSS 4 + Radix/shadcn-style primitives, responsive layouts, accessibility
- Auth pages, workspace switcher, dashboard with persisted internal workflow counts
- Post composer (target selection, overrides, per-target validation UI, media references)
- Approval review UI and month/list calendar with filters & reschedule interactions
- Loading, empty, error, disabled, permission-denied, and **“Demo — not published”** states

### Area C — Workflow Engine, DemoAdapter & Conditional Integrations
- Post lifecycle state machine, approval reset-on-edit, UTC + IANA timezone scheduling
- Platform adapter contract + registry (`DEMO` → `DemoAdapter`; `LIVE` → real adapter; no silent fallback)
- `DemoAdapter` (`DEMO_PUBLISHED`, no fake ID/URL), idempotency keys, atomic claim, bounded retries, attempt history
- *Conditional only (after MVP works & feasibility proven):* one official live API adapter, Redis/BullMQ persistent worker, Cloudinary signed uploads

## 3. Shared Responsibilities (Applicable to Any Team Size)
- **Single source of truth:** Follow `AGENTS.md`, `prisma/schema.prisma`, `src/lib/permissions.ts`, and `docs/FEATURE_ROADMAP.md`.
- **Verification before merge:** Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` and report exact results.
- **Git workflow:** Feature branches + PRs (do not commit directly to `main`). Do not assume a `develop` branch, `CODEOWNERS`, or active GitHub Actions CI exist unless configured.
- **Security & Demo truthfulness:** Official APIs only; never leak secrets/tokens; never present `DEMO_PUBLISHED` as real `PUBLISHED`; never fabricate metrics.
- **OJT evidence:** Maintain genuine dated work logs and obtain guide signatures at each review. Never fabricate attendance, signatures, screenshots, or feedback.

## 4. Actual Repository Conventions (Reference)
- **Package manager:** `npm` (not `pnpm`)
- **Structure:** `src/app/`, `src/components/`, `src/features/`, `src/services/`, `src/schemas/`, `src/lib/`, `src/config/`, `src/proxy.ts`
- **Tests:** Vitest 5 (`tests/`, with `socialfusion_test` for PostgreSQL integration tests)
- **Model names:** `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media`, `Approval`, `AnalyticsSnapshot`
