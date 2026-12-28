# SocialFusion

A multi-tenant SaaS workspace for planning, reviewing, previewing, and publishing social media content from one place.

> **Status: Stages A–E, Stage 2 Unified Publish, Platform Integration Foundation, Stage F1 Facebook Publishing, Stage 3 AI Content Intelligence, Stage 4 Lightweight Media Adaptation, Stage 5 Publishing Engine Foundation & Hardening, Stage 6 Facebook Live Publishing Verification (API & DB), and Stage 7 Instagram Live Publishing (Automated/Mocked Verified) Completed (`feat/stage-f1-facebook-publishing`).**  
> SocialFusion supports email/password and Google OAuth sign-in (Auth.js v5 JWT, persistent DB `User.id`, no unsafe auto-linking, explicit authenticated Google linking), multi-tenant organizations with 4-role RBAC, Midnight Emerald light/dark UI, a platform-agnostic integration registry (`src/services/platforms/*`), official OAuth connections for **Facebook Pages** and **Instagram Professional accounts (Business & Creator)** with AES-256-GCM encrypted token storage, a **Media Library** with **Stage 4 Lightweight Media Adaptation** (Sharp server-side EXIF-aware crop/resize/format adaptation across 6 presets saving derivatives without modifying originals), a **Unified Publish Composer** with isolated per-platform captions, live approximation previews, inline upload, and direct `Save draft` / `Submit for approval`, **Stage 3 AI Content Intelligence** (organization-scoped **Brand Voice** profile, OpenAI-compatible server-side caption assistant generating one original caption plus per-platform suggestions with daily quota metering and explicit user review/apply), a timezone-safe **Content Calendar**, a complete **Approval Workflow**, **Stage F1 / Stage 5 hardened live Facebook Page publishing** (live-verified in **Stage 6** against disposable test Page `Social-fusion`), and **Stage 7 single-image Instagram feed publishing** via official **Instagram API with Instagram Login** (`graph.instagram.com`, `instagram_business_content_publish`, `content_publishing_limit` preflight, Sharp PNG/WebP → JPEG temporary derivative conversion, bounded container status polling, `onBeforeDispatch` fencing before `media_publish`, and full reuse of Stage 5 safeguards).
>
> **Important:** Automated scheduling workers (**Stage 8**), LinkedIn/YouTube/X integrations, Instagram Reels/Stories/video/carousel publishing, AI image generation/background removal, video editing/subtitles, analytics sync, and billing are **not implemented yet**. External **live Instagram publishing** (`META_INSTAGRAM_APP_ID` / `META_INSTAGRAM_APP_SECRET` unset locally, no disposable Professional test account connected) and **real AI API smoke tests** (`AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` unset locally) have **not** been executed in this environment. Authenticated browser QA on `/accounts` and `/posts` remains pending interactive sign-in.

## Principles
- Official platform APIs only; no scraping, fake connections, fake publishing outcomes, or restriction bypassing.
- Separate Auth.js application login from workspace social channel integrations.
- Never confuse a *connected* account with an account *authorized to publish*.
- OAuth access tokens are encrypted server-side with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) and never exposed to clients or logs.
- Every organization-owned record carries `organizationId` and is verified server-side.
- Uncertain network/timeout publishing outcomes are never blindly retried.

## Platform & Verification Status Matrix (27 Dec 2026)
| Platform | Connection / OAuth | Live Publishing | Analytics Sync | Verification Status |
|---|---|---|---|---|
| **Facebook Pages** | Implemented (`pages_show_list`, `pages_read_engagement`, PKCE S256, Page selector) | Implemented (text, link, single image; requires `pages_manage_posts` + `CREATE_CONTENT` + `OWNER`/`ADMIN`) | Planned / Unavailable | **Stage 6 Live Verified** on disposable test Page `Social-fusion` (Meta Graph API `v25.0`: text post, Cloudinary single-image post, idempotency replay/conflict, and DB row persistence passed). Full 36/36 test suite (211/211 tests, incl. 11 local `socialfusion_test` PostgreSQL integration files) passing. *Meta App Review required for public external users.* |
| **Instagram (Business/Creator)** | Implemented (`instagram_business_basic` + `instagram_business_content_publish`, personal accounts rejected, `?intent=publish_upgrade`) | Implemented (single-image feed via `graph.instagram.com`: JPEG ≤ 8 MB, 4:5–1.91:1, HTTPS URL, `content_publishing_limit` preflight, container poll → `media_publish`, Stage 5 safeguards) | Planned / Unavailable | Automated unit, mocked-provider, Sharp JPEG conversion, and local `socialfusion_test` PostgreSQL integration tests passing. **External live Instagram smoke test: BLOCKED** (`META_INSTAGRAM_APP_ID`/`SECRET` unset locally; no disposable Professional test account). |
| **LinkedIn** | Planned / Unavailable | Planned / Unavailable | Planned / Unavailable | Fail-closed placeholder adapter only (`planned_unavailable`). |
| **YouTube** | Planned / Unavailable | Planned / Unavailable | Planned / Unavailable | Fail-closed placeholder adapter only (`planned_unavailable`). |
| **X** | Planned / Unavailable | Planned / Unavailable | Planned / Unavailable | Fail-closed placeholder adapter only (`planned_unavailable`). |

