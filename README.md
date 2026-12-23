# SocialFusion

A multi-tenant SaaS workspace for planning, reviewing, scheduling, and tracking social media content across YouTube, Instagram, Facebook Pages, LinkedIn, and X from one place.

> **Status: Phase 1c — Auth, Multi-Tenant Baseline, Midnight Emerald UI & Stage C Demo Social Accounts (`feat/stage-c-social-accounts`).** Local PostgreSQL, Prisma 7 configuration, both committed migrations, registration, login, logout, protected routes (`/dashboard` and `/accounts`), workspace creation/switching, 4-role RBAC, centralized tenant-isolation helpers, Midnight Emerald light/dark UI, and Stage C **Demo Mode Social Account Management** are implemented and verified. There is **no** real social OAuth, post composer, approval workflow, scheduling worker, `DemoAdapter` execution, or analytics sync yet. Nothing in the UI pretends otherwise.

## Principles
- Official platform APIs only; no scraping or restriction bypassing.
- Anything without real API access runs in an explicitly labelled **Demo Mode**. A simulated result must always display **“Demo — not published”** (`PostTargetStatus.DEMO_PUBLISHED` ≠ `PUBLISHED`) and never store a fake external post ID or URL.
- OAuth secrets and tokens stay server-side; encrypted token columns are reserved for future live OAuth (not wired yet).
- Every organization-owned record carries `organizationId`.

## Tech Stack
- **Framework:** Next.js 16.4.6 (App Router, Cache Components, Partial Prefetching), React 19.3.0, TypeScript (strict)
- **UI:** Tailwind CSS 4.3.3, Radix/shadcn-style components, Lucide, Recharts (installed; no charts wired yet)
- **Forms & validation:** React Hook Form, Zod 4
- **Database & ORM:** PostgreSQL 16 (local Docker Compose), Prisma 7.10.1 (`@prisma/adapter-pg`)
- **Authentication:** Auth.js v5 (`next-auth@5.0.0-beta.32`) Credentials provider with JWT sessions (7-day `maxAge`), `bcryptjs` (cost 12)
- **Testing & tooling:** Vitest 5, ESLint 9, npm
- **Conditional / optional (not integrated):** Redis + BullMQ (only if deployment and workflow justify a persistent worker), Cloudinary (optional media storage)

## Prerequisites
- Node.js 20.19+ (developed and verified on Node 24)
- npm 10+
- PostgreSQL 14+ (or Docker Desktop for the bundled `docker-compose.yml` running `postgres:16-alpine`)

## Local Setup & Verified Database Commands
```bash
npm install                       # installs dependencies and runs `prisma generate`
cp .env.example .env              # fill in local development values (never commit .env)
```
Required in `.env`:
- `DATABASE_URL` — PostgreSQL connection string (e.g., `postgresql://socialfusion:<password>@localhost:5432/socialfusion?schema=public`)
- `POSTGRES_USER` and `POSTGRES_PASSWORD` — used by `docker-compose.yml`
- `AUTH_SECRET` — generate with `npx auth secret` (or `openssl rand -base64 32`)
- `DEMO_MODE_ALLOWED` — defaults to `"true"`

Start local PostgreSQL and verify the committed migrations (`20261207000000_init` and `20261221000000_enforce_media_post_same_org`):
```bash
docker compose up -d
npx prisma migrate status
npm run db:deploy                 # applies committed migrations (verified on local PostgreSQL 16)
npx prisma migrate status         # confirms "Database schema is up to date!"
```
> `prisma.config.ts` loads `.env` via Node's built-in `process.loadEnvFile` when present (without overriding exported shell variables) so Prisma 7 CLI commands work locally while offline `npm run db:generate` still works without `.env`.

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | Start dev server on `http://localhost:3000` |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite (unit tests + PostgreSQL auth integration tests against `socialfusion_test`) |
| `npm run test:watch` | Vitest watch mode |
| `npm run db:generate` | Regenerate Prisma Client into `src/generated/prisma` |
| `npm run db:migrate` | Create and apply a new dev migration |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:studio` | Open Prisma Studio |

> Integration tests use a dedicated local `socialfusion_test` database guarded by `tests/helpers/test-db.ts` (refuses non-`localhost`/`127.0.0.1` hosts and non-`*_test` database names). Never point tests at a database containing real user data.

## Current Implementation Status (21 Dec 2026, `main`)

### Implemented & Verified
- **Foundation & PostgreSQL (Step 1):** Docker Compose PostgreSQL 16, Prisma 7 config, `npm run db:generate`, both committed migrations (`20261207000000_init`, `20261221000000_enforce_media_post_same_org`) applied and verified (11 tables incl. `_prisma_migrations`, 8 enums, 32 indexes incl. `Media_organizationId_id_key`, 19 foreign keys, and `enforce_media_post_same_org_trigger` on `_MediaToPost`), Prisma Studio connectivity.
- **Authentication & Sessions (Step 2):** Registration UI (`/register`) and login UI (`/login`) with Zod validation (password 10–128 chars), `bcryptjs` cost-12 hashing, atomic user + first `Organization` + `OWNER` membership creation, duplicate-email rejection, Auth.js v5 Credentials + JWT sessions (7-day `maxAge`, `HttpOnly`, `SameSite=Lax`), generic `"Invalid email or password."` error, logout (clears session cookie and `sf_active_org`), `src/proxy.ts` optimistic cookie check + `no-store` cache headers on `/dashboard` and `/accounts`, DAL DB revalidation for deleted users, authenticated redirect away from `/login` and `/register`.
- **Multi-Tenant Security, Workspaces & RBAC (Step 3 / Stage B):** Centralized `src/lib/tenant.ts`, hardened `src/lib/dal.ts`, Zod `switchWorkspaceSchema`, `WorkspaceSwitcher`, DB-level `_MediaToPost` same-organization trigger, and 4-role RBAC matrix (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`; `Approver` is the `post:approve` capability on `OWNER`/`ADMIN`).
- **Social Account Management & Demo Mode (Stage C):** Workspace-scoped `/accounts` page for creating, listing, editing, deactivating/reactivating, and safely deleting simulated **Demo Mode** accounts (`INSTAGRAM`, `FACEBOOK`, `LINKEDIN`, `YOUTUBE`, `X`). Gated by server-only `DEMO_MODE_ALLOWED` (fail-closed default `"false"`; enabled locally via `.env`). Demo accounts store zero OAuth tokens or external IDs/URLs, clearly display `Demo — simulated` badges, enforce `OWNER`/`ADMIN` mutations (`EDITOR`/`VIEWER` read-only), prevent cross-tenant/IDOR access, and refuse deletion when referenced by `PostTarget` or `AnalyticsSnapshot`. Dashboard `Connected Accounts` card and `Get started` Stage 3 display live tenant-scoped Demo account counts.
- **Automated checks verified:** `npm test` (**11 files, 93 tests** — 71 unit + 22 real PostgreSQL integration tests on `socialfusion_test`), `npm run lint`, `npm run typecheck`, `npm run build`.

