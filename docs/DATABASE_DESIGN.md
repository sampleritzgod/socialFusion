# SocialFusion — Database Design

**Status:** Aligned to local `main` (29 Dec 2026) · **Production & Preview DB:** Vercel Marketplace Prisma Postgres (`prisma-postgres-byzantine-cable`; Preview configured for isolated branch DBs; live Preview runtime connection not yet independently tested) · **Legacy/local dev DB:** Neon / local PostgreSQL · **Integration test DB:** isolated local Docker PostgreSQL (`socialfusion_test`) · **ORM:** Prisma 7.10.1 (`@prisma/adapter-pg`).
**Source of truth:** [prisma/schema.prisma](../prisma/schema.prisma) and 8 committed migrations:
1. [20261207000000_init](../prisma/migrations/20261207000000_init/migration.sql)
2. [20261221000000_enforce_media_post_same_org](../prisma/migrations/20261221000000_enforce_media_post_same_org/migration.sql)
3. [20261223000000_add_auth_accounts_oauth_state_and_account_metadata](../prisma/migrations/20261223000000_add_auth_accounts_oauth_state_and_account_metadata/migration.sql)
4. [20261223010000_add_post_planned_for](../prisma/migrations/20261223010000_add_post_planned_for/migration.sql)
5. [20261224010000_stage_f1_facebook_publishing](../prisma/migrations/20261224010000_stage_f1_facebook_publishing/migration.sql)
6. [20261226010000_stage_3_ai_content_intelligence](../prisma/migrations/20261226010000_stage_3_ai_content_intelligence/migration.sql)
7. [20261227010000_stage_4_media_adaptation](../prisma/migrations/20261227010000_stage_4_media_adaptation/migration.sql)
8. [20261227020000_stage_5_publishing_engine_hardening](../prisma/migrations/20261227020000_stage_5_publishing_engine_hardening/migration.sql)

- **Production (`prisma-postgres-byzantine-cable`, 29 Dec 2026):** a newly generated additional Prisma Console Direct URL successfully connected and all 8 committed migrations were applied on **December 29, 2026** using that direct connection (migrated schema only; no application data was transferred from Neon). A newly generated additional Prisma Console Pooled URL successfully connected using a PostgreSQL client. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets).
- **Preview:** configured for isolated Preview databases under the `SOCIALFUSION_PRODUCTION_*` variable names and must **never** fall back to Production database credentials. A live Preview runtime connection has not yet been independently tested.
- **Legacy/local development (Neon):** Neon (`neondb`) remains only as a legacy/local development configuration (verified separately via `npx prisma migrate status` using `DATABASE_URL_UNPOOLED`).

## 1. Current Implemented Schema (`prisma/schema.prisma`)

### Entity Relationship Diagram (16 Implemented Models)
```mermaid
erDiagram
  User ||--o{ OrganizationMember : joins
  User ||--o{ AuthAccount : links
  User ||--o{ OAuthState : initiates
  Organization ||--o{ OrganizationMember : contains
  Organization ||--o{ OAuthState : scopes
  Organization ||--o{ SocialAccount : owns
  Organization ||--o{ Post : owns
  Organization ||--o{ PostTarget : owns
  Organization ||--o{ PublishAttempt : owns
  Organization ||--o{ Media : owns
  Organization ||--o{ Approval : owns
  Organization ||--o{ AnalyticsSnapshot : owns
  User ||--o{ Post : authors
  User ||--o{ Media : uploads
  User ||--o{ SocialAccount : connects
  User ||--o{ Approval : "requests / reviews"
  Post ||--o{ PostTarget : targets
  SocialAccount ||--o{ PostTarget : receives
  Post ||--o{ PublishAttempt : tracks
  PostTarget ||--o{ PublishAttempt : records
  Post ||--o{ Approval : reviewed
  Post }o--o{ Media : "_MediaToPost"
  SocialAccount ||--o{ AnalyticsSnapshot : measures
```

