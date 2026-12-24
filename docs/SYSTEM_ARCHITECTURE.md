# SocialFusion — System Architecture

**Status:** Aligned Draft v0.3 (23 Dec 2026) · **Style:** **modular monolith** (single Next.js 16 repository; no microservices).

This document separates what is **currently implemented** from **planned MVP components** and **conditional/deferred infrastructure**.

## 1. Current Implemented Architecture (`feat/stage-e-approval-workflow`)
```mermaid
flowchart LR
  U[Browser] -->|HTTP/HTTPS| N[Next.js 16 App Router<br/>UI, Server Actions, Route Handlers]
  N --> P[src/proxy.ts<br/>Optimistic cookie check + no-store]
  N --> A[Auth.js v5<br/>Credentials + Google OAuth + JWT]
  N --> O[Meta OAuth Handlers<br/>/api/integrations/facebook, instagram]
  N --> D[DAL + RBAC<br/>src/lib/dal.ts, permissions.ts]
  N --> S[Domain Services<br/>auth, workspace, social-accounts, integrations]
  O --> E[AES-256-GCM Encryption<br/>src/lib/crypto/token-encryption.ts]
  S --> PR[Prisma 7 + @prisma/adapter-pg]
  PR --> PG[(PostgreSQL 16)]
```

Two completely separate auth/integration boundaries:
- **Application authentication (Auth.js v5 JWT):** Email/password Credentials (`bcryptjs` cost 12) + Google OAuth (`next-auth/providers/google`), both resolving strictly to persistent PostgreSQL `User.id` via `AuthAccount`. Automatic email-based linking is disabled; authenticated users explicitly link Google via a short-lived HMAC-signed `HttpOnly` cookie.
- **Workspace social account integrations (official Meta OAuth — NOT Auth.js):**
  - Facebook Pages: `https://www.facebook.com/{version}/dialog/oauth` (`pages_show_list`, `pages_read_engagement`, PKCE S256) → long-lived user token → `/me/accounts` → explicit encrypted Page selection → `GET /{version}/{pageId}` verification.
  - Instagram Professional (Business/Creator): `https://www.instagram.com/oauth/authorize` (`instagram_business_basic`) → `api.instagram.com/oauth/access_token` → 60-day `graph.instagram.com/access_token` → `graph.instagram.com/{version}/me` verification (personal accounts rejected).
  - Pinned Graph API version centralized via `META_GRAPH_API_VERSION` (default `v25.0`).
  - Access tokens are encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, unique 12-byte IV, 16-byte tag, `organizationId:platform` AAD) and never returned to client components.
- **Implemented workflow modules (Stages D1–E):**
  - **Media Library (`/media`, `/api/media/*`):** Cloudinary signed REST storage (or private local dev `.data/media` fallback; fail-closed `503` in production), JPEG/PNG/WebP up to 10 MB, magic-byte validation, and `409` delete protection for attached assets.
  - **Posts Composer (`/posts`, `/api/posts/*`):** Base caption + per-target `PostTarget.contentOverride`, documented platform validation (`src/lib/platform-validation.ts`, HTTP `422`), live account connection status badges, Media Library picker, and nullable editorial `Post.plannedFor` date.
  - **Content Calendar (`/calendar`):** Monthly grid, selected-date panel, unscheduled drafts panel, full status/platform filters, and timezone-safe `YYYY-MM-DD` bucketing.
  - **Approval Workflow (`/api/posts/[id]/{submit,withdraw,approve,reject}` + `src/services/approvals/approval-service.ts`):** Transactional guarded state machine enforcing `DRAFT | REJECTED → PENDING_APPROVAL → APPROVED | REJECTED` (plus `withdraw` to `DRAFT` deleting only undecided `PENDING` rows), platform validation gate on submit (`422`), mandatory rejection comment, double-approval and `CANCELLED`-post rejection (`409`), forged `reviewerId`/`organizationId` prevention, automatic reset to `DRAFT` on material edit of `APPROVED`/`REJECTED` posts while preserving historical `Approval` rows, and live dashboard `Pending Approvals` count linked to `/posts?status=PENDING_APPROVAL`.
