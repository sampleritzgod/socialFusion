# SocialFusion — API & Server Action Design

**Status:** Aligned Draft v0.2 (21 Dec 2026).  
This document clearly distinguishes **currently implemented endpoints/actions on `main`** from **planned MVP endpoints** and **deferred endpoints**.

> **Terminology note:** Path sketches below retain `/workspaces/{organizationId}/...` for readability, but the implemented Prisma models are **`Organization`** and **`OrganizationMember`** (`organizationId`), not `Workspace`/`Membership`.

## 1. Currently Implemented Endpoints & Server Actions (`main`)

### HTTP Route Handlers
| Method | Path | Auth | Behavior |
|---|---|---|---|
| `GET` | `/api/health` | Public | Liveness only (`{ "status": "ok" }`). Does **not** touch PostgreSQL or Redis. |
| `GET`, `POST` | `/api/auth/[...nextauth]` | Auth.js v5 | Credentials sign-in, session lookup, CSRF token, sign-out (`src/app/api/auth/[...nextauth]/route.ts`). |

### Server Actions (Next.js App Router)
| Action | File | Auth | Behavior |
|---|---|---|---|
| `loginAction` | `src/features/auth/actions.ts` | Public | Zod-validates email/password; calls Auth.js `signIn("credentials", { redirectTo: "/dashboard" })`; returns `"Invalid email or password."` on `AuthError`. |
| `registerAction` | `src/features/auth/actions.ts` | Public | Zod-validates name/email/password (10–128 chars); calls `registerUser` (atomic `User` + `Organization` + `OWNER` membership); signs in immediately; never echoes password. |
| `logoutAction` | `src/features/auth/actions.ts` | Session cookie | Deletes `sf_active_org` cookie and calls `signOut({ redirectTo: "/login" })`. |
| `createWorkspaceAction` | `src/features/workspace/actions.ts` | `requireUser()` | Zod-validates workspace name; creates `Organization` + `OWNER` membership; sets `sf_active_org`; revalidates `/dashboard`. |
| `switchWorkspaceAction` | `src/features/workspace/actions.ts` | `requireUser()` | Checks `getMembershipRole(db, user.id, organizationId)`; ignores non-member IDs; updates `sf_active_org`; revalidates `/dashboard`. |

> **None of the `/api/v1/*`, `/api/oauth/*`, or `/api/webhooks/*` routes below exist on `main` yet.**

## 2. Permission Matrix

### Implemented Matrix (`src/lib/permissions.ts`)
| Permission | `OWNER` | `ADMIN` | `EDITOR` | `VIEWER` |
|---|:-:|:-:|:-:|:-:|
| `org:update` | ✔ | — | — | — |
| `member:manage` | ✔ | ✔ | — | — |
| `account:manage` | ✔ | ✔ | — | — |
| `post:write` | ✔ | ✔ | ✔ | — |
| `post:approve` *(Approver capability)* | ✔ | ✔ | — | — |
| `media:write` | ✔ | ✔ | ✔ | — |
| `read` | ✔ | ✔ | ✔ | ✔ |

> Note: `ADMIN` does **not** hold `org:update` in the implemented code. `Approver` is the `post:approve` capability (`OWNER` / `ADMIN`), not a stored role. Last-owner protection must be enforced inside a transaction when member management is implemented.

## 3. Planned REST Conventions (`/api/v1`, Not Yet Implemented)
- **Auth:** Auth.js v5 session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS). Same-origin check for mutations.
- **Tenant scoping:** Resolve `OrganizationMember(userId, organizationId)`; return `404` when caller is not a member to avoid leaking foreign organization existence.
- **Validation:** Zod on all path, query, and body inputs.
- **Error envelope:** `{ "error": { "code": "...", "message": "...", "details": [...] } }`.
- **Status codes:** `200`/`201`/`204`, `400` validation, `401` unauthenticated, `403` forbidden (member lacks permission), `404` not found / non-member, `409` conflict, `422` platform validation violation, `429` rate limited.
- **Secrets:** Never return `accessTokenEnc`, `refreshTokenEnc`, encryption keys, or `passwordHash` in any response.
- **Demo Mode contract:** Demo targets return `status: "DEMO_PUBLISHED"`, `platformPostId: null`, `platformPostUrl: null`, and UI must display **“Demo — not published”**.

## 4. Planned Endpoints (MVP vs Deferred — None Implemented Yet)

### 4.1 Auth & Profile
| Method | Path | Status | Notes |
|---|---|---|---|
| `POST` | `/auth/verify-email` | **Deferred** | Email verification not in Step 2 |
| `POST` | `/auth/forgot-password` / `/auth/reset-password` | **Deferred** | Password recovery not in Step 2 |
| `GET`/`PATCH`/`DELETE` | `/me` | **Planned (optional)** | Profile update / safe account deletion |

