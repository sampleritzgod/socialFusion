# SocialFusion — Database Design

PostgreSQL 15+, Prisma ORM. IDs: `cuid2`/UUIDv7 strings (`id`). All timestamps `timestamptz` (UTC). Soft delete only where noted.

## 1. Entity Relationship Overview
```mermaid
erDiagram
  User ||--o{ Membership : has
  Workspace ||--o{ Membership : has
  Workspace ||--o{ Invitation : issues
  Workspace ||--o{ SocialAccount : owns
  Workspace ||--o{ Post : owns
  Workspace ||--o{ MediaAsset : owns
  Workspace ||--o{ AuditLog : records
  Workspace ||--o{ Notification : sends
  Post ||--o{ PostTarget : "fans out to"
  SocialAccount ||--o{ PostTarget : receives
  PostTarget ||--o{ PublishAttempt : logs
  Post ||--o{ PostMedia : attaches
  MediaAsset ||--o{ PostMedia : "used in"
  Post ||--o{ Approval : reviewed
  PostTarget ||--o{ MetricSnapshot : measured
  SocialAccount ||--o{ AccountMetricSnapshot : measured
  User ||--o{ Post : authors
```

## 2. Entities

### Auth (Auth.js-compatible)
**User** — `id`, `email` (citext, unique), `emailVerifiedAt`, `name`, `image`, `passwordHash` (argon2id; null for OAuth-only), `timezone`, `lastLoginAt`, `createdAt`, `deletedAt?`
**Account** (Auth.js login provider link, *not* a social account) — `id`, `userId`, `provider`, `providerAccountId`, … ; unique `(provider, providerAccountId)`. Rename to `AuthAccount` in Prisma to avoid confusion.
**VerificationToken** — `identifier`, `tokenHash`, `expiresAt`, `purpose` (EMAIL_VERIFY / PASSWORD_RESET); unique `(identifier, tokenHash)`.

### Tenancy
**Workspace** — `id`, `name`, `slug` (unique), `timezone`, `requireApproval` (bool, default true), `createdById`, `createdAt`, `deletedAt?`, `settings` (jsonb, validated).
**Membership** — `id`, `workspaceId`, `userId`, `role` (OWNER|ADMIN|EDITOR|VIEWER), `createdAt`. Unique `(workspaceId, userId)`.
**Invitation** — `id`, `workspaceId`, `email`, `role`, `tokenHash` (unique; raw token only emailed), `invitedById`, `expiresAt`, `acceptedAt?`, `revokedAt?`. Partial unique `(workspaceId, email)` where `acceptedAt IS NULL AND revokedAt IS NULL`.

### Social connections
**SocialAccount** — `id`, `workspaceId`, `platform` (YOUTUBE|INSTAGRAM|FACEBOOK|LINKEDIN|X|TIKTOK), `mode` (LIVE|DEMO), `externalId`, `handle`, `displayName`, `avatarUrl`, `accountType` (CHANNEL|PAGE|IG_BUSINESS|PROFILE|…), `status` (ACTIVE|EXPIRING|REAUTH_REQUIRED|REVOKED|DISABLED), `scopes[]`, `accessTokenEnc`, `refreshTokenEnc?`, `tokenExpiresAt?`, `encKeyVersion`, `connectedById`, `lastError?`, `lastSyncedAt?`, `parentAccountId?` (IG business → FB Page), `createdAt`, `updatedAt`.
- Unique `(workspaceId, platform, externalId)`.
- Token columns are `bytea` (iv ‖ ciphertext ‖ tag) and **excluded from default selects** (Prisma `omit` / dedicated `TokenVault` repo).
- DEMO accounts have no tokens; `externalId = "demo-<uuid>"`.

**OAuthState** — `id`, `state` (unique, hashed), `userId`, `workspaceId`, `platform`, `codeVerifier?` (enc), `redirectTo`, `expiresAt`, `consumedAt?`. Purged by maintenance job.

### Content
**Post** — `id`, `workspaceId`, `authorId`, `title?` (internal), `baseText`, `status` (DRAFT|PENDING_APPROVAL|APPROVED|REJECTED|SCHEDULED|PUBLISHING|PUBLISHED|PARTIALLY_FAILED|FAILED|CANCELLED — aggregate, derived from targets), `scheduledAt?` (UTC), `scheduledTz?`, `publishNow` bool, `version` int (optimistic lock), `createdAt`, `updatedAt`, `deletedAt?`.
**PostTarget** — one row per (post, account). `id`, `workspaceId`, `postId`, `socialAccountId`, `textOverride?`, `options` (jsonb: e.g. YouTube title/privacy/tags, IG `mediaType`), `status` (QUEUED|PUBLISHING|PUBLISHED|DEMO_PUBLISHED|FAILED|NEEDS_REVIEW|CANCELLED), `attemptCount`, `externalId?`, `externalUrl?`, `publishedAt?`, `lastErrorCode?`, `lastErrorMessage?`, `demoPayload?` (jsonb), `idempotencyKey` (unique), `queueJobId?`.
- Unique `(postId, socialAccountId)`.
**PostMedia** — `postId`, `mediaAssetId`, `position`, `workspaceId`; PK `(postId, mediaAssetId)`; unique `(postId, position)`.
**PublishAttempt** — `id`, `workspaceId`, `postTargetId`, `attemptNo`, `startedAt`, `finishedAt`, `outcome` (SUCCESS|TRANSIENT|RATE_LIMITED|PERMANENT|AUTH), `errorCode?`, `sanitizedResponse` (jsonb, no tokens/PII), `durationMs`. Unique `(postTargetId, attemptNo)`.
**Approval** — `id`, `workspaceId`, `postId`, `postVersion`, `requestedById`, `reviewerId?`, `decision` (PENDING|APPROVED|REJECTED), `comment?`, `decidedAt?`. Approval is tied to `postVersion`; editing an approved post resets it to DRAFT/PENDING (prevents approve-then-swap).
**MediaAsset** — `id`, `workspaceId`, `uploadedById`, `cloudinaryPublicId` (unique), `url`, `resourceType` (IMAGE|VIDEO), `mimeType`, `bytes`, `width`, `height`, `durationSec?`, `tags[]`, `originalName`, `createdAt`, `deletedAt?`.

