# SocialFusion — System Architecture

**Status:** Architecture notes apply to the consolidated local `main` as of 28 Dec 2026 · **Style:** **modular monolith** (single Next.js 16 repository; no microservices).

This document separates **currently implemented architecture** from **planned future components**.

## 1. Current Implemented Architecture (`main`)
```mermaid
flowchart LR
  U[Browser] -->|HTTP/HTTPS| N[Next.js 16 App Router<br/>UI, Server Actions, Route Handlers]
  N --> P[src/proxy.ts<br/>Optimistic cookie check + no-store]
  N --> A[Auth.js v5<br/>Credentials + Google OAuth + JWT]
  N --> O[Meta OAuth Handlers<br/>/api/integrations/facebook, instagram]
  N --> D[DAL + RBAC<br/>src/lib/dal.ts, permissions.ts, tenant.ts]
  N --> S[Domain Services<br/>auth, workspace, social-accounts, media, posts, approvals, publishing]
  S --> REG[Platform Registry<br/>src/services/platforms/registry.ts]
  REG --> FB[facebook.ts<br/>OAuth + Verify + Graph Publish]
  REG --> IG[instagram.ts<br/>OAuth + Verify + Single-Image Feed Publish]
  REG --> PL[planned-adapter.ts<br/>LinkedIn, YouTube, X — fail closed]
  O --> E[AES-256-GCM Encryption<br/>src/lib/crypto/token-encryption.ts]
  S --> E
  S --> CL[Cloudinary / Local Dev Media Storage<br/>src/services/media/storage.ts]
  S --> PR[Prisma 7 + @prisma/adapter-pg]
  PR --> PG[(PostgreSQL — Neon application DB / isolated local test DB)]
```

### Auth & Integration Boundaries
- **Application authentication (Auth.js v5 JWT):** Email/password Credentials (`bcryptjs` cost 12) + Google OAuth (`AuthAccount`), both resolving strictly to persistent PostgreSQL `User.id`. Automatic email-based linking is disabled; authenticated users link Google via an HMAC-signed `HttpOnly` cookie.
- **Workspace social account integrations (official Meta OAuth — NOT Auth.js):**
  - **Facebook Pages:** `dialog/oauth` (default read-only `pages_show_list`, `pages_read_engagement`; explicit `?intent=publish_upgrade` adds `pages_manage_posts` with `auth_type=rerequest`, PKCE S256) → long-lived user token → `/me/accounts` (with `tasks`) → encrypted pending Page selection → `GET /{version}/{pageId}` verification.
  - **Instagram Professional (Business/Creator):** Official Instagram API with Instagram Login (`enable_fb_login=0`, `instagram_business_basic` + `instagram_business_content_publish`, `?intent=publish_upgrade` without overwriting accounts on denial, omitted `permissions` never assumes publish scope) → 60-day token exchange/refresh → `graph.instagram.com/{version}/me` verification (personal accounts rejected). **Stage 7 single-image feed publishing** (`src/services/publishing/instagram-publisher.ts`): HTTPS/Cloudinary fail-closed guard, Sharp PNG/WebP → JPEG temporary derivative conversion (original preserved, derivative cleaned up in `finally`), `content_publishing_limit` preflight, `POST /{ig-user-id}/media`, bounded container polling (`IN_PROGRESS`, `FINISHED`, `ERROR`, `EXPIRED`, `PUBLISHED`), `onBeforeDispatch` fencing strictly before `media_publish`, best-effort permalink lookup, and full reuse of the Stage 5/6 engine.
  - **Planned platforms (`LINKEDIN`, `YOUTUBE`, `X`):** fail-closed adapters via `createPlannedPlatformIntegration()` — never persist connections, never publish, and never expose fake actions.
  - **Encryption at rest:** `src/lib/crypto/token-encryption.ts` uses AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, random 12-byte IV, 16-byte tag, `v1:` envelope, `organizationId:platform` AAD). Token columns are excluded from client DTOs and default selects.