## AI Content Intelligence Setup (Stage 3, Optional)
Set these server-only environment variables in `.env` (never prefix with `NEXT_PUBLIC_`):
- `AI_API_KEY` — API key for any OpenAI-compatible Chat Completions endpoint
- `AI_BASE_URL` — base URL (HTTPS required for external hosts; HTTP allowed only for `localhost` / `127.0.0.1` / `::1`)
- `AI_MODEL` — model identifier (never hardcoded in app code)
- `AI_DAILY_REQUEST_LIMIT` — optional per-organization daily request cap (UTC day; defaults to `25`, max `500`)

When unset, the UI shows a clear configuration message and fails closed (`503`) without generating fake captions.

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
   - Initial connection scopes: `pages_show_list`, `pages_read_engagement` (read-only until explicitly upgraded).
   - Explicit publishing upgrade (`?intent=publish_upgrade`): adds `pages_manage_posts` (`auth_type=rerequest`) and verifies the Page's `CREATE_CONTENT` task before marking an account ready to publish.
   - Set `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION="v25.0"`, and `META_FACEBOOK_REDIRECT_URI` in `.env`.
3. **Meta Developer App — Instagram API with Instagram Login:**
   - Open **Instagram > API setup with Instagram login** in Meta App Dashboard (provides distinct Instagram credentials).
   - Register redirect URI: `http://localhost:3000/api/integrations/instagram/callback` (HTTPS in production).
   - Default connection scopes request `instagram_business_basic` and `instagram_business_content_publish` (Business and Creator accounts only; personal accounts rejected; omitted `permissions` never assumes publish scope was granted). Supports explicit `?intent=publish_upgrade` without overwriting existing accounts on denial.
   - Set `META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, and `META_INSTAGRAM_REDIRECT_URI` in `.env`.
4. **AES-256-GCM Token Encryption Key:**
   - Generate with `openssl rand -base64 32` and set `TOKEN_ENCRYPTION_KEY` in `.env` (must decode to 32 bytes).
5. **Development Roles & Meta App Review:**
   - While the Meta app is in Development Mode, only users assigned a role on the app (Admin/Developer/Tester) can connect Pages or Instagram accounts.
   - Production access for external users requires Meta App Review approval for `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, and `instagram_business_basic`.

## Tech Stack
- **Framework:** Next.js 16.4.6 (App Router, Cache Components, Partial Prefetching), React 19.3.0, TypeScript (strict)
- **UI:** Tailwind CSS 4.3.3, Radix/shadcn-style components, Lucide, Recharts (installed; no charts wired yet)
- **Forms & validation:** React Hook Form, Zod 4
- **Database & ORM:** Neon PostgreSQL (dev app DB), Prisma 7.10.1 (`@prisma/adapter-pg`). Local Docker PostgreSQL 16 is used only for isolated `socialfusion_test` integration tests.
- **Media & image processing:** Cloudinary (signed REST API when configured) with private local dev fallback (`.data/media`), fails closed (`503`) in production; **Sharp** (`serverExternalPackages: ["sharp"]`) for EXIF-aware cropping, compression, transparency preservation, and derivative creation.
- **Authentication:** Auth.js v5 (`next-auth@5.0.0-beta.32`) Credentials (`bcryptjs` cost 12) + Google OAuth with JWT sessions (7-day `maxAge`).
- **Testing & tooling:** Vitest 5, ESLint 9, npm
- **Planned / not integrated:** Redis + BullMQ / automatic scheduling workers, external analytics sync, AI caption/video tooling, billing.

