# SocialFusion — API & Server Action Design

**Status:** Aligned to local `main` (28 Dec 2026).
Organization-owned API endpoints enforce session auth (`401`), verified `OrganizationMember` scope (`404` for foreign IDs), RBAC (`403`), Zod validation (`400`/`422`), and `Cache-Control: private, no-store, max-age=0` headers.

> **Terminology note:** Implemented Prisma models are `Organization` and `OrganizationMember` (`organizationId`).

## 1. Currently Implemented HTTP Route Handlers

### Public pages
| Path | Auth | Behavior |
|---|---|---|
| `/` | Public | Product homepage and account links. |
| `/privacy` | Public | Draft privacy notice; must be completed and reviewed before public use. |
| `/terms` | Public | Draft terms; must be completed and reviewed before public use. |
| `/data-deletion` | Public | Draft deletion instructions; no self-service deletion endpoint exists. |
| `/login`, `/register` | Public | Application authentication pages. |

### System & Application Auth
| Method | Path | Auth | Behavior |
|---|---|---|---|
| `GET` | `/api/health` | Public | Liveness only (`{ "status": "ok" }`). |
| `GET`, `POST` | `/api/auth/[...nextauth]` | Auth.js v5 | Credentials & Google OAuth sign-in, session lookup, CSRF token, sign-out. |

### Social Channel OAuth Integrations
| Method | Path | Permission | Behavior |
|---|---|---|---|
| `GET` | `/api/integrations/facebook/start` | `account:manage` | Starts Facebook Login OAuth (PKCE S256, `OAuthState`). Supports `intent=connect\|reconnect\|publish_upgrade` (`publish_upgrade` requests `pages_manage_posts` with `auth_type=rerequest`). |
| `GET` | `/api/integrations/facebook/callback` | `account:manage` | Validates state/nonce, exchanges long-lived user token, checks granted scopes (rejects `publish_upgrade` if `pages_manage_posts` denied), stores encrypted Page list for explicit selection (`fb_select=1`). |
| `GET` | `/api/integrations/instagram/start` | `account:manage` | Starts Instagram API with Instagram Login OAuth (`instagram_business_basic` + `instagram_business_content_publish`, `enable_fb_login=0`). Supports `intent=connect\|reconnect\|publish_upgrade`. |
| `GET` | `/api/integrations/instagram/callback` | `account:manage` | Validates state, exchanges 60-day token (never assumes publish scope if omitted), rejects denied `publish_upgrade` without overwriting existing account, verifies Business/Creator profile (rejects personal accounts), stores encrypted token. |

### Media Library
| Method | Path | Permission | Behavior |
|---|---|---|---|
| `GET` | `/api/media` | `read` | Lists workspace media with `q` / `mimeType` filters and summary counts. |
| `POST` | `/api/media` | `media:write` | Uploads JPEG/PNG/WebP (max 10 MB; SVG rejected; magic-byte validation) to Cloudinary or local dev storage (`503` if unconfigured in production). |
| `GET` / `DELETE` | `/api/media/[id]` | `read` / `media:manage` | Reads metadata or deletes unused asset (`409` if attached to any post). |
| `POST` | `/api/media/[id]/adapt` | `media:write` | Adapts an existing workspace image using Sharp (`preset`, `offsetX`, `offsetY`, `zoom`, optional `cropRect`, `outputMimeType`, `name`). Saves a new `Media` derivative linked via `sourceMediaId` + `aspectPreset` while preserving the original unchanged. Returns `201` with `private, no-store`, `400` on invalid crop/format/corrupt image, `404` on foreign/missing source, `503` if storage unconfigured, `502` on storage error. |
| `GET` | `/api/media/[id]/file` | `read` | Streams media bytes through authenticated tenant-authorized endpoint (`?download=1` supported). |

### AI Content Intelligence (Stage 3)
| Method | Path | Permission | Behavior |
|---|---|---|---|
| `GET` | `/api/brand-voice` | `read` | Returns the active organization's `BrandVoice` profile (or default empty DTO). |
| `PUT` | `/api/brand-voice` | `brand_voice:manage` | Validates & upserts the organization's `BrandVoice` profile (`OWNER`/`ADMIN` only). |
| `POST` | `/api/ai/captions` | `post:write` | Validates idea + optional existing caption + `socialAccountIds` (resolved strictly from DB as active `LIVE` accounts; never trusts client platforms/keys/URLs), reserves atomic daily quota (`429` if exceeded), returns structured `{ originalCaption, suggestions, quota, warnings }`. Returns `503` when unconfigured, `429` on provider rate limit, `504` on timeout, `502` on malformed/provider error. |

