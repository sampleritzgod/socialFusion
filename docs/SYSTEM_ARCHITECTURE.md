# SocialFusion — System Architecture

Status: Draft v0.1 · Style: **modular monolith** (one Next.js app + one worker process, shared codebase). No microservices.

## 1. High-Level Architecture

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| W[Next.js App<br/>UI + Route Handlers]
  W --> PG[(PostgreSQL)]
  W --> R[(Redis)]
  W -->|signed upload params| CL[Cloudinary]
  U -->|direct upload| CL
  R --> WK[Worker process<br/>BullMQ consumers]
  WK --> PG
  WK --> AD{Platform Adapters}
  AD --> YT[YouTube API]
  AD --> META[Meta Graph API<br/>FB + IG]
  AD --> LI[LinkedIn API]
  AD --> X[X API]
  AD --> DEMO[DemoAdapter]
  W -. OAuth redirect .-> YT & META & LI & X
```

Two deployable processes from one repo:
1. **web** — `next start` (UI, REST API, OAuth callbacks).
2. **worker** — `tsx src/worker/index.ts` (BullMQ workers + repeatable schedulers).

Both import the same `src/server/*` modules (services, adapters, db). Cron-like work uses BullMQ repeatable jobs — no separate scheduler.

## 2. Proposed Technology Decisions
| Concern | Choice | Notes |
|---|---|---|
| Framework | Next.js App Router, TypeScript strict | Server Components for reads; Route Handlers for REST API |
| UI | Tailwind + shadcn/ui, Recharts | |
| DB | PostgreSQL + Prisma | Proposal said MongoDB; relational fits multi-tenancy, FK integrity and reporting (**decision to confirm**) |
| Auth | Auth.js (database sessions, Credentials + Google) | See risk R-6 |
| Queue | Redis + BullMQ | Delayed jobs, retries, rate limiters |
| Media | Cloudinary (signed direct uploads) | |
| Validation | Zod (shared by UI forms and API) | |
| Logging | pino | |
| Tests | Vitest (unit/integration), Playwright (E2E), MSW for platform mocking | |
| Tooling | pnpm, ESLint, Prettier, Husky + lint-staged, GitHub Actions, Docker Compose (dev) | |

## 3. Proposed Folder Structure
```
Major-Project/
├─ docs/
├─ prisma/
│  ├─ schema.prisma
│  ├─ migrations/
│  └─ seed.ts
├─ src/
│  ├─ app/                         # Next.js App Router
│  │  ├─ (marketing)/              # landing, pricing, privacy, terms
│  │  ├─ (auth)/                   # login, register, verify, reset, accept-invite
│  │  ├─ (app)/w/[workspaceSlug]/  # authenticated, tenant-scoped UI
│  │  │  ├─ dashboard/ calendar/ posts/ composer/ media/
│  │  │  ├─ accounts/ analytics/ team/ settings/ notifications/
│  │  └─ api/
│  │     ├─ auth/[...nextauth]/
│  │     ├─ v1/                    # REST API (see API_DESIGN.md)
│  │     └─ oauth/[platform]/{start,callback}/
│  ├─ components/
│  │  ├─ ui/                       # shadcn/ui primitives
│  │  └─ features/                 # composer, calendar, accounts, ...
│  ├─ server/                      # NEVER imported from client components
│  │  ├─ modules/
│  │  │  ├─ auth/  workspaces/  members/  invitations/
│  │  │  ├─ social-accounts/  posts/  approvals/  media/
│  │  │  ├─ analytics/  notifications/  audit/
│  │  │  └─ <module>/{service.ts, repo.ts, schema.ts, policy.ts}
│  │  ├─ platforms/                # integration layer (§7)
│  │  │  ├─ types.ts  registry.ts  errors.ts  rate-limits.ts
│  │  │  └─ youtube/ linkedin/ meta/ x/ demo/
│  │  ├─ queue/                    # queue defs, job payload schemas, producers
│  │  ├─ security/                 # crypto.ts, rbac.ts, csrf, rate-limit
│  │  ├─ db/                       # prisma client, tenant-scoped helpers
│  │  ├─ http/                     # route wrapper, error mapper, pagination
│  │  └─ config/env.ts             # Zod-validated env
│  ├─ worker/
│  │  ├─ index.ts
│  │  └─ processors/ publish-post, refresh-token, sync-analytics, sweep-due-posts, cleanup
│  ├─ lib/                         # client-safe utils, shared Zod schemas, constants
│  └─ hooks/
├─ tests/{unit,integration,e2e,fixtures}/
├─ docker-compose.yml
├─ .env.example
└─ .github/workflows/ci.yml
```
Enforced with ESLint `no-restricted-imports`: `src/components` and `src/app/**/page|layout client` cannot import `src/server/**`.

## 4. Frontend Architecture
- **Rendering:** Server Components fetch data via module services directly (no HTTP hop); Client Components only for interactivity (composer, calendar DnD, charts).
- **Mutations:** REST route handlers (`/api/v1`) are the public contract (also testable with Playwright/API tests). Client uses TanStack Query for caching/optimistic updates.
- **State:** server state in TanStack Query; local UI state via React state; composer draft state via `react-hook-form` + Zod.
- **Tenant routing:** `/w/[workspaceSlug]/...`; layout resolves workspace + membership once and passes role via context for UI gating (UI gating is cosmetic; server always enforces).
- **Design system:** shadcn/ui, light/dark, responsive, accessible components.
- **Secrets:** only `NEXT_PUBLIC_*` vars reach the client; env module separates `serverEnv` vs `clientEnv`. OAuth client secrets, encryption keys never in client bundles.
- **Upload flow:** client asks `/api/v1/media/upload-signature`, uploads directly to Cloudinary, then registers the asset (server verifies via Cloudinary Admin API/webhook before trusting).

## 5. Backend Architecture
Layered per module: **Route handler → (auth/tenant/RBAC guard) → Zod validation → service → repo (Prisma) / adapters / queue**.

- **Route wrapper** `withApi({ auth, permission, schema })` performs: session lookup → workspace membership lookup → `can(role, permission)` → body/query parse → standard error envelope → request-id logging.
- **Policies:** `rbac.ts` holds the permission matrix (single source of truth, unit-tested).
- **Services** contain business rules (state machine for posts, approval rules, quota checks). Services accept a `Ctx { userId, workspaceId, role }` and never trust IDs from the client without scoping by `workspaceId`.
- **Errors:** typed `AppError(code, httpStatus, details)`; mapped to RFC 7807-style JSON.
- **Rate limiting:** Redis sliding-window on auth, invite, publish-now, OAuth start.
- **Security headers:** CSP, HSTS, X-Content-Type-Options, frame-ancestors via `next.config`/middleware.
- **Token encryption:** AES-256-GCM envelope: per-record random 12-byte IV, `keyVersion` stored, master key(s) from env (`TOKEN_ENC_KEYS` JSON map) enabling rotation; AAD = `socialAccountId`. Decrypt only inside worker/adapters; selects exclude token columns by default (Prisma `omit`).

## 6. Database Architecture (summary; details in DATABASE_DESIGN.md)
- Single PostgreSQL database, shared schema, `workspaceId` on every tenant-owned table.
- Defense in depth: (1) scoped repo helpers, (2) composite FKs including `workspaceId`, (3) optional Postgres RLS as hardening (post-MVP, see decision D-4), (4) cross-tenant integration tests.
- Prisma migrations in CI; seed script for demo data.

## 7. Social Platform Integration Architecture

### 7.1 Adapter interface
```ts
interface PlatformAdapter {
  platform: Platform;
  capabilities: { text: boolean; images: number; video: boolean; carousel: boolean;
                  maxTextLength: number; nativeScheduling: boolean };
  buildAuthUrl(state: string, pkce?: Pkce): string;
  exchangeCode(code: string, pkce?: string): Promise<TokenSet & AccountProfile[]>;
  refreshToken(acct: DecryptedAccount): Promise<TokenSet>;
  revoke(acct: DecryptedAccount): Promise<void>;
  validate(draft: PlatformDraft): ValidationIssue[];       // pure, used by UI & server
  publish(acct: DecryptedAccount, draft: PlatformDraft, idempotencyKey: string): Promise<PublishResult>;
  fetchMetrics?(acct: DecryptedAccount, refs: string[]): Promise<Metrics[]>;
}
```
`registry.ts` returns the adapter by `(platform, account.mode)`: `mode=DEMO` always resolves to `DemoAdapter`. Real adapters never fall back silently to demo.

### 7.2 Error taxonomy (drives retry behavior)
`TRANSIENT` (network, 5xx → retry w/ backoff) · `RATE_LIMITED` (honor `Retry-After`, delay job) · `QUOTA_EXCEEDED` (fail, "retry after reset") · `AUTH_EXPIRED` (try refresh once, else mark REAUTH_REQUIRED) · `PERMISSION_DENIED` / `CONTENT_REJECTED` / `INVALID_MEDIA` (permanent fail, show message) · `UNKNOWN`.

### 7.3 OAuth flow
1. `GET /api/oauth/:platform/start` (needs `accounts:connect`) → creates `OAuthState` row (random state, userId, workspaceId, PKCE verifier, expiry 10 min) → redirect.
2. Provider redirects to `/api/oauth/:platform/callback` → state looked up & consumed (single use), verified against session user → code exchanged server-side → profile(s) fetched (e.g. list of FB Pages, IG business accounts) → user picks accounts to connect (when multiple) → tokens encrypted and upserted by `(workspaceId, platform, externalId)`.
3. Redirect URI allow-list per environment; secrets only in server env.

### 7.4 Demo Mode
- `SocialAccount.mode = DEMO` (chosen at connect time via "Connect demo account"; only if `DEMO_MODE_ALLOWED=true`).
- `DemoAdapter.publish` validates like the real adapter, writes the request payload to `PostTarget.demoPayload`, returns `{ status: 'DEMO_PUBLISHED', externalId: null, externalUrl: null }`.
- Target status `DEMO_PUBLISHED` is a **distinct** terminal state; UI shows a "Demo" badge, dashboards count it separately, and it can't be confused with `PUBLISHED`.
- Mode is immutable after creation (to switch to live, connect the real account).

## 8. Background Worker Architecture
```mermaid
sequenceDiagram
  participant API
  participant DB
  participant Q as BullMQ
  participant WK as Worker
  participant PL as Platform
  API->>DB: Post→SCHEDULED, targets→QUEUED
  API->>Q: add publish-target {targetId} delay=scheduledAt-now, jobId=targetId
  Q->>WK: job due
  WK->>DB: atomic claim: UPDATE ... SET status=PUBLISHING WHERE id=? AND status=QUEUED
  WK->>PL: publish(idempotencyKey=targetId:attempt-independent)
  PL-->>WK: result / error
  WK->>DB: PUBLISHED(+externalId) | FAILED(+error) | retry
  WK->>DB: recompute Post aggregate status, create Notification
```

**Queues:** `publish` (per-platform concurrency + limiter), `token-refresh`, `analytics-sync`, `maintenance`.

**Reliability rules**
- DB is the source of truth; Redis loss must not lose schedules → **sweeper** (repeatable every minute) re-enqueues `SCHEDULED/QUEUED` targets that are due or whose job is missing (deterministic `jobId = targetId` prevents duplicates).
- Atomic claim prevents two workers publishing the same target; stuck `PUBLISHING` rows older than a timeout are reconciled (check platform for the post when API allows; otherwise mark `NEEDS_REVIEW` — never auto-republish blindly).
- Retries: exponential backoff, max 5 attempts, only for TRANSIENT/RATE_LIMITED.
- `PublishAttempt` rows record every attempt (status, error code, sanitized response, duration).
- Rescheduling/cancel removes the delayed job and updates DB in one service call.
- Token refresh: repeatable job refreshes tokens expiring within 24 h; publish also refreshes lazily.
- Graceful shutdown on SIGTERM; health heartbeat key in Redis.
- Large video uploads: stream from Cloudinary URL to platform with resumable uploads (YouTube); job lock extended while uploading.

## 9. Security Summary
| Threat | Control |
|---|---|
| Token theft from DB | AES-256-GCM, key versions, tokens omitted from default queries |
| Secret leakage | Zod env split, CI secret scan, no secrets in logs |
| CSRF / OAuth CSRF | SameSite cookies + origin check; single-use `state` bound to user+workspace; PKCE |
| IDOR / cross-tenant | Workspace-scoped repos, membership check on every request, tests |
| Privilege escalation | Central permission matrix; owner-only actions; last-owner protection |
| Injection/XSS | Prisma parameterization, Zod, React escaping, CSP |
| Abuse | Rate limits, upload size/type limits, invite expiry |
| Webhook spoofing | Signature verification (Cloudinary, Meta) |

## 10. Technical Risks & Unresolved Decisions

### Risks
| ID | Risk | Likelihood/Impact | Mitigation |
|---|---|---|---|
| R-1 | Meta App Review / Business Verification delays → no live IG/FB for outside users | High / High | Develop with app-role test users in Dev mode; Demo Mode; start review submissions early (needs privacy policy URL, screencasts, deletion callback) |
| R-2 | X posting requires paid tier | Certain / Med | X = Demo-only unless funded; adapter still built against official spec |
| R-3 | YouTube: unverified API projects' uploads locked private; quota costs for uploads high | High / Med | Document; apply for audit if needed; demo with private uploads |
| R-4 | LinkedIn company pages need partner approval | High / Low | Personal profiles only in MVP |
| R-5 | Scope too large for a semester | High / High | Strict MVP cut list; vertical slices; LinkedIn+Demo first |
| R-6 | Auth.js + Credentials provider requires JWT sessions (DB sessions not supported for Credentials) | Med / Med | Decision D-1 |
| R-7 | Duplicate/lost posts on worker crash | Med / High | Idempotency, atomic claim, sweeper, `NEEDS_REVIEW` state |
| R-8 | Hosting: worker needs a long-running process (not Vercel serverless) | High / Med | Render/Railway/Fly for web+worker, or Docker on a VPS; managed Postgres (Neon/Supabase) and Redis (Upstash — verify BullMQ compatibility/command limits) |
| R-9 | Platform API/policy drift (proposal facts may be outdated) | Med / Med | Verify docs at implementation time; capability flags in adapters |
| R-10 | Time zones/DST in scheduling | Med / Med | Store UTC + IANA tz of the author; display in workspace tz |

### Decisions needed from you
| ID | Question | Recommendation |
|---|---|---|
| D-1 | Auth.js sessions: JWT (works with Credentials) vs DB sessions (needs OAuth/email-only login) | Credentials + JWT sessions in httpOnly cookie, membership re-checked from DB per request; add Google login |
| D-2 | MongoDB (proposal) vs PostgreSQL (brief) | PostgreSQL + Prisma |
| D-3 | Roles: 2 (proposal) vs 4 | 4 roles |
| D-4 | Postgres RLS now or later | Later (hardening); app-level scoping + tests in MVP |
| D-5 | Hosting target (needs persistent worker) | Docker Compose locally; Render/Railway for demo |
| D-6 | Package manager / monorepo | Single package, pnpm, no monorepo |
| D-7 | Jest/Cypress in proposal vs Vitest/Playwright in brief | Follow the brief (Vitest/Playwright) — update proposal report |
| D-8 | Which real platforms must be LIVE for the final demo | LinkedIn + YouTube + (FB/IG if dev-mode works); X Demo |
| D-9 | Email provider (invites/verification) | Resend or Nodemailer+Mailtrap in dev |
| D-10 | Single-workspace-per-user (proposal) vs multi-workspace | Multi-workspace (agency use case; small extra cost via membership table) |
