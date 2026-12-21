# SocialFusion — Database Design

**Status:** Aligned v0.2 (21 Dec 2026) · **Database:** PostgreSQL 16 · **ORM:** Prisma 7.10.1 (`@prisma/adapter-pg`).  
**Source of truth:** [prisma/schema.prisma](../prisma/schema.prisma) and [prisma/migrations/20261207000000_init/migration.sql](../prisma/migrations/20261207000000_init/migration.sql) (applied and verified on local PostgreSQL 16).

This document explicitly separates **currently implemented models** from **planned future additions**.

## 1. Current Implemented Schema (`prisma/schema.prisma` on `main`)

### Entity Relationship Diagram (Implemented Models Only)
```mermaid
erDiagram
  User ||--o{ OrganizationMember : joins
  Organization ||--o{ OrganizationMember : contains
  Organization ||--o{ SocialAccount : owns
  Organization ||--o{ Post : owns
  Organization ||--o{ PostTarget : owns
  Organization ||--o{ Media : owns
  Organization ||--o{ Approval : owns
  Organization ||--o{ AnalyticsSnapshot : owns
  User ||--o{ Post : authors
  User ||--o{ Media : uploads
  User ||--o{ SocialAccount : connects
  User ||--o{ Approval : "requests / reviews"
  Post ||--o{ PostTarget : "targets"
  SocialAccount ||--o{ PostTarget : receives
  Post ||--o{ Approval : reviewed
  Post }o--o{ Media : "_MediaToPost"
  SocialAccount ||--o{ AnalyticsSnapshot : measures
```

### Enums (8 Implemented)
| Enum | Values |
|---|---|
| `OrgRole` | `OWNER`, `ADMIN`, `EDITOR`, `VIEWER` (`Approver` is the `post:approve` capability on `OWNER`/`ADMIN`, not an enum value) |
| `Platform` | `YOUTUBE`, `INSTAGRAM`, `FACEBOOK`, `LINKEDIN`, `X` |
| `ConnectionMode` | `LIVE`, `DEMO` |
| `SocialAccountStatus` | `ACTIVE`, `REAUTH_REQUIRED`, `REVOKED`, `DISABLED` |
| `PostStatus` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `SCHEDULED`, `PUBLISHING`, `PUBLISHED`, `PARTIALLY_FAILED`, `FAILED`, `CANCELLED` |
| `PostTargetStatus` | `QUEUED`, `PUBLISHING`, `PUBLISHED`, `DEMO_PUBLISHED`, `FAILED`, `CANCELLED` |
| `MediaType` | `IMAGE`, `VIDEO` |
| `ApprovalDecision` | `PENDING`, `APPROVED`, `REJECTED` |

### Models (9 Implemented + Implicit Join Table)
IDs use `cuid()` strings (`TEXT`). Timestamps use `TIMESTAMP(3)` (UTC).

1. **`User`** — `id`, `email` (`String @unique`, trimmed & lowercased in Zod/service — **not** `citext`), `name?`, `image?`, `passwordHash?` (**`bcryptjs` cost 12**, not `argon2id`), `emailVerified?`, `createdAt`, `updatedAt`.
2. **`Organization`** — `id`, `name`, `slug` (`@unique`), `createdAt`, `updatedAt`.
3. **`OrganizationMember`** — `id`, `organizationId`, `userId`, `role` (`OrgRole`, default `EDITOR`), `createdAt`. Unique `(organizationId, userId)`; index `(userId)`.
4. **`SocialAccount`** — `id`, `organizationId`, `platform` (`Platform`), `mode` (`ConnectionMode`, default `LIVE`), `platformAccountId`, `handle?`, `displayName`, `avatarUrl?`, `status` (`SocialAccountStatus`, default `ACTIVE`), `scopes` (`String[]`), `connectedById?`, `accessTokenEnc?` (`String?`), `refreshTokenEnc?` (`String?`), `tokenExpiresAt?`, `encryptionKeyVersion?` (`Int?`), `lastError?`, `createdAt`, `updatedAt`.
   - Unique `(organizationId, platform, platformAccountId)` and `(organizationId, id)`; index `(organizationId, status)`.
   - Encrypted token columns are placeholders reserved for future live OAuth (always `null` for `DEMO` accounts and never serialized to clients).
5. **`Post`** — `id`, `organizationId`, `authorId`, `title?`, `content`, `status` (`PostStatus`, default `DRAFT`), `scheduledAt?` (UTC), `createdAt`, `updatedAt`.
   - Unique `(organizationId, id)`; indexes `(organizationId, status, scheduledAt)` and `(organizationId, scheduledAt)`.
6. **`PostTarget`** — `id`, `organizationId`, `postId`, `socialAccountId`, `contentOverride?`, `status` (`PostTargetStatus`, default `QUEUED`), `platformPostId?` (stays `null` for `DEMO_PUBLISHED`), `platformPostUrl?` (stays `null` for `DEMO_PUBLISHED`), `publishedAt?`, `errorMessage?`, `attemptCount` (`Int`, default `0`), `createdAt`, `updatedAt`.
   - Composite FKs: `(organizationId, postId) → Post(organizationId, id)` (`ON DELETE CASCADE`) and `(organizationId, socialAccountId) → SocialAccount(organizationId, id)` (`ON DELETE RESTRICT`).
   - Unique `(postId, socialAccountId)`; indexes `(organizationId, status)` and `(socialAccountId)`.