- **Not implemented yet:** scheduling workers, `PublishAttempt` retry/idempotency tracking, live Meta publishing scopes/calls (`scheduledAt` stays `null` on approval; posts are never marked `PUBLISHED` here), analytics sync, Redis/BullMQ.

## 2. Planned Target MVP Architecture (Not Yet Implemented)
```mermaid
flowchart LR
  U[Browser] -->|HTTPS| W[Next.js 16 App<br/>UI, Server Actions, Route Handlers]
  W --> PG[(PostgreSQL 16<br/>Source of truth)]
  W --> AD{Platform Adapter Registry}
  AD --> DEMO[DemoAdapter<br/>Guaranteed MVP path]
  AD -. conditional .-> LIVE[1 Live Official API Adapter<br/>Only after proof of access]
  PG --> SCH[DB-backed Scheduler or<br/>Optional Worker Process]
  R[(Redis + BullMQ<br/>Conditional only)] -. if justified .-> SCH
  CL[Cloudinary<br/>Optional media storage] -. if configured .-> W
```

- **PostgreSQL remains the source of truth** for schedules, post states, target outcomes, and attempt history.
- **Redis + BullMQ** and a separate persistent `worker` process are **conditional additions**: adopt them only if the chosen workflow and hosting runtime support and justify a persistent worker. Otherwise, document and use a database-backed scheduler rather than pretending an ephemeral request handler is a durable worker.
- **Cloudinary** is **optional** and not yet integrated; early media references work with metadata/fixtures.

## 3. Technology Stack & Decisions
| Concern | Actual Choice (`main`) | Status |
|---|---|---|
| Framework | Next.js 16.4.6 App Router, React 19.3.0, TypeScript strict | Implemented |
| Styling / UI | Tailwind CSS 4.3.3, Radix/shadcn-style primitives, Lucide, Recharts | Implemented (no charts wired yet) |
| Forms & Validation | React Hook Form, Zod 4 | Implemented |
| Database & ORM | PostgreSQL 16 + Prisma 7.10.1 (`@prisma/adapter-pg`) | Implemented & verified (Step 1) |
| Authentication | Auth.js v5 (`next-auth@5.0.0-beta.32`), **Credentials + JWT sessions** (7-day `maxAge`), `bcryptjs` (cost 12) | Implemented & verified (Step 2) |
| Testing | Vitest 5 (unit + PostgreSQL integration via `socialfusion_test`) | Implemented & verified (7 files / 52 tests) |
| Package Manager & Lint | npm, ESLint 9 | Implemented |
| Queue / Worker | Redis + BullMQ | **Conditional / Not implemented** |
| Media Storage | Cloudinary | **Optional / Not implemented** |
| Structured Logging / E2E | `pino`, Playwright, MSW | **Optional / Not configured** |

## 4. Actual Repository Structure (`main`)
```text
Major-Project/
├─ prisma/
│  ├─ schema.prisma              # 9 implemented models, 8 enums
│  └─ migrations/                # 20261207000000_init (applied & verified)
├─ prisma.config.ts              # Prisma 7 datasource config + local .env loader
├─ src/
│  ├─ app/
│  │  ├─ (auth)/                 # /login, /register
│  │  ├─ (dashboard)/            # AppShell + /dashboard placeholder
│  │  └─ api/                    # /api/auth/[...nextauth], /api/health
│  ├─ components/                # ui/, layout/, shared/
│  ├─ features/                  # auth/, workspace/ (+ empty stubs for future modules)
│  ├─ services/                  # auth/, workspace/ (server-only business logic)
│  ├─ schemas/                   # Zod schemas (auth, workspace)
│  ├─ lib/                       # db.ts, dal.ts, permissions.ts, validation.ts, utils.ts
│  ├─ config/                    # env.ts (lazy Zod validation), site.ts, navigation.ts
│  ├─ types/                     # form.ts, next-auth.d.ts
│  ├─ proxy.ts                   # Optimistic cookie check + Cache-Control no-store
│  └─ generated/prisma/          # Git-ignored Prisma 7 generated client
├─ tests/                        # Vitest unit + PostgreSQL integration tests
├─ docs/                         # Project documentation
├─ docker-compose.yml            # Local PostgreSQL 16 service
└─ .env.example
```