### Implemented Workflow Modules
- **Media Library & Stage 4 Lightweight Media Adaptation (`/media`, `/api/media/*`):** Cloudinary signed REST API when configured, private local dev `.data/media` fallback in non-production, fail-closed `503` in production. JPEG/PNG/WebP up to 10 MB; SVG rejected; magic-byte + MIME + extension validation; `409` delete protection for attached assets. Stage 4 adds `src/services/media/image-processor.ts` (Sharp, `serverExternalPackages: ["sharp"]`, 40 MP input cap, 4096 px max output, EXIF auto-orientation, proportional crop, PNG/WebP transparency preservation, JPEG white-flatten + mozjpeg quality 85), `POST /api/media/[id]/adapt`, and `MediaAdaptDialog` saving derivatives linked via `sourceMediaId` + `aspectPreset` (same-org DB trigger) with cleanup on DB failure.
- **Stage 2 — Unified Publish Experience (`/posts`, `/api/posts/*`):**
  - `src/features/posts/composer-state.ts`: pure client-safe helpers isolating per-platform `contentOverride` edits, resetting to original caption, stripping inactive/disconnected targets with honest warning, and exposing a clean `PlatformCaptionSuggestion` seam for future AI integration (no fake AI UI).
  - `src/features/posts/platform-preview-card.tsx`: platform-aware approximation previews (image & video safe, zero fabricated metrics, explicit approximation label, inline errors/warnings).
  - `src/features/posts/post-composer-dialog.tsx`: desktop 2-column split (Compose | Live preview) and mobile segmented tabs, inline compact `MediaUploadZone`, existing `MediaPickerDialog`, eligible account multi-select with connection + publish-capability badges, and `Save draft` / `Submit for approval` (no fake Publish Now button).
  - `src/features/posts/posts-client.tsx`: displays publish action and `"Approved — ready to publish"` badge only when targets are actually publish-capable/authorized, distinguishing ready vs auth-required vs unavailable vs no-target states.
- **Content Calendar (`/calendar`):** Monthly Sun–Sat grid, selected-date panel, unscheduled drafts panel, filters, timezone-safe `YYYY-MM-DD` bucketing, and composer/detail reuse.
- **Approval Workflow (`/api/posts/[id]/{submit,withdraw,approve,reject}` + `approval-service.ts`):** Transactional guarded state machine (`DRAFT | REJECTED → PENDING_APPROVAL → APPROVED / REJECTED`, plus `withdraw` to `DRAFT`), mandatory rejection comment, validation gate on submit (`422`), material-edit reset preserving `Approval` history.
- **Stage 3 — AI Content Intelligence (`/api/brand-voice`, `/api/ai/captions`, `src/services/ai/`):**
  - `src/services/ai/ai-provider.ts`: isolated OpenAI-compatible Chat Completions client using server-side `fetch` + Zod validation, HTTPS enforcement (HTTP allowed only for localhost/loopback), no hardcoded model, bounded timeout (`25s`), `max_tokens: 1400`, untrusted-data prompt fencing (`<user_content_data>`), factual-integrity rules, and sanitized errors.
  - `src/services/ai/brand-voice-service.ts`: one `BrandVoice` record per organization (`OWNER`/`ADMIN` `brand_voice:manage` write, workspace `read`).
  - `src/services/ai/caption-service.ts`: DB-resolved active `LIVE` account platforms only (never trusts client platform names or sends OAuth tokens), atomic `AiDailyQuota` reservation (`updateMany` with `lt: dailyRequestLimit`), and metadata-only `AiUsageLog` (never stores prompt/response text).
  - UI: compact expandable `BrandVoicePanel` on `/posts` + compact **AI caption assistant** inside `PostComposerDialog` with explicit review/apply (`Apply all`, `Apply original`, `Apply to <Platform>`, `Dismiss`). Fails closed with a clear configuration message when env vars are unset.