7. **`Media`** — `id`, `organizationId`, `uploadedById?`, `publicId` (`@unique`), `url`, `type` (`MediaType`), `mimeType`, `bytes` (`Int`), `width?`, `height?`, `durationSec?`, `name`, `tags` (`String[]`), `createdAt`.
   - Index `(organizationId, createdAt)`.
   - **Implicit join table `_MediaToPost`:** columns `A` (`Media.id`), `B` (`Post.id`). Note: on `main`, `_MediaToPost` has single-column FKs only and does not yet enforce same-organization linkage at the DB level.
8. **`Approval`** — `id`, `organizationId`, `postId`, `requestedById`, `reviewerId?`, `decision` (`ApprovalDecision`, default `PENDING`), `comment?`, `decidedAt?`, `createdAt`.
   - Composite FK: `(organizationId, postId) → Post(organizationId, id)` (`ON DELETE CASCADE`).
   - Indexes `(organizationId, decision)` and `(postId)`.
9. **`AnalyticsSnapshot`** — `id`, `organizationId`, `socialAccountId`, `date` (`@db.Date`, UTC), `followers?`, `impressions?`, `engagements?`, `clicks?`, `metrics` (`Json?`), `createdAt`.
   - Composite FK: `(organizationId, socialAccountId) → SocialAccount(organizationId, id)` (`ON DELETE CASCADE`).
   - Unique `(socialAccountId, date)`; index `(organizationId, date)`.

### Verified Database Objects (Step 1 Evidence, 21 Dec 2026)
- **Tables (11):** 9 model tables + `_MediaToPost` + `_prisma_migrations` (`20261207000000_init`).
- **Enums:** 8.
- **Indexes:** 31 (11 primary keys + 20 unique/non-unique indexes).
- **Foreign keys:** 19 (including the 4 composite tenant-isolation FKs above).

## 2. Planned Future Schema Additions (Not Implemented Yet)
Add these **only** via additive Prisma migrations when their respective MVP or stretch phase begins:

| Planned Addition | Purpose | Target Phase |
|---|---|---|
| `PublishAttempt` model | Per-target execution history (`attemptNo`, `outcome`, sanitized response/error code, duration) | MVP — Scheduling & `DemoAdapter` |
| `Post.scheduledTz` (or IANA timezone column) | Preserve user-facing IANA timezone alongside UTC `scheduledAt` | MVP — Scheduling |
| `PostTarget.idempotencyKey`, `demoPayload?`, `nextRetryAt?` / `lockedAt?` | Idempotent execution, safe atomic claims, recorded demo payload | MVP — Scheduling & `DemoAdapter` |
| `Post.version` & `Approval.postVersion` | Optimistic locking & explicit approval invalidation on material edits | MVP — Approval workflow |
| `AuditLog` model | Append-only record of sensitive actions (approvals, role changes, account actions) | Supporting MVP / Should |
| `Notification` model | In-app alerts for approval requests and publish failures | Supporting MVP / Should |
| `_MediaToPost` same-org enforcement + `Media @@unique([organizationId, id])` | Prevent cross-organization media attachment at the DB level | Tenant isolation hardening |
| `OAuthState` model | Short-lived, single-use CSRF/PKCE state for live OAuth | Conditional — Live OAuth only |
| `Invitation` model | Expiring invite tokens | Deferred — Invitations |
| Auth.js `Account`, `Session`, `VerificationToken` | Needed only for Google sign-in, email verification, or password recovery | Deferred |

> **Design rule:** Keep existing model names (`Organization`, `OrganizationMember`, `Media`, `AnalyticsSnapshot`). Do not introduce duplicate `Workspace`, `Membership`, or `MediaAsset` tables.

## 3. Multi-Tenant Data Isolation Strategy
Model: **shared PostgreSQL database, shared schema, `organizationId` discriminator**.

1. **Request layer (implemented):** `src/lib/dal.ts` resolves the Auth.js session, revalidates `User` in PostgreSQL, loads `OrganizationMember` rows, treats `sf_active_org` as an untrusted preference, and enforces `src/lib/permissions.ts`.
2. **Schema layer (mostly implemented):** Composite FKs enforce same-organization ownership for `PostTarget → Post`, `PostTarget → SocialAccount`, `Approval → Post`, and `AnalyticsSnapshot → SocialAccount`. `_MediaToPost` cross-org enforcement is a known gap to close via an additive migration.
3. **Service/query layer (required for all upcoming modules):** Always scope queries and mutations with verified `organizationId` (`findFirst({ where: { id, organizationId } })`, never bare `findUnique({ where: { id } })`), verify referenced IDs belong to the same organization, and enforce membership for user-reference columns (`authorId`, `uploadedById`, `requestedById`, `reviewerId`, `connectedById`).
4. **Verification (pending on `main`):** Hostile-ID cross-tenant integration test suite covering read, update, delete, target attachment, media attachment, approvals, and removed members.
5. **PostgreSQL RLS:** Deferred as optional post-MVP hardening.

## 4. Data Hygiene & Privacy Notes
- Store only sanitized provider responses once live adapters exist; never log or persist raw secrets/passwords.
- Disconnecting a live social account (planned) must clear encrypted token columns immediately.
- `DEMO` accounts must always keep token columns `null` and `DEMO_PUBLISHED` targets must keep `platformPostId`/`platformPostUrl` `null`.
- Account deletion / Meta data-deletion callbacks are **planned** before any public or Meta live integration.
