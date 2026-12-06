# SocialFusion — API Design (REST, v1)

Base path: `/api/v1`. JSON only. Route handlers in Next.js. Implementation validates with Zod; an OpenAPI spec will be generated from the schemas (Phase 0/1 decision).

## 1. Conventions
- **Auth:** Auth.js session cookie (httpOnly, Secure, SameSite=Lax). Mutations require same-origin (`Origin` check) — CSRF defense.
- **Tenant scoping:** workspace resource routes live under `/workspaces/{workspaceId}/...`. Server verifies membership; non-members receive `404`.
- **IDs:** opaque strings. **Dates:** ISO-8601 UTC.
- **Pagination:** cursor-based `?limit=25&cursor=...` → `{ data: [], nextCursor }`.
- **Idempotency:** `Idempotency-Key` header supported on `POST .../posts/{id}/publish-now` and `POST .../posts`.
- **Concurrency:** `PATCH /posts/{id}` requires `version`; mismatch → `409`.
- **Success:** `{ "data": ... }`. **Error:**
```json
{ "error": { "code": "VALIDATION_FAILED", "message": "…", "details": [{"path":"scheduledAt","issue":"must be in the future"}], "requestId": "req_123" } }
```
- **Status codes:** 200/201/204, 400 validation, 401 unauthenticated, 403 forbidden (member lacks permission), 404 not found / not a member, 409 conflict, 422 platform-rule violation, 429 rate limited.
- Tokens, encryption fields, and secrets are **never** present in any response.

## 2. Permission Matrix
Legend: ✔ allowed · own = only own resources · — denied

| Permission | OWNER | ADMIN | EDITOR | VIEWER |
|---|---|---|---|---|
| workspace:read | ✔ | ✔ | ✔ | ✔ |
| workspace:update / settings | ✔ | ✔ | — | — |
| workspace:delete | ✔ | — | — | — |
| member:read | ✔ | ✔ | ✔ | ✔ |
| member:invite / remove / change role | ✔ | ✔ (not OWNER) | — | — |
| account:read | ✔ | ✔ | ✔ | ✔ |
| account:connect / disconnect | ✔ | ✔ | — | — |
| post:read | ✔ | ✔ | ✔ | ✔ |
| post:create / edit draft | ✔ | ✔ | ✔ (edit own) | — |
| post:submit (for approval) | ✔ | ✔ | ✔ | — |
| post:approve / reject | ✔ | ✔ | — | — |
| post:schedule / publish-now | ✔ | ✔ | ✔ if approval disabled, else — | — |
| post:cancel / delete | ✔ | ✔ | own, non-published | — |
| media:read | ✔ | ✔ | ✔ | ✔ |
| media:upload / delete | ✔ | ✔ | ✔ upload, own delete | — |
| analytics:read | ✔ | ✔ | ✔ | ✔ |
| audit:read | ✔ | ✔ | — | — |

Rules: approvers can't be restricted from approving their own posts in solo workspaces (setting `allowSelfApproval`, default true for single-member workspaces). Last OWNER cannot be removed/demoted. Only OWNER can grant/revoke OWNER.

## 3. Endpoints

### 3.1 Auth & Profile
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | public, rate-limited | `{email,password,name}` → 201; sends verification email |
| POST | `/auth/verify-email` | public | `{token}` |
| POST | `/auth/forgot-password` | public, rate-limited | always 204 (no enumeration) |
| POST | `/auth/reset-password` | public | `{token,password}` |
| * | `/api/auth/[...nextauth]` | Auth.js | login/logout/session/csrf |
| GET | `/me` | session | profile + workspace list with roles |
| PATCH | `/me` | session | name, timezone |
| DELETE | `/me` | session | account deletion (blocked if sole owner) |

### 3.2 Workspaces, Members, Invitations
| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | `/workspaces` | session | `{name,slug?,timezone}` → creator becomes OWNER |
| GET | `/workspaces/{wid}` | workspace:read | |
| PATCH | `/workspaces/{wid}` | workspace:update | name, tz, `requireApproval` |
| DELETE | `/workspaces/{wid}` | workspace:delete | soft delete |
| GET | `/workspaces/{wid}/members` | member:read | |
| PATCH | `/workspaces/{wid}/members/{userId}` | member:manage | `{role}` |
| DELETE | `/workspaces/{wid}/members/{userId}` | member:manage or self | leave workspace |
| GET/POST | `/workspaces/{wid}/invitations` | member:manage | POST `{email,role}` |
| DELETE | `/workspaces/{wid}/invitations/{id}` | member:manage | revoke |
| POST | `/invitations/accept` | session | `{token}` → membership (email must match) |
| GET | `/workspaces/{wid}/audit-logs` | audit:read | filters: action, actor, date |