## 5. Layering & Security Boundaries
Request flow: **Route Handler / Server Action → Auth/Tenant/Permission Guard (`src/lib/dal.ts`, `src/lib/permissions.ts`) → Zod Validation (`src/schemas/*`) → Domain Service (`src/services/*`) → Prisma / Adapter**.

- **Client/Server boundary:** `import "server-only"` protects `src/auth.ts`, `src/lib/db.ts`, `src/lib/dal.ts`, `src/config/env.ts`, `src/services/auth/*`, and `src/services/workspace/workspace-service.ts`.
- **Rendering:** Server Components handle read-first screens behind `<Suspense>` (Cache Components enabled); Client Components handle interactivity (forms, menus, dialogs).
- **Sessions & Cookies:** Auth.js v5 Credentials provider **requires JWT sessions** (database sessions are not supported for Credentials in Auth.js). `session.maxAge` is 7 days (`604800`s). Auth.js sets `HttpOnly`, `SameSite=Lax`, `Path=/`, and adds `Secure` + `__Secure-` prefix automatically on HTTPS. `getCurrentUser()` re-reads `User` from PostgreSQL on each request so deleted users immediately lose access.
- **Organization Membership & Roles:** Organization roles are **not** stored in the JWT. They are re-read from `OrganizationMember` in PostgreSQL. Roles are `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`. **`Approver` is a permission capability (`post:approve` on `OWNER` and `ADMIN`), not a stored role.**
- **Active Workspace Cookie:** `sf_active_org` is an untrusted UI preference only; membership must always be verified server-side.
- **Secrets & Tokens:** Only `NEXT_PUBLIC_*` vars are exposed to clients. Encrypted token columns (`accessTokenEnc`, `refreshTokenEnc`, `encryptionKeyVersion`) are nullable placeholders reserved for future live OAuth (AES-256-GCM encryption helper not implemented yet). Never log raw errors, passwords, tokens, or secrets.
- **Pending hardening:** Rate limiting on auth endpoints and full hostile-ID cross-tenant integration tests on `main` are still pending.

## 6. Multi-Tenant Isolation Model
Model: **shared PostgreSQL database, shared schema, `organizationId` discriminator** (implemented models: `Organization`, `OrganizationMember`).

Defense in depth:
1. Server-side session & membership resolution via `src/lib/dal.ts`.
2. Centralized RBAC matrix in `src/lib/permissions.ts`.
3. Composite foreign keys in `prisma/schema.prisma` (`(organizationId, postId)`, `(organizationId, socialAccountId)`) ensuring `PostTarget`, `Approval`, and `AnalyticsSnapshot` cannot reference another organization's rows.
4. Planned hostile-ID cross-tenant integration tests across every feature module before release.
5. PostgreSQL RLS is **deferred** as optional post-MVP hardening.

## 7. Planned Publishing Adapter & Demo Mode Architecture (Not Yet Implemented)
```ts
// Planned interface contract (not yet created in src/)
interface PlatformAdapter {
  platform: Platform;
  capabilities: {
    text: boolean;
    images: number;
    video: boolean;
    carousel: boolean;
    maxTextLength: number;
    nativeScheduling: boolean;
  };
  validate(draft: PlatformDraft): ValidationIssue[];
  publish(account: AccountContext, draft: PlatformDraft, idempotencyKey: string): Promise<PublishResult>;
  // Optional OAuth methods implemented only if a live provider is added:
  // buildAuthUrl?, exchangeCode?, refreshToken?, revoke?
}
```