### Posts, Approvals & Stage F1 Facebook Publishing
| Method | Path | Permission | Behavior |
|---|---|---|---|
| `GET` | `/api/posts` | `read` | Lists workspace posts with `q`, `status`, `platform` filters and summary counts. |
| `POST` | `/api/posts` | `post:write` | Creates `DRAFT` post (`scheduledAt: null`) with verified live `socialAccountIds`, per-target `targetOverrides`, `mediaIds`, optional `plannedFor`. Returns `422` on platform constraint violation. |
| `GET` | `/api/posts/[id]` | `read` | Reads single workspace post with targets, media, approvals, and publish attempts. |
| `PATCH` | `/api/posts/[id]` | `post:write` (own) / `post:manage` (any) | Updates `DRAFT`, `APPROVED`, or `REJECTED` post (resets `APPROVED`/`REJECTED` to `DRAFT` keeping history). Returns `409` on `PENDING_APPROVAL` / non-editable status, `422` on validation error. |
| `DELETE` | `/api/posts/[id]` | `post:manage` | Deletes `DRAFT` or `REJECTED` post safely (attached media preserved). |
| `POST` | `/api/posts/[id]/submit` | `post:write` (own) / `post:manage` (any) | `DRAFT \| REJECTED → PENDING_APPROVAL`; validates platform constraints (`422`) and creates `PENDING` `Approval` row. |
| `POST` | `/api/posts/[id]/withdraw` | `post:write` (own) / `post:manage` (any) | `PENDING_APPROVAL → DRAFT`; removes undecided `PENDING` rows while preserving historical decisions. |
| `POST` | `/api/posts/[id]/approve` | `post:approve` | `PENDING_APPROVAL → APPROVED` with optional comment. Returns `409` on invalid transition. |
| `POST` | `/api/posts/[id]/reject` | `post:approve` | `PENDING_APPROVAL → REJECTED` with required rejection comment (`400` if blank/too short). |
| `POST` | `/api/posts/[id]/publish` | `post:publish` | Publishes `APPROVED` (or retry-eligible `FAILED`/`PARTIALLY_FAILED`) post to authorized Facebook Page targets via stale-claim recovery, 2-phase atomic claims (`leaseExpiresAt` + `dispatchedAt` fencing), and Meta Graph API. Supports `Idempotency-Key`: replaying a `COMPLETED` key with matching `postId` + `payloadHash` safely returns the persisted outcome (`200`, 0 provider calls); reusing a key with a different post or payload returns `409`; an `IN_PROGRESS` key returns `409`. Explicit `retryClass` eligibility retries only `TRANSIENT`, `RATE_LIMITED`, or reconnected `AUTH_REQUIRED` targets (never `PUBLISHED`, `PERMANENT`, or `UNCERTAIN`). Returns `422` on unsupported payload/missing scope/`CREATE_CONTENT`, `409` on conflict/`UNCERTAIN`/not approved/no eligible retries, `404` on foreign post, `500` on unrecoverable confirmation persistence failure (`PublishPersistenceError`), `200` with persisted target statuses and `PublishAttempt` rows. |

## 2. Implemented Server Actions
| Action | File | Auth | Behavior |
|---|---|---|---|
| `loginAction` / `registerAction` / `logoutAction` | `src/features/auth/actions.ts` | Public / session | Credentials auth, atomic user+org registration, logout clearing cookies. |
| `createWorkspaceAction` / `switchWorkspaceAction` | `src/features/workspace/actions.ts` | `requireUser()` | Creates `Organization` + `OWNER` membership; switches `sf_active_org` after membership check. |
| `selectFacebookPageAction` / `verifySocialAccountAction` / `disconnectSocialAccountAction` | `src/features/social-accounts/actions.ts` | `account:manage` | Completes encrypted Facebook Page connection, checks connection health via platform registry, disconnects & clears tokens. |

## 3. Implemented Permission Matrix (`src/lib/permissions.ts`)
| Permission | `OWNER` | `ADMIN` | `EDITOR` | `VIEWER` |
|---|:-:|:-:|:-:|:-:|
| `org:update` | ✔ | — | — | — |
| `member:manage` | ✔ | ✔ | — | — |
| `account:manage` | ✔ | ✔ | — | — |
| `post:write` | ✔ | ✔ | ✔ | — |
| `post:manage` | ✔ | ✔ | — | — |
| `post:approve` | ✔ | ✔ | — | — |
| `post:publish` | ✔ | ✔ | — | — |
| `media:write` | ✔ | ✔ | ✔ | — |
| `media:manage` | ✔ | ✔ | — | — |
| `brand_voice:manage` | ✔ | ✔ | — | — |
| `read` | ✔ | ✔ | ✔ | ✔ |

> Note: `EDITOR` can edit, submit, and withdraw only posts they authored. `OWNER`/`ADMIN` hold `post:manage`, `post:approve`, `post:publish`, and `media:manage`.

## 4. Planned / Not Yet Implemented Endpoints
- **Reliable Scheduling & Queue Workers (Stage 8):** `/schedule`, `/unschedule`, background sweeper/worker.
- **Other Platforms:** LinkedIn, YouTube, X OAuth & publishing; Instagram Reels/Stories/video/carousels.
- **Workspace Management:** Member management, invitations, audit logs, in-app notifications.
- **Analytics & Webhooks:** External analytics sync, `/api/webhooks/meta`, `/api/webhooks/meta/data-deletion`, `/api/webhooks/cloudinary`.
- **Rate Limiting:** Auth, upload, and publishing rate limits are not implemented yet.