## Prerequisites
- Node.js 20.19+ (developed and verified on Node 24)
- npm 10+
- A Neon project and pooled PostgreSQL connection string for the application database
- Docker Desktop when running the isolated PostgreSQL integration tests locally

## Local Setup & Database Commands
```bash
npm install                       # installs dependencies and runs `prisma generate`
cp .env.example .env              # configure DATABASE_URL, AUTH_SECRET, OAuth/Cloudinary keys
```
Key environment variables in `.env`:
- `DATABASE_URL` — Neon pooled PostgreSQL connection string (`-pooler` hostname, `sslmode=require`) used by application runtime (`src/lib/db.ts`)
- `DATABASE_URL_UNPOOLED` — Neon direct (unpooled, no `-pooler`) PostgreSQL connection string (`sslmode=require`) used by Prisma CLI migrations (`prisma.config.ts`)
- `AUTH_SECRET` — generate with `npx auth secret` (or `openssl rand -base64 32`)
- `TOKEN_ENCRYPTION_KEY` — 32-byte base64 AES-256-GCM key for social OAuth credentials
- `DEMO_MODE_ALLOWED` — defaults to `"true"` (historical schema compatibility; Demo account UI removed)
- `TEST_DATABASE_URL` — optional local `socialfusion_test` URL for PostgreSQL integration tests; **never** point it at Neon application data