### 4.2 Organizations & Members
| Method | Path | Permission | Status |
|---|---|---|---|
| `GET`/`PATCH` | `/workspaces/{oid}` | `read` / `org:update` | **Planned** (settings) |
| `GET`/`PATCH`/`DELETE` | `/workspaces/{oid}/members` | `read` / `member:manage` | **Planned** (last-owner guard required) |
| `GET`/`POST`/`DELETE` | `/workspaces/{oid}/invitations` | `member:manage` | **Deferred** (advanced invitations) |
| `GET` | `/workspaces/{oid}/audit-logs` | `member:manage` / `org:update` | **Planned (Should)** |

### 4.3 Social Accounts (Demo Mode MVP; Live OAuth Conditional)
| Method | Path | Permission | Status |
|---|---|---|---|
| `GET` | `/workspaces/{oid}/social-accounts` | `read` | **Planned (MVP)** — excludes token columns |
| `POST` | `/workspaces/{oid}/social-accounts/demo` | `account:manage` | **Planned (MVP)** — gated by `DEMO_MODE_ALLOWED=true` |
| `DELETE` | `/workspaces/{oid}/social-accounts/{id}` | `account:manage` | **Planned (MVP)** |
| `GET` | `/oauth/{platform}/start` & `/callback` | `account:manage` | **Conditional / Deferred** — 1 live provider max after proof of access |
| `POST` | `/workspaces/{oid}/social-accounts/{id}/refresh` | `account:manage` | **Conditional / Deferred** |

### 4.4 Media
| Method | Path | Permission | Status |
|---|---|---|---|
| `GET`/`POST`/`PATCH`/`DELETE` | `/workspaces/{oid}/media` | `read` / `media:write` | **Planned (MVP metadata references)** — warn/block delete when referenced |
| `POST` | `/workspaces/{oid}/media/upload-signature` | `media:write` | **Optional / Deferred** — only if Cloudinary is configured |

### 4.5 Posts, Approvals & Scheduling
| Method | Path | Permission | Status |
|---|---|---|---|
| `GET` | `/workspaces/{oid}/posts` | `read` | **Planned (MVP)** — list/filter by status, account, date |
| `POST` | `/workspaces/{oid}/posts` | `post:write` | **Planned (MVP)** — create `DRAFT` |
| `GET`/`PATCH`/`DELETE` | `/workspaces/{oid}/posts/{id}` | `read` / `post:write` | **Planned (MVP)** — material edits reset approval |
| `POST` | `/workspaces/{oid}/posts/{id}/validate` | `read` | **Planned (MVP)** — per-target validation issues |
| `POST` | `/workspaces/{oid}/posts/{id}/submit` | `post:write` | **Planned (MVP)** — `DRAFT → PENDING_APPROVAL` |
| `POST` | `/workspaces/{oid}/posts/{id}/approve` | `post:approve` | **Planned (MVP)** — optional comment |
| `POST` | `/workspaces/{oid}/posts/{id}/reject` | `post:approve` | **Planned (MVP)** — comment required |
| `POST` | `/workspaces/{oid}/posts/{id}/schedule` | `post:write` / `post:approve` | **Planned (MVP)** — UTC instant + IANA timezone |
| `POST` | `/workspaces/{oid}/posts/{id}/unschedule` | `post:write` | **Planned (MVP)** — cancel scheduled execution |
| `POST` | `/workspaces/{oid}/posts/{id}/targets/{tid}/retry` | `post:write` | **Planned (MVP)** — eligible failed targets only |
| `GET` | `/workspaces/{oid}/posts/{id}/targets/{tid}/attempts` | `read` | **Planned (MVP)** — persisted attempt history |

### 4.6 Calendar, Dashboard, Analytics & Notifications
| Method | Path | Permission | Status |
|---|---|---|---|
| `GET` | `/workspaces/{oid}/calendar` | `read` | **Planned (MVP)** |
| `GET` | `/workspaces/{oid}/dashboard` | `read` | **Planned (MVP)** — internal persisted workflow counts + demo/live split |
| `GET` | `/workspaces/{oid}/analytics/*` | `read` | **Deferred** — no external metrics sync in MVP |
| `GET`/`POST` | `/notifications/*` | session | **Planned (Should)** — in-app only; email notifications deferred |

### 4.7 Webhooks
| Method | Path | Status |
|---|---|---|
| `POST` | `/webhooks/cloudinary` | **Optional / Deferred** |
| `GET`/`POST` | `/webhooks/meta`, `/webhooks/meta/data-deletion` | **Deferred** (only needed if Meta live integration is approved) |

## 5. Planned Authorization Sequence (Every Protected Route / Action)
1. Resolve authenticated session → `401` / redirect to `/login` if absent.
2. Verify `OrganizationMember(userId, organizationId)` → `404` / `TenantNotFoundError` if missing.
3. Enforce `can(role, permission)` → `403` / `TenantForbiddenError` if denied.
4. Validate input with Zod → `400`.
5. Execute domain service with verified `{ userId, organizationId, role }`, scoping every query and nested write to `organizationId`.

## 6. Rate Limiting (**Planned — Not Yet Implemented**)
Authentication and mutation rate limiting (e.g., `/api/auth/callback/credentials`, `loginAction`, `registerAction`, publish/schedule actions) is **not implemented** on `main`. Add an appropriate limiter before public deployment.