- **Stage F1 / Stage 5 — Hardened Facebook Live Publishing (`/api/posts/[id]/publish` + `src/services/publishing/`):**
  - **Phase 0 (`recoverStalePublishClaims`):** Runs in a standalone transaction before TX1. Reclaims expired `CLAIMED` attempts (`leaseExpiresAt <= now` or `startedAt + leaseMs <= now`): provably undispatched (`dispatchedAt === null`) becomes `FAILED / TRANSIENT / ABANDONED_BEFORE_DISPATCH` (safely retryable); dispatched (`dispatchedAt !== null`) becomes `UNCERTAIN / UNCERTAIN / CRASH_AFTER_DISPATCH` (blocks blind retry). Historical `PublishAttempt` rows are never deleted.
  - **TX 1 (idempotency + eligibility + atomic claim):** Checks `post:publish` (`OWNER`/`ADMIN`), org-scoped `PublishIdempotencyRecord` (matching `COMPLETED` key replays persisted `PostItemDTO`; mismatched `postId`/`payloadHash` throws `409` `PublishIdempotencyConflictError`; `IN_PROGRESS` throws `409`), approval prerequisite (`APPROVED | FAILED | PARTIALLY_FAILED`), explicit per-target `evaluateTargetPublishEligibility` across all 6 `PublishRetryClass` values (`TRANSIENT`, `RATE_LIMITED`, and reconnected `AUTH_REQUIRED` retry; `PUBLISHED`, `PERMANENT`, `NONE`, and `UNCERTAIN` never blindly retry), Stage F1 payload validation, atomic claim of parent `Post` + eligible targets, and `PublishAttempt` creation with `dispatchedAt: null` and `leaseExpiresAt`.
  - **External HTTP (outside DB tx):** Decrypts Page token with `organizationId:FACEBOOK` AAD, runs `onBeforeDispatch` fencing (`updateMany` setting `dispatchedAt = now` strictly where `status = CLAIMED AND dispatchedAt IS NULL`, outside the network `try/catch`), posts to `/{pageId}/feed` or `/{pageId}/photos` via official Meta Graph API (non-JSON 2xx and 5xx classified `UNCERTAIN`), and fetches real `permalink_url` over HTTPS (returns `null` if unavailable — never fabricated).
  - **TX 2 (finalize + evidence preservation):** Runs in its own `try/catch` separate from `integration.publish`. If TX2 fails after Meta returned `platformPostId`, aborts undispatched sibling targets, logs sanitized metadata only, attempts single-row fallback preserving `platformPostId`/`platformPostUrl`/`responseMeta` on `UNCERTAIN / PERSISTENCE_FAILED` (throwing `PublishPersistenceError` `500` if fallback also fails). On success, marks `PublishIdempotencyRecord` `COMPLETED` and recomputes parent `Post.status` (`PUBLISHED`, `PUBLISHING`, `PARTIALLY_FAILED`, or `FAILED`, with `PUBLISHING` taking precedence over `PARTIALLY_FAILED`).

### Not Implemented Yet
- Reliable scheduling / durable background workers (**Stage 8**; `scheduledAt` stays `null`; `Post.plannedFor` is editorial only)
- Instagram Reels, Stories, video, and carousel publishing
- LinkedIn, YouTube, and X integrations
- Facebook video & multi-image publishing
- AI image generation, AI background removal, and AI video editing
- External analytics sync (`AnalyticsSnapshot` has no ingestion pipeline)
- Auth/publish rate limiting, email verification, password recovery, audit log table, and billing

## 2. Technology Stack & Status
| Concern | Actual Choice | Status |
|---|---|---|
| Framework | Next.js 16.4.6 App Router, React 19.3.0, TypeScript strict | Implemented |
| Styling / UI | Tailwind CSS 4.3.3, Radix/shadcn-style primitives, Lucide, Recharts | Implemented (no charts wired yet) |
| Forms & Validation | React Hook Form, Zod 4 | Implemented |
| Database & ORM | Neon PostgreSQL (configured local target) / isolated local PostgreSQL test DB + Prisma 7.10.1 (`@prisma/adapter-pg`) | Implemented; read-only local migration status is up to date, Production target unverified |
| Authentication | Auth.js v5 (`next-auth@5.0.0-beta.32`), Credentials (`bcryptjs` cost 12) + Google OAuth, JWT sessions (7-day `maxAge`) | Implemented |
| Token Encryption | AES-256-GCM (`src/lib/crypto/token-encryption.ts`) with tenant/platform AAD | Implemented |
| Media Storage | Cloudinary signed REST API + private local dev `.data/media` fallback | Implemented |
| Testing | Vitest 5 (unit + route + PostgreSQL integration via local `socialfusion_test`) | Implemented |
| Queue / Worker | DB-backed scheduler or Redis + BullMQ | **Planned / Not implemented** |

