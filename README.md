# SocialFusion

A multi-tenant SaaS workspace for planning, reviewing, scheduling, and tracking social media content across YouTube, Instagram, Facebook Pages, LinkedIn, and X from one place.

> **Status: Stages A–E Implemented (`feat/stage-e-approval-workflow`).** SocialFusion supports email/password and Google OAuth application login (Auth.js v5 JWT, persistent DB `User.id`, no unsafe auto-linking, explicit authenticated Google linking), multi-tenant workspaces with 4-role RBAC, Midnight Emerald light/dark UI, official OAuth connection flows for **Facebook Pages** and **Instagram Professional accounts (Business & Creator)** with AES-256-GCM encrypted token storage, a **Media Library**, a **Posts & Content Composer** module with per-platform caption overrides and documented constraint validation (`422`), a timezone-safe **Content Calendar**, and a complete **Approval Workflow** (`DRAFT → PENDING_APPROVAL → APPROVED / REJECTED`, withdraw, material-edit reset, preserved history, and live dashboard `Pending Approvals` counter). Scheduling workers, live Meta publishing scopes/API calls, and analytics sync are not implemented yet.

## Principles
- Official platform APIs only; no scraping, fake connections, or restriction bypassing.
- Separate Auth.js application login from workspace social account integrations.
- OAuth access tokens are encrypted server-side with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) and never exposed to clients or logs.
- Every organization-owned record carries `organizationId` and is verified server-side.

## Production deployment

See [docs/PRODUCTION_SETUP.md](docs/PRODUCTION_SETUP.md) for the Vercel + Prisma Postgres setup, production migration commands, required environment variables, Google OAuth callback, and Meta Facebook/Instagram redirect URIs.

## External OAuth Setup (Required for Real Connections)
1. **Google Cloud OAuth (Application Sign-In):**
   - Create an OAuth 2.0 Web Client in Google Cloud Console.
   - Authorized redirect URI (dev): `http://localhost:3000/api/auth/callback/google`
   - Authorized redirect URI (prod): `https://<your-domain>/api/auth/callback/google`
   - Set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` in `.env`.
2. **Meta Developer App — Facebook Pages (Facebook Login product):**
   - Add the **Facebook Login** product to your Meta App.
   - Register redirect URI: `http://localhost:3000/api/integrations/facebook/callback` (HTTPS in production).
   - Minimum scopes requested: `pages_show_list`, `pages_read_engagement` (no publishing scopes yet).
   - Set `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION="v25.0"`, and `META_FACEBOOK_REDIRECT_URI` in `.env`.