### Enums (12 Implemented)
| Enum | Values |
|---|---|
| `OrgRole` | `OWNER`, `ADMIN`, `EDITOR`, `VIEWER` (`Approver` is the `post:approve` capability on `OWNER`/`ADMIN`) |
| `Platform` | `YOUTUBE`, `INSTAGRAM`, `FACEBOOK`, `LINKEDIN`, `X` |
| `ConnectionMode` | `LIVE`, `DEMO` |
| `SocialAccountStatus` | `ACTIVE`, `REAUTH_REQUIRED`, `REVOKED`, `DISABLED` |
| `PostStatus` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `SCHEDULED`, `PUBLISHING`, `PUBLISHED`, `PARTIALLY_FAILED`, `FAILED`, `CANCELLED` |
| `PostTargetStatus` | `QUEUED`, `PUBLISHING`, `PUBLISHED`, `DEMO_PUBLISHED`, `FAILED`, `CANCELLED` |
| `MediaType` | `IMAGE`, `VIDEO` |
| `ApprovalDecision` | `PENDING`, `APPROVED`, `REJECTED` |
| `PublishAttemptStatus` | `CLAIMED`, `SUCCEEDED`, `FAILED`, `UNCERTAIN` |
| `PublishRetryClass` | `NONE`, `TRANSIENT`, `RATE_LIMITED`, `AUTH_REQUIRED`, `PERMANENT`, `UNCERTAIN` |
| `PublishIdempotencyStatus` | `IN_PROGRESS`, `COMPLETED` |
| `AiRequestStatus` | `RESERVED`, `SUCCEEDED`, `FAILED` |

### Models (16 Implemented + Implicit Join Table `_MediaToPost`)
IDs use `cuid()` strings (`TEXT`). Timestamps use `TIMESTAMP(3)` (UTC).

1. **`User`** — `id`, `email` (`@unique`, normalized lowercase), `name?`, `image?`, `passwordHash?` (`bcryptjs` cost 12), `emailVerified?`, `createdAt`, `updatedAt`.
2. **`AuthAccount`** — `id`, `userId`, `provider`, `providerAccountId`, `email?`, `createdAt`, `updatedAt`. Unique `(provider, providerAccountId)` and `(userId, provider)`.
3. **`OAuthState`** — `id`, `stateHash` (`@unique`, SHA-256), `provider`, `organizationId`, `userId`, `intent` (`connect`, `reconnect`, `publish_upgrade`, `fb_select`), `codeVerifier?` (PKCE), `returnTo`, `pendingPayloadEnc?` (AES-256-GCM), `expiresAt`, `consumedAt?`, `createdAt`.
4. **`Organization`** — `id`, `name`, `slug` (`@unique`), `createdAt`, `updatedAt`.
5. **`OrganizationMember`** — `id`, `organizationId`, `userId`, `role` (`OrgRole`, default `EDITOR`), `createdAt`. Unique `(organizationId, userId)`.
6. **`SocialAccount`** — `id`, `organizationId`, `platform`, `mode` (`LIVE` | `DEMO`, default `LIVE`), `platformAccountId`, `handle?`, `displayName`, `avatarUrl?`, `accountType?`, `status`, `scopes` (`String[]`), `pageTasks` (`String[]`, default `[]`, added in Stage F1 for Meta Page `CREATE_CONTENT` checks), `connectedById?`, `accessTokenEnc?`, `refreshTokenEnc?`, `tokenExpiresAt?`, `encryptionKeyVersion?`, `lastVerifiedAt?`, `lastError?`, `createdAt`, `updatedAt`.
   - Unique `(organizationId, platform, platformAccountId)` and `(organizationId, id)`.
   - Encrypted token columns are never returned to clients. Historical `DEMO` rows are excluded from `LIVE` account views/counts.
7. **`Post`** — `id`, `organizationId`, `authorId`, `title?`, `content`, `status` (`PostStatus`, default `DRAFT`), `plannedFor?` (editorial UTC planning date, added in `20261223010000`), `scheduledAt?` (UTC; reserved for future scheduler), `createdAt`, `updatedAt`.
   - Unique `(organizationId, id)`; indexes `(organizationId, status, scheduledAt)`, `(organizationId, scheduledAt)`, `(organizationId, plannedFor)`.