### 3.3 Social Accounts
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/workspaces/{wid}/social-accounts` | account:read | no tokens; includes `platform, mode, status, handle, capabilities` |
| GET | `/oauth/{platform}/start?workspaceId=` | account:connect | server redirect to provider |
| GET | `/oauth/{platform}/callback` | session + state | creates pending connection; redirects to account-selection UI |
| GET | `/workspaces/{wid}/oauth-sessions/{id}` | account:connect | lists selectable pages/channels from the callback |
| POST | `/workspaces/{wid}/oauth-sessions/{id}/confirm` | account:connect | `{externalIds:[]}` → creates SocialAccounts |
| POST | `/workspaces/{wid}/social-accounts/demo` | account:connect | `{platform,displayName}`; 403 unless `DEMO_MODE_ALLOWED` |
| POST | `/workspaces/{wid}/social-accounts/{id}/refresh` | account:connect | force token refresh / health check |
| DELETE | `/workspaces/{wid}/social-accounts/{id}` | account:connect | revoke+delete tokens; 409 if pending targets unless `?cancelPending=true` |

### 3.4 Media
| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | `/workspaces/{wid}/media/upload-signature` | media:upload | returns Cloudinary signed params (pinned folder, size/type limits) — no API secret |
| POST | `/workspaces/{wid}/media` | media:upload | register uploaded asset `{publicId}`; server verifies with Cloudinary |
| GET | `/workspaces/{wid}/media?q=&type=&tag=` | media:read | |
| PATCH | `/workspaces/{wid}/media/{id}` | media:upload | tags, name |
| DELETE | `/workspaces/{wid}/media/{id}` | media:delete | 409 if used by scheduled posts |

### 3.5 Posts
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/workspaces/{wid}/posts?status=&accountId=&from=&to=` | post:read | list/calendar feed |
| POST | `/workspaces/{wid}/posts` | post:create | create DRAFT |
| GET | `/workspaces/{wid}/posts/{id}` | post:read | includes targets, attempts summary, approval history |
| PATCH | `/workspaces/{wid}/posts/{id}` | post:edit | requires `version`; editing resets approval |
| DELETE | `/workspaces/{wid}/posts/{id}` | post:delete | not allowed if PUBLISHING/PUBLISHED |
| POST | `/workspaces/{wid}/posts/{id}/validate` | post:read | per-platform validation issues |
| POST | `/workspaces/{wid}/posts/{id}/submit` | post:submit | DRAFT → PENDING_APPROVAL |
| POST | `/workspaces/{wid}/posts/{id}/approve` | post:approve | `{comment?}` |
| POST | `/workspaces/{wid}/posts/{id}/reject` | post:approve | `{comment}` required |
| POST | `/workspaces/{wid}/posts/{id}/schedule` | post:schedule | `{scheduledAt}` → SCHEDULED (+enqueue) |
| POST | `/workspaces/{wid}/posts/{id}/publish-now` | post:schedule | idempotent |
| POST | `/workspaces/{wid}/posts/{id}/unschedule` | post:cancel | back to APPROVED/DRAFT |
| POST | `/workspaces/{wid}/posts/{id}/targets/{tid}/retry` | post:schedule | only FAILED/NEEDS_REVIEW |
| GET | `/workspaces/{wid}/posts/{id}/targets/{tid}/attempts` | post:read | attempt history |

Create body:
```json
{
  "baseText": "Launch day!",
  "mediaIds": ["med_1","med_2"],
  "targets": [
    {"socialAccountId":"acc_li","textOverride":null,"options":{}},
    {"socialAccountId":"acc_yt","options":{"title":"Launch","privacy":"private"}}
  ],
  "scheduledAt": "2027-01-10T09:00:00Z"
}
```
Response (truncated):
```json
{ "data": { "id":"post_1","status":"DRAFT","version":1,
  "targets":[{"id":"t1","platform":"LINKEDIN","mode":"LIVE","status":"QUEUED","externalUrl":null},
             {"id":"t2","platform":"X","mode":"DEMO","status":"QUEUED","isDemo":true}] } }
```
Validation failure → `422 PLATFORM_RULE_VIOLATION` with per-target issues (e.g., X text > limit, IG requires media).

### 3.6 Calendar, Dashboard, Analytics, Notifications
| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/workspaces/{wid}/calendar?from=&to=&accountIds=&statuses=` | post:read | lightweight items |
| GET | `/workspaces/{wid}/dashboard` | workspace:read | counts by status, upcoming, recent failures, account health, demo vs live split |
| GET | `/workspaces/{wid}/analytics/accounts/{id}?from=&to=&metric=` | analytics:read | Phase 2 |
| GET | `/workspaces/{wid}/analytics/posts/{postId}` | analytics:read | Phase 2 |
| GET | `/notifications?unread=true` | session | |
| POST | `/notifications/{id}/read`, `/notifications/read-all` | session | |

### 3.7 System / Webhooks
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | public | liveness (db, redis ping; no details publicly) |
| POST | `/webhooks/cloudinary` | signature | upload notification |
| POST | `/webhooks/meta/data-deletion` | signed request | required for Meta app compliance |
| GET/POST | `/webhooks/meta` | verify token / signature | optional (later) |

## 4. Authorization Flow (every protected route)
1. Resolve session → 401 if absent.
2. Resolve `Membership(userId, workspaceId)` → 404 if none.
3. `can(role, permission, resource?)` → 403 if denied (ownership checks for "own").
4. Validate input (Zod) → 400.
5. Service enforces state-machine rules → 409/422.
6. Write audit log for sensitive actions (role change, account connect/disconnect, approve/reject, publish-now, delete).

## 5. Rate Limits (initial)
| Route group | Limit |
|---|---|
| `/auth/*` credentials | 5/min/IP+email |
| `/invitations`, `/oauth/*/start` | 10/min/user |
| `publish-now`, `schedule` | 30/min/workspace |
| general API | 300/min/user |
Headers: `RateLimit-Limit`, `RateLimit-Remaining`, `Retry-After`.