### Known Limitations & Pending Checks
- Real social platform OAuth integrations (Instagram, Facebook, LinkedIn, YouTube, X) and live external publishing are **not implemented**.
- Live HTTPS `Secure` / `__Secure-` cookie behavior has not been tested live (local verification ran over HTTP).
- Authentication rate limiting / brute-force protection is not implemented.
- Email verification and password recovery are not implemented.

### Planned Semester MVP (Not Yet Implemented)
1. Post composer with multi-target overrides & media references
2. Per-platform content validation
3. Approval workflow (submit, approve/reject with comment, reset on material edit)
4. Scheduling (UTC instant + IANA timezone, reschedule/cancel)
5. `DemoAdapter` execution (`DEMO_PUBLISHED`, **“Demo — not published”**, idempotency, retry rules, attempt history)
6. Calendar & full status dashboard backed by persisted workflow counts

### Deferred / Out of Semester MVP
Billing and subscriptions, unified inbox/DMs, social listening, AI caption generation, mobile apps, white-labeling, advanced social analytics, multiple live platform integrations (at most one conditional live integration after proof of access), advanced invitations & enterprise administration, email notifications, email verification/password recovery, Google sign-in.

## Project Structure
```text
prisma/schema.prisma        Prisma 7 data model (connection URL in prisma.config.ts)
prisma/migrations/          Committed SQL migrations (`20261207000000_init`, `20261221000000_enforce_media_post_same_org`)
src/app/(auth)/             Auth layout, /login and /register pages
src/app/(dashboard)/        Authenticated app shell and /dashboard placeholder
src/app/api/                Route handlers (/api/auth/[...nextauth], /api/health)
src/components/ui/          Design-system primitives (Radix/shadcn-style)
src/components/layout/      App shell, sidebar, topbar, mobile nav
src/components/shared/      Page header, empty state, stat card, form field/alert
src/features/auth/          Login/register forms, auth server actions, UserMenu, redirect guard
src/features/workspace/     Workspace banner, switcher, workspace server actions
src/features/<other>/       Empty feature folders reserved for planned modules
src/services/auth/          Password hashing (bcryptjs) and transactional registration
src/services/workspace/     Organization creation, membership lookup, slug helpers
src/schemas/                Zod validation schemas (auth, workspace)
src/lib/                    db client, dal, tenant, permissions, validation, utils
src/config/                 env validation, site + navigation config
src/proxy.ts                Optimistic /dashboard session-cookie redirect + no-store header
src/generated/prisma/       Generated Prisma 7 client (git-ignored)
tests/                      Vitest unit and PostgreSQL integration tests
docs/                       Architecture, requirements, DB, API, roadmap, OJT docs
```

## Current Data Model (Prisma 7)
Implemented models in `prisma/schema.prisma`:
- `User`
- `Organization`
- `OrganizationMember` (roles: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`)
- `SocialAccount` (`mode`: `LIVE` | `DEMO`; `platform`: `YOUTUBE` | `INSTAGRAM` | `FACEBOOK` | `LINKEDIN` | `X`; nullable encrypted token columns reserved for future OAuth)
- `Post` (`status`: `DRAFT` … `CANCELLED`)
- `PostTarget` (composite FKs `(organizationId, postId)` and `(organizationId, socialAccountId)`; `DEMO_PUBLISHED` kept distinct from `PUBLISHED`)
- `Media` (`@@unique([organizationId, id])`; implicit `_MediaToPost` join table guarded by `enforce_media_post_same_org_trigger`)
- `Approval` (composite FK `(organizationId, postId)`)
- `AnalyticsSnapshot` (composite FK `(organizationId, socialAccountId)`)

Planned future models (not in schema yet): `PublishAttempt`, `Notification`, `AuditLog`, and optional `Invitation` / `OAuthState`. See [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) for the exact implemented vs planned breakdown.

## Notes
- Credentials authentication uses **JWT sessions** (`src/auth.ts`); no Auth.js `Account`/`Session` tables exist yet.
- `next-auth@5.0.0-beta.32` is pinned because Auth.js v5 supports the Next.js App Router while v4 is the legacy release line.
- `npm audit` has previously reported dev-only transitive advisories in Prisma CLI dependencies (not shipped in the runtime bundle); re-check before major upgrades.