## 3. Repository Structure
```text
Major-Project/
├─ prisma/
│  ├─ schema.prisma              # 16 models, 12 enums
│  └─ migrations/                # 8 committed migrations
├─ prisma.config.ts              # Prisma 7 datasource config + local .env loader
├─ src/
│  ├─ app/
│  │  ├─ (auth)/                 # /login, /register
│  │  ├─ (dashboard)/            # AppShell, /dashboard, /posts, /calendar, /accounts, /media
│  │  └─ api/                    # auth, health, integrations/{facebook,instagram}, media, posts, publish
│  ├─ components/                # ui/, layout/, shared/, dashboard/
│  ├─ config/                    # env.ts, site.ts, navigation.ts, platforms.ts
│  ├─ features/                  # auth/, workspace/, social-accounts/, media/, posts/, calendar/
│  ├─ services/
│  │  ├─ auth/                   # password.ts, register.ts, google-account.ts
│  │  ├─ workspace/              # slug.ts, workspace-service.ts
│  │  ├─ integrations/           # facebook-oauth.ts, instagram-oauth.ts, oauth-state.ts
│  │  ├─ platforms/              # registry.ts, types.ts, facebook.ts, instagram.ts, planned-adapter.ts, {linkedin,youtube,x}.ts
│  │  ├─ media/                  # media-service.ts, storage.ts, validation.ts
│  │  ├─ posts/                  # post-service.ts
│  │  ├─ approvals/              # approval-service.ts
│  │  ├─ publishing/             # facebook-publisher.ts, publish-service.ts
│  │  └─ social-accounts/        # social-account-service.ts
│  ├─ schemas/                   # Zod schemas
│  ├─ lib/                       # db.ts, dal.ts, tenant.ts, permissions.ts, platform-validation.ts, crypto/
│  ├─ proxy.ts                   # Optimistic cookie check + Cache-Control no-store
│  └─ generated/prisma/          # Git-ignored Prisma 7 generated client
├─ tests/                        # Vitest unit, route, and PostgreSQL integration tests
└─ docs/                         # Project documentation
```

## 4. Layering & Security Controls
Request flow: **Route Handler / Server Action → Auth/Tenant/Permission Guard (`dal.ts`, `permissions.ts`) → Zod Validation (`schemas/*`) → Domain Service (`services/*`) → Prisma / Platform Adapter**.

| Threat | Control | Status |
|---|---|---|
| Credential exposure | `bcryptjs` cost 12, generic login error, no password echo | Active |
| Session theft / stale user | Signed JWT cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS), DB user revalidation in DAL | Active (live HTTPS check pending) |
| Post-logout browser cache | `Cache-Control: private, no-store` in `src/proxy.ts` and protected API routes | Active |
| Cross-tenant IDOR | Membership checks in DAL, `organizationId` scoping, composite FKs, `_MediaToPost` trigger | Active |
| Token theft / replay | AES-256-GCM encryption at rest with `organizationId:platform` AAD; tokens excluded from DTOs/logs; cleared on error `190` & disconnect | Active |
| OAuth CSRF / replay | Single-use SHA-256 hashed `OAuthState` bound to user + org + PKCE S256 | Active |
| Duplicate / ambiguous live publish | Phase 0 lease-based stale-claim recovery, `dispatchedAt` pre-dispatch fencing, org-scoped `PublishIdempotencyRecord` (replay + payload hash check), explicit `retryClass` eligibility, TX2 evidence preservation, non-JSON 2xx `UNCERTAIN` guard | Active |
| AI provider & prompt safety | Server-only credentials, HTTPS check, `<user_content_data>` untrusted-data fence, DB-resolved platforms, strict Zod output validation, atomic daily quota, metadata-only usage log | Active |
| Brute force / abuse | Rate limiting on auth, upload, and publish routes | **Planned / Not implemented** |
| Meta data deletion callbacks | `/api/webhooks/meta/data-deletion` | **Planned (required before public launch)** |