3. **Meta Developer App — Instagram API with Instagram Login:**
   - Open **Instagram > API setup with Instagram login** in Meta App Dashboard (this provides distinct Instagram credentials).
   - Register redirect URI: `http://localhost:3000/api/integrations/instagram/callback` (HTTPS in production).
   - Minimum scope requested: `instagram_business_basic` (Business and Creator accounts only; personal accounts rejected).
   - Set `META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, and `META_INSTAGRAM_REDIRECT_URI` in `.env`.
4. **AES-256-GCM Token Encryption Key:**
   - Generate with `openssl rand -base64 32` and set `TOKEN_ENCRYPTION_KEY` in `.env` (must decode to 32 bytes).
5. **Development Roles & Meta App Review:**
   - While the Meta app is in Development Mode, only users assigned a role on the app (Admin/Developer/Tester) can connect Pages or Instagram accounts.
   - Production access for external users requires Meta App Review approval for `pages_show_list`, `pages_read_engagement`, and `instagram_business_basic`.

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
- **Real Google OAuth & Official Meta Integrations (Stage C):** Auth.js v5 Google provider (`AuthAccount`, persistent DB `User.id`, no automatic email-based linking, explicit authenticated linking via HMAC-signed cookie inside `Account security`), official Meta Facebook Page OAuth (`pages_show_list`, `pages_read_engagement`, PKCE S256, `auth_type=rerequest` on reconnect/change, encrypted pending Page selection, Graph API verification), official Instagram API with Instagram Login (`instagram_business_basic`, Business/Creator enforcement, 60-day token exchange & refresh), AES-256-GCM encryption (`TOKEN_ENCRYPTION_KEY`), `OAuthState` single-use CSRF/replay protection, and safe credential-clearing disconnect. Demo account creation UI/actions removed; historical DB `DEMO` rows remain untouched and excluded from `LIVE` views/counts.
- **Media Library (Stage D1, `/media`):** Authenticated upload/list/preview/search/filter/safe-delete for JPEG, PNG, and WebP (max 10 MB; SVG rejected; magic-byte + MIME + extension validation; pure dimension parsing). Storage abstraction uses **Cloudinary** (signed REST API) when configured, private local filesystem (`.data/media`) in non-production, and fails closed in production (`503`). Deletion of media attached to posts is blocked (`409`).
- **Posts & Content Composer (Stage D2, `/posts`):** Workspace-scoped draft creation, editing, deletion (Owner/Admin only; Editor edits own drafts only; Viewer read-only), verified live account multi-targeting (`PostTarget`) with per-platform `contentOverride`, documented platform validation (`src/lib/platform-validation.ts`, HTTP `422`), live account connection status badges, Media Library attachment picker, search/status/platform filters, and nullable editorial `Post.plannedFor` dates (additive migration `20261223010000_add_post_planned_for`). Saved posts remain `DRAFT` with `scheduledAt: null`.
- **Content Calendar (Stage D3, `/calendar`):** Responsive monthly Sun–Sat grid with previous/next/Today navigation, selected-date panel, unscheduled drafts panel, full status/platform filters, semantic status badges/dots, timezone-safe `YYYY-MM-DD` bucketing (`Asia/Kolkata`, `America/New_York`, `UTC`, DST boundaries), SSR-safe UTC/local hydration, and full reuse of the Posts Detail & Composer dialogs.
- **Approval Workflow (Stage E, `/api/posts/[id]/{submit,withdraw,approve,reject}` + `/posts` + `/dashboard`):** Complete transactional state machine (`DRAFT | REJECTED → PENDING_APPROVAL → APPROVED / REJECTED`, plus `withdraw` back to `DRAFT` keeping historical decisions). Enforces `post:approve` (`OWNER`/`ADMIN`) server-side, mandatory rejection comments, platform validation gate on submit (`422`), double-approval and `CANCELLED`-post rejection (`409`), forged `reviewerId`/`organizationId` protection, material-edit reset to `DRAFT`, preserved `Approval` history timeline, inline rejection feedback, `Approved` readiness banner (`scheduledAt` remains `null`), and a live dashboard `Pending Approvals` counter linking to `/posts?status=PENDING_APPROVAL`.
- **Automated checks verified:** `npm test` (**25 files, 152 tests** — unit + real PostgreSQL integration tests on `socialfusion_test`), `npm run lint`, `npm run typecheck`, `npm run build`.

### Known Limitations & External Blockers
- Instagram Business Login requires `META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, and `META_INSTAGRAM_REDIRECT_URI` in `.env`, and Meta App Review is required before non-role users can authorize `pages_show_list`, `pages_read_engagement`, or `instagram_business_basic`.
- Automated scheduling workers (Redis/BullMQ), `PublishAttempt` retry tracking, live Meta publishing scopes/calls, and external analytics sync are **not implemented yet**. Approved posts remain eligible for future scheduling (`scheduledAt: null`) and are never displayed as published.
- Live HTTPS `Secure` / `__Secure-` cookie behavior has not been tested live (local verification ran over HTTP).
- Authentication rate limiting, email verification, and password recovery are not implemented.

### Planned Next Stages (Not Yet Implemented)
1. Per-platform content validation rules (beyond draft length/account eligibility)
2. Approval workflow (submit, approve/reject with comment, reset on material edit)
3. Scheduling execution engine (UTC instant + IANA timezone, atomic claims, retries, attempt history)
4. Live Meta publishing API integration once publishing scopes & App Review are complete
5. Persisted dashboard workflow counters and lightweight audit/activity history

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