- **Mode isolation:** `SocialAccount.mode = DEMO` resolves exclusively to `DemoAdapter`. `LIVE` resolves exclusively to its real adapter. **Never silently fall back from `LIVE` to `DEMO`.**
- **Demo Mode invariant:** `DemoAdapter` persists target status as `DEMO_PUBLISHED` (never `PUBLISHED`), stores no real `platformPostId` or `platformPostUrl`, and always displays **“Demo — not published”**.
- **Error taxonomy (planned):** `TRANSIENT` (bounded exponential backoff retry), `RATE_LIMITED` (honor `Retry-After`), `QUOTA_EXCEEDED` (surface reset guidance), `AUTH_EXPIRED` (refresh once if supported, else `REAUTH_REQUIRED`), `PERMISSION_DENIED` / `CONTENT_REJECTED` / `INVALID_MEDIA` (permanent fail), `UNKNOWN` (manual review; never blindly retry uncertain live publishes).
- **Scheduling reliability (planned):** store UTC instant + IANA timezone; atomic target claim (`QUEUED → PUBLISHING`); deterministic idempotency keys; persist attempt history (`PublishAttempt` model planned). If Redis/BullMQ is added later, include a PostgreSQL-backed sweeper so queue loss never loses schedules.

## 8. Security Threat Summary
| Threat | Planned / Active Control | Status |
|---|---|---|
| Credential exposure | `bcryptjs` cost 12, `burnPasswordCheck` timing equalization, generic login error, no password echo | Active |
| Session theft / stale user | Signed JWT cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS), DB user revalidation in DAL | Active (HTTPS live check pending) |
| Post-logout browser cache | `Cache-Control: private, no-store, no-cache, max-age=0, must-revalidate` in `src/proxy.ts` | Active (manual browser check pending) |
| Cross-tenant IDOR | Membership checks in DAL, `organizationId` scoping, composite FKs, hostile-ID tests | Partial (hostile-ID suite pending on `main`) |
| Brute force / abuse | Auth & action rate limiting | **Planned / Not implemented** |
| Token theft (future live OAuth) | AES-256-GCM encryption at rest, key versioning, omit columns from default selects | **Planned (before any live OAuth)** |
| OAuth CSRF/replay (future live OAuth) | Single-use unpredictable `state` bound to user + organization, PKCE | **Planned (before any live OAuth)** |

## 9. Technical Risks & Decisions

### Key Risks
| ID | Risk | Impact | Mitigation |
|---|---|---|---|
| R-1 | External platform API access / review delays (Meta, YouTube, LinkedIn company pages) | High | Demo Mode is the guaranteed MVP path; at most 1 live adapter after proof of access |
| R-2 | X posting requires paid API tier | Medium | Default X to Demo Mode |
| R-3 | Scope creep exceeding semester timeline | High | Frozen 11-item MVP; cut deferred items first |
| R-4 | Cross-tenant data exposure | Critical | Centralized authz, `organizationId` scoping, composite FKs, hostile-ID tests |
| R-5 | Worker hosting (serverless cannot host long-running queues) | Medium | Decide between DB-backed scheduler vs persistent worker once hosting is chosen |
| R-6 | Timezone / DST scheduling bugs | Medium | Store UTC instant + preserve IANA timezone; write DST boundary tests |

### Decision Log (Resolved vs Open)
| ID | Decision | Status | Outcome |
|---|---|---|---|
| D-1 | Auth.js session strategy | **Resolved** | Credentials provider + JWT sessions (7-day `maxAge`), DB user/membership re-checked server-side |
| D-2 | Database & ORM | **Resolved** | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`) |
| D-3 | Role model & Approver | **Resolved** | 4 stored roles (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`); `Approver` = `post:approve` capability (`OWNER`/`ADMIN`) |
| D-4 | PostgreSQL RLS | **Resolved** | Deferred as optional post-MVP hardening; app-level scoping + composite FKs for MVP |
| D-5 | Hosting target & queue runtime | **Open** | Local Docker Compose now; pick DB-backed scheduler vs persistent worker (Redis/BullMQ) once deployment host is confirmed |
| D-6 | Package manager / repo shape | **Resolved** | Single-package modular monolith using `npm` |
| D-7 | Test framework | **Resolved** | Vitest 5 (Playwright optional later) |
| D-8 | Live platform target | **Open** | Optional single live adapter only after proof of access; Demo Mode guarantees MVP |
| D-9 | Email provider (deferred features) | **Deferred** | Needed only if email verification, password reset, or email notifications are added later |
| D-10 | Tenancy model | **Resolved** | Multi-organization (`Organization` + `OrganizationMember`); one user may belong to multiple organizations |