Check and apply committed migrations:
```bash
npx prisma migrate status
npm run db:deploy
npx prisma migrate status         # confirms "Database schema is up to date!"
```

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | Start dev server on `http://localhost:3000` |
| `npm run tunnel:dev` | Expose local port `3000` via a temporary Cloudflare Quick Tunnel (see [docs/LOCAL_CLOUDFLARE_TUNNEL.md](docs/LOCAL_CLOUDFLARE_TUNNEL.md)) |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite (unit tests + PostgreSQL integration tests against local `socialfusion_test`) |
| `npm run test:watch` | Vitest watch mode |
| `npm run db:generate` | Regenerate Prisma Client into `src/generated/prisma` |
| `npm run db:migrate` | Create and apply a new dev migration |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:studio` | Open Prisma Studio |

> Integration tests use a dedicated local `socialfusion_test` database guarded by `tests/helpers/test-db.ts` (refuses non-`localhost`/`127.0.0.1` hosts and non-`*_test` database names). Start Docker PostgreSQL before running integration tests; never point tests at Neon.

## Current Implementation Status (27 Dec 2026, `feat/stage-f1-facebook-publishing`)
- **Implemented & migration-verified on Neon (8 migrations via `DATABASE_URL_UNPOOLED`):**
  - `20261207000000_init`
  - `20261221000000_enforce_media_post_same_org`
  - `20261223000000_add_auth_accounts_oauth_state_and_account_metadata`
  - `20261223010000_add_post_planned_for`
  - `20261224010000_stage_f1_facebook_publishing`
  - `20261226010000_stage_3_ai_content_intelligence`
  - `20261227010000_stage_4_media_adaptation`
  - `20261227020000_stage_5_publishing_engine_hardening`
- **Implemented & automated-test verified (unit + route + mocked-provider tests):**
  - Stages A–E (Auth, Multi-Tenant RBAC, Meta OAuth foundations, Media Library, Posts, Calendar, Approvals).
  - **Stage 2 — Unified Publish Experience:** single-screen responsive composer (`src/features/posts/post-composer-dialog.tsx`), isolated per-platform `contentOverride` helpers (`src/features/posts/composer-state.ts`), platform-aware approximation previews (`src/features/posts/platform-preview-card.tsx`), inline compact media upload (`src/features/media/media-upload-zone.tsx`), honest account connection + publish-capability badges, dynamic platform filter options, and direct `Save draft` / `Submit for approval`.
  - **Stage 3 — AI Content Intelligence:** organization-scoped `BrandVoice` profile (`src/features/posts/brand-voice-panel.tsx`, `GET/PUT /api/brand-voice`, `brand_voice:manage` RBAC for `OWNER`/`ADMIN`), isolated OpenAI-compatible server-side AI provider (`src/services/ai/ai-provider.ts`), atomic daily quota reservation + metadata-only `AiUsageLog` (`src/services/ai/caption-service.ts`, `POST /api/ai/captions`), strict Zod output validation, and explicit review/apply UI inside the composer (never auto-saves or auto-publishes).
  - **Stage 4 — Lightweight Media Adaptation:** Sharp server-side processor (`src/services/media/image-processor.ts`), `POST /api/media/[id]/adapt`, shared aspect-ratio presets (`Original`, `Square 1:1`, `Portrait 4:5`, `Landscape 16:9`, `Vertical 9:16`, `Wide 1.91:1`) & crop geometry (`src/schemas/media-adaptation.ts`), interactive `MediaAdaptDialog` (`src/features/media/media-adapt-dialog.tsx`) integrated into `MediaLibraryClient`, `MediaCard`, and `MediaPreviewDialog`. Saves adapted images as separate `Media` rows linked via `sourceMediaId` + `aspectPreset` (same-org DB trigger enforced) while leaving originals untouched.
  - **Platform Integration Foundation:** registry (`src/services/platforms/registry.ts`), `facebook.ts`, `instagram.ts`, and fail-closed `planned-adapter.ts` for `linkedin.ts`, `youtube.ts`, and `x.ts`.
  - **Stage F1 — Facebook Live Publishing:** `POST /api/posts/[id]/publish`, `src/services/publishing/facebook-publisher.ts`, `src/services/publishing/publish-service.ts`.
  - **Stage 5 — Publishing Engine Foundation & Hardening:** `PublishIdempotencyRecord` (safe outcome replay + `409` payload mismatch conflict), `PublishAttempt.dispatchedAt` + `leaseExpiresAt` + `requestIdempotencyKey` fencing, `recoverStalePublishClaims` (distinguishing pre-dispatch retryable vs post-dispatch `UNCERTAIN`), explicit `evaluateTargetPublishEligibility` across all 6 `PublishRetryClass` values, TX2 persistence failure protection (`PERSISTENCE_FAILED` fallback preserving `platformPostId`/`platformPostUrl`, aborting undispatched siblings, `500` `PublishPersistenceError`), `PUBLISHING` precedence in `computeParentPostStatus`, and non-JSON 2xx Meta response `UNCERTAIN` classification. Covered by `tests/publishing-hardening.test.ts` (mocked provider) and `tests/publishing.integration.test.ts` (local PostgreSQL `socialfusion_test`).
  - **Stage 6 — Facebook Live Publishing Verification (Disposable Test Page `Social-fusion`):**
    - Automated suite: **36/36 test files passed (211/211 tests)** including all 11 PostgreSQL integration files against isolated local `localhost:5432/socialfusion_test`.
    - Real Meta Graph API `v25.0` text-only post: **PASS** (`postId: cmy5jbbcw0000g6sk56lvw2fy`, `platformPostId: 1651683954684346_122104380861510147`, real `permalink_url` persisted).
    - Real Meta Graph API `v25.0` single-image post (read from Cloudinary): **PASS** (`postId: cmy5jbjvo0005g6skab20zsvz`, `platformPostId: 1651683954684346_122104381401510147`, real `permalink_url` persisted).
    - Live idempotency replay & key-reuse conflict: **PASS** (replay returned persisted outcome with 1 attempt; reusing key on second post threw `PublishIdempotencyConflictError`).
    - Direct Neon PostgreSQL verification (`Post`, `PostTarget`, `PublishAttempt`, `PublishIdempotencyRecord`): **PASS**.
  - **Stage 7 — Instagram Live Publishing (Single-Image Feed):** `src/services/publishing/instagram-publisher.ts`, updated `src/services/platforms/instagram.ts`, `src/services/integrations/instagram-oauth.ts`, and `/api/integrations/instagram/{start,callback}`. Reuses Stage 5/6 engine (atomic claims, idempotency replay/conflict, `onBeforeDispatch` fencing strictly before `media_publish`, `UNCERTAIN` guard, partial failure). **Zero schema changes.** Verified with unit, Sharp JPEG conversion, mocked-provider, and local `socialfusion_test` PostgreSQL integration tests.
- **Not verified in this gate / Blocked:**
  - **External live Instagram publish smoke test:** **BLOCKED** (`META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, and `META_INSTAGRAM_REDIRECT_URI` unset in local `.env`; no disposable Instagram Professional test account connected).
  - **Authenticated Browser QA (`/accounts`, `/posts`):** **BLOCKED** pending interactive sign-in in the browser pane (`/login` renders cleanly in desktop/mobile light/dark modes with 0 console or network errors).
  - **Real AI API smoke test:** **BLOCKED** (`AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` unset in local `.env`).