8. **`PostTarget`** — `id`, `organizationId`, `postId`, `socialAccountId`, `contentOverride?`, `status` (`PostTargetStatus`, default `QUEUED`), `platformPostId?`, `platformPostUrl?`, `publishedAt?`, `errorMessage?`, `attemptCount` (`Int`, default `0`), `createdAt`, `updatedAt`.
   - Composite FKs: `(organizationId, postId) → Post(organizationId, id)` (`ON DELETE CASCADE`) and `(organizationId, socialAccountId) → SocialAccount(organizationId, id)` (`ON DELETE RESTRICT`).
   - Unique `(postId, socialAccountId)` and **`(organizationId, id)`** (added in Stage F1 for `PublishAttempt` composite FK).
9. **`PublishAttempt`** *(added in `20261224010000_stage_f1_facebook_publishing`, extended in `20261227020000_stage_5_publishing_engine_hardening`)* — `id`, `organizationId`, `postId`, `postTargetId`, `attemptNumber`, `idempotencyKey` (`@unique`), `requestIdempotencyKey?`, `status` (`PublishAttemptStatus`, default `CLAIMED`), `retryClass` (`PublishRetryClass`, default `NONE`), `providerErrorCode?`, `errorMessage?`, `platformPostId?`, `platformPostUrl?`, `responseMeta` (`Json?`), `dispatchedAt?` (fencing timestamp set strictly before provider HTTP call), `leaseExpiresAt?` (claim expiry for stale claim recovery), `startedAt`, `finishedAt?`.
   - Organization-scoped FKs: `organizationId → Organization(id)`, `(organizationId, postId) → Post(organizationId, id)`, `(organizationId, postTargetId) → PostTarget(organizationId, id)` (`ON DELETE CASCADE`).
   - Unique `(postTargetId, attemptNumber)` and `idempotencyKey`; indexes `(organizationId, postId)`, `(organizationId, postTargetId, startedAt)`, `(organizationId, status, leaseExpiresAt)`, `(organizationId, requestIdempotencyKey)`.
16. **`PublishIdempotencyRecord`** *(added in `20261227020000_stage_5_publishing_engine_hardening`)* — `id`, `organizationId`, `postId`, `idempotencyKey`, `payloadHash` (SHA-256 of canonical post/media/targets payload), `status` (`PublishIdempotencyStatus`: `IN_PROGRESS` | `COMPLETED`), `createdAt`, `updatedAt`, `completedAt?`.
    - Unique `(organizationId, idempotencyKey)`; composite FK `(organizationId, postId) → Post(organizationId, id)` (`ON DELETE CASCADE`); index `(organizationId, postId)`.
10. **`Media`** — `id`, `organizationId`, `uploadedById?`, `sourceMediaId?` (self-FK `ON DELETE SET NULL`, added in Stage 4), `aspectPreset?` (`original`..`wide`, added in Stage 4), `publicId` (`@unique`), `url`, `type` (`MediaType`), `mimeType`, `bytes`, `width?`, `height?`, `durationSec?`, `name`, `tags` (`String[]`), `createdAt`.
    - Unique `(organizationId, id)`; index `(organizationId, sourceMediaId)`.
    - Guarded by PostgreSQL triggers `enforce_media_post_same_org_trigger` (on `_MediaToPost`) and `enforce_media_source_same_org_trigger` (on `Media`, blocking self-references and cross-org `sourceMediaId`).
11. **`Approval`** — `id`, `organizationId`, `postId`, `requestedById`, `reviewerId?`, `decision` (`ApprovalDecision`, default `PENDING`), `comment?`, `decidedAt?`, `createdAt`.
    - Composite FK `(organizationId, postId) → Post(organizationId, id)` (`ON DELETE CASCADE`).
12. **`AnalyticsSnapshot`** — `id`, `organizationId`, `socialAccountId`, `date` (`@db.Date`, UTC), `followers?`, `impressions?`, `engagements?`, `clicks?`, `metrics` (`Json?`), `createdAt`.
    - Composite FK `(organizationId, socialAccountId) → SocialAccount(organizationId, id)` (`ON DELETE CASCADE`). No live ingestion pipeline yet.