### Analytics (Phase 2, schema reserved)
**MetricSnapshot** — `postTargetId`, `capturedAt`, `impressions`, `likes`, `comments`, `shares`, `views`, `raw` (jsonb); unique `(postTargetId, capturedAt)`.
**AccountMetricSnapshot** — `socialAccountId`, `date`, `followers`, `impressions`, …; unique `(socialAccountId, date)`.

### Platform
**Notification** — `id`, `workspaceId`, `userId`, `type`, `payload` (jsonb), `readAt?`, `createdAt`.
**AuditLog** — `id`, `workspaceId?`, `actorId?`, `action` (e.g. `member.role_changed`), `entityType`, `entityId`, `metadata` (jsonb, redacted), `ip?`, `userAgent?`, `createdAt`. Append-only (no update/delete in code).

## 3. Constraints & Business Invariants
- **Last owner:** a workspace must always keep ≥1 OWNER (enforced in service in a transaction with row lock on memberships; optional DB trigger).
- **Cross-tenant integrity:** child tables carry `workspaceId` and use **composite FKs**, e.g. `PostTarget (workspaceId, postId) → Post (workspaceId, id)` and `(workspaceId, socialAccountId) → SocialAccount (workspaceId, id)`. This makes it impossible at DB level to attach another tenant's account/media to a post. (Prisma: add `@@unique([workspaceId, id])` on parents and use `@relation(fields:[workspaceId, postId], references:[workspaceId, id])`.)
- `Post.scheduledAt` must be non-null when status ∈ SCHEDULED (CHECK) and in the future at scheduling time (service).
- `PostTarget.externalId` non-null when status = PUBLISHED (CHECK); null and `demoPayload` non-null when DEMO_PUBLISHED.
- `SocialAccount.mode = DEMO` ⇒ token columns null (CHECK).
- Enum columns use Postgres enums via Prisma.
- Deletions: Workspace delete cascades (after soft-delete grace); User delete is blocked while sole owner; `SocialAccount` removal sets targets' account to `RESTRICT` unless no pending targets (service cancels pending ones first).

## 4. Indexes
| Table | Index | Purpose |
|---|---|---|
| Membership | `(userId)`, unique `(workspaceId,userId)` | workspace switcher, permission lookup |
| SocialAccount | unique `(workspaceId,platform,externalId)`; `(workspaceId,status)`; `(status, tokenExpiresAt)` | list, health, refresh sweeper |
| Post | `(workspaceId,status,scheduledAt)`; `(workspaceId,scheduledAt)`; `(workspaceId,authorId)` | calendar, lists |
| PostTarget | `(status, scheduledAt-via-join)` → denormalize `dueAt` on target: `(status,dueAt)`; `(workspaceId,socialAccountId)`; unique `idempotencyKey` | worker sweeper, per-account views |
| PublishAttempt | `(postTargetId)` | history |
| MediaAsset | `(workspaceId,createdAt desc)`; GIN on `tags` | library |
| Notification | `(userId,readAt,createdAt desc)` | inbox |
| AuditLog | `(workspaceId,createdAt desc)`; `(entityType,entityId)` | viewer |
| Invitation | unique `tokenHash`; `(workspaceId)` | accept, list |
| MetricSnapshot | unique `(postTargetId,capturedAt)` | charts |
Partial index `PostTarget(dueAt) WHERE status='QUEUED'` for the sweeper.

## 5. Multi-Tenant Data Isolation Strategy
Model: **shared database, shared schema, `workspaceId` discriminator**.

Layers:
1. **Request layer** — `withApi` resolves membership for `(session.userId, workspaceId from URL)`; non-member gets **404** (not 403) to avoid tenant enumeration.
2. **Data layer** — modules use `scopedDb(ctx)` helpers that always inject `where: { workspaceId: ctx.workspaceId }`; raw `prisma` import is lint-restricted outside `server/db` and `worker`. Lookups by ID are `findFirst({ id, workspaceId })`, never `findUnique({ id })`.
3. **Schema layer** — composite FKs (above) prevent cross-tenant references.
4. **Worker layer** — job payloads carry only IDs; processor loads target and verifies `target.workspaceId == job.workspaceId`.
5. **Storage** — Cloudinary folder `socialfusion/{env}/{workspaceId}/…`; signed upload params pin the folder; asset ownership verified in DB.
6. **Queue/cache keys** — namespaced `ws:{workspaceId}:…` for rate limits and caches.
7. **Hardening (optional, post-MVP)** — Postgres RLS using `SET LOCAL app.workspace_id` per transaction.
8. **Verification** — integration test suite: for every module endpoint, user of workspace A requests workspace B's resource IDs → expects 404; run in CI.

## 6. Data Retention & Privacy
- Raw platform responses stored only sanitized.
- Disconnecting an account deletes token columns immediately.
- Workspace deletion: soft delete 14 days, then hard delete job (incl. Cloudinary assets).
- Provide `DELETE /api/v1/me` and Meta data-deletion callback (required for Meta review).
- Audit logs retained 12 months (configurable).