### Known Limitations
- Instagram OAuth credentials (`META_INSTAGRAM_APP_ID`, `META_INSTAGRAM_APP_SECRET`, `META_INSTAGRAM_REDIRECT_URI`) are not configured locally; Instagram Reels, Stories, video, and carousel publishing are not implemented.
- Automatic background scheduling workers (**Stage 8**), video publishing to Facebook, multi-image Facebook carousels, analytics sync, authentication rate limiting, email verification, and password recovery are not implemented.
- While a Meta App is in Development Mode, only app-role testers can connect Pages/accounts.

## Project Structure
```text
prisma/schema.prisma                Prisma 7 data model (16 models, 12 enums)
prisma/migrations/                  8 committed SQL migrations
src/app/(auth)/                     Auth layout, /login and /register pages
src/app/(dashboard)/                Authenticated app shell (/dashboard, /posts, /calendar, /accounts, /media)
src/app/api/                        Route handlers (auth, health, integrations, media, posts, publish)
src/components/                     ui/, layout/, shared/, dashboard/
src/config/                         env.ts, site.ts, navigation.ts, platforms.ts
src/features/                       auth/, workspace/, social-accounts/, media/, posts/, calendar/
src/lib/                            db.ts, dal.ts, tenant.ts, permissions.ts, platform-validation.ts, crypto/
src/schemas/                        Zod schemas (auth, workspace, social-account, media, post, approval)
src/services/                       auth/, workspace/, integrations/, platforms/, media/, posts/, approvals/, publishing/
src/proxy.ts                        Optimistic cookie redirect + no-store headers
src/generated/prisma/               Generated Prisma 7 client (git-ignored)
tests/                              Vitest unit, route, and PostgreSQL integration tests
docs/                               Architecture, requirements, DB, API, roadmap, OJT docs
```

## Current Data Model (Prisma 7)
Implemented models in `prisma/schema.prisma` (16 models, 12 enums + `_MediaToPost` join table):
- `User`, `AuthAccount`, `OAuthState`
- `Organization`, `OrganizationMember` (roles: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`)
- `BrandVoice` (1 per org; tone, audience, industry, language, CTA, preferred keywords, avoided words)
- `AiDailyQuota` (atomic per-org UTC daily request counter)
- `AiUsageLog` (metadata-only usage ledger; no prompts or response text)
- `SocialAccount` (`mode`: `LIVE` | `DEMO`; `platform`: `YOUTUBE` | `INSTAGRAM` | `FACEBOOK` | `LINKEDIN` | `X`; `scopes`, `pageTasks`, AES-256-GCM encrypted token columns)
- `Post` (`status`: `DRAFT` … `CANCELLED`; `plannedFor` editorial date; `scheduledAt` UTC)
- `PostTarget` (composite FKs `(organizationId, postId)` and `(organizationId, socialAccountId)`; unique `(organizationId, id)`)
- `PublishAttempt` (composite FKs `(organizationId, postId)` and `(organizationId, postTargetId)`; `idempotencyKey`, `requestIdempotencyKey`, `dispatchedAt`, `leaseExpiresAt`, `status`, `retryClass`, real provider ID/URL, sanitized `responseMeta`)
- `PublishIdempotencyRecord` (unique `(organizationId, idempotencyKey)`; composite FK `(organizationId, postId)`; `payloadHash`, `status`: `IN_PROGRESS` | `COMPLETED`)
- `Media` (`@@unique([organizationId, id])`; `_MediaToPost` guarded by `enforce_media_post_same_org_trigger`)
- `Approval` (composite FK `(organizationId, postId)`)
- `AnalyticsSnapshot` (composite FK `(organizationId, socialAccountId)`)

Planned future models (not in schema yet): `Notification`, `AuditLog`, and optional `Invitation`. See [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md).