13. **`BrandVoice`** *(added in `20261226010000_stage_3_ai_content_intelligence`)* — `id`, `organizationId` (`@unique`), `businessDescription?`, `industry?`, `targetAudience?`, `preferredTone?`, `preferredLanguage` (default `"English"`), `defaultCallToAction?`, `preferredKeywords` (`String[]`), `avoidWords` (`String[]`), `updatedById?`, `createdAt`, `updatedAt`. Unique `(organizationId, id)`.
14. **`AiDailyQuota`** *(added in `20261226010000_stage_3_ai_content_intelligence`)* — `id`, `organizationId`, `usageDate` (UTC `YYYY-MM-DD`), `requestCount` (default `0`), `createdAt`, `updatedAt`. Unique `(organizationId, usageDate)`; index `(usageDate)`.
15. **`AiUsageLog`** *(added in `20261226010000_stage_3_ai_content_intelligence`)* — metadata-only log (`id`, `organizationId`, `userId`, `provider`, `model`, `usageDate`, `status`, `inputTokens?`, `outputTokens?`, `errorCode?`, `createdAt`, `finishedAt?`). Never stores prompts or AI response text. Indexes `(organizationId, usageDate)`, `(organizationId, createdAt)`, `(userId)`.

### Schema & Migration Agreement Check (29 Dec 2026)
- `prisma/schema.prisma` matches `20261224010000_stage_f1_facebook_publishing/migration.sql`, `20261226010000_stage_3_ai_content_intelligence/migration.sql`, `20261227010000_stage_4_media_adaptation/migration.sql`, and `20261227020000_stage_5_publishing_engine_hardening/migration.sql`.
- **Production (`prisma-postgres-byzantine-cable`):** All 8 committed migrations were successfully applied on **December 29, 2026** using a newly generated additional Prisma Console Direct URL (migrated schema only — no application data was transferred from Neon), and a newly generated additional Prisma Console Pooled URL successfully connected using a PostgreSQL client. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets).
- **Routing & isolation (`src/lib/db-config.ts`):** In **Production (`VERCEL_ENV=production`)**, runtime prefers an explicit `DATABASE_URL_POOLED` override (validated pooled; fails closed if invalid) and falls back to `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` only when absent; Prisma CLI migrations prefer an explicit `DATABASE_URL_UNPOOLED` override (validated direct, non-pooled; fails closed if invalid) and fall back to `SOCIALFUSION_PRODUCTION_DATABASE_URL` (then `SOCIALFUSION_PRODUCTION_POSTGRES_URL`) only when absent. `SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL` (`prisma+postgres://` Accelerate) is unused and rejected. **Preview (`VERCEL_ENV=preview`)** ignores `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED`, strictly uses its isolated Preview `SOCIALFUSION_PRODUCTION_*` variables, and never falls back to Production credentials (live Preview runtime connection not yet independently tested). Local development resolution is preserved.
- **Legacy/local dev (Neon):** A separate read-only `npx prisma migrate status` against the legacy/local Neon dev target (`DATABASE_URL_UNPOOLED`) also reported 8 migrations found and up to date. Neon is not the Production database.

## 2. Planned Future Schema Additions (Not Implemented Yet)
| Planned Addition | Purpose | Target Phase |
|---|---|---|
| `Post.scheduledTz` | Preserve user-facing IANA timezone alongside UTC `scheduledAt` | Stage F2 — Automatic Scheduling |
| `Post.version` / `Approval.postVersion` | Explicit optimistic concurrency version tracking | Optional hardening |
| `AuditLog` model | Append-only record of sensitive workspace events | Supporting MVP |
| `Notification` model | In-app alerts for approval requests and publish outcomes | Supporting MVP |
| `Invitation` model | Expiring workspace invite tokens | Deferred |

## 3. Multi-Tenant Data Isolation Strategy
1. **Request layer:** `src/lib/dal.ts` resolves session, revalidates `User` in PostgreSQL, loads `OrganizationMember`, treats `sf_active_org` as an untrusted hint, and enforces `src/lib/permissions.ts`.
2. **Schema layer:** Composite FKs enforce same-organization ownership for `PostTarget → Post`, `PostTarget → SocialAccount`, `Approval → Post`, `PublishAttempt → Post`, `PublishAttempt → PostTarget`, and `AnalyticsSnapshot → SocialAccount`. `_MediaToPost` is guarded by `enforce_media_post_same_org_trigger`.
3. **Service/query layer:** `src/lib/tenant.ts` scopes all queries/writes by verified `organizationId`.
4. **Hygiene:** Disconnecting a social account or receiving Meta error `190` clears encrypted token columns immediately. Failed/uncertain `PublishAttempt` rows never store raw access tokens.
