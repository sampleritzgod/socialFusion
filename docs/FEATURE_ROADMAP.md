# SocialFusion — Feature Roadmap

**Status:** Aligned v0.2 (21 Dec 2026).  
Mapped to the actual **OJT review timeline** and the **frozen 11-item semester MVP**. Does not assume a fixed team size, 2-week sprints, or unconfirmed ownership.

## 1. Core Build Order (A–H)

| Stage | Scope | Status on `main` (21 Dec 2026) | Exit Criteria |
|---|---|---|---|
| **A. Foundation and authentication** | Next.js 16 + Prisma 7 + PostgreSQL 16 (Docker), committed migration, Auth.js v5 Credentials + JWT, register/login/logout, protected routes, DB user revalidation. | **Implemented**; DB, unit, and HTTP verified. *Manual browser logout & live HTTPS cookie checks pending.* | `npm test`, `lint`, `typecheck`, `build` green; user registers, logs in, accesses `/dashboard`, and logs out. |
| **B. Tenant isolation and permissions** | `Organization` / `OrganizationMember`, workspace create/switch, 4-role RBAC (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`; `Approver` = `post:approve` capability), tenant-scoped helpers, hostile-ID cross-tenant integration tests. | **Implemented & verified** (DAL + RBAC + DB composite FKs + `_MediaToPost` same-org trigger + 11 hostile-ID PostgreSQL integration tests). | User A cannot read/update/delete Org B records or attach Org B accounts/media by guessing IDs; removed members lose access immediately. |
| **C. Real Google Auth & Meta OAuth Integrations** | Auth.js v5 Google OAuth (persistent DB `User.id` via `AuthAccount`, no auto-linking, explicit signed linking flow), email/password preserved; official Meta Facebook Page OAuth (`pages_show_list`, `pages_read_engagement`, PKCE S256, Page selection) & Instagram API with Instagram Login (`instagram_business_basic`, Business/Creator only); AES-256-GCM token encryption; Demo account creation UI/actions removed (historical DB rows preserved & excluded). | **Implemented & automated-test verified** (`feat/real-google-auth-meta-integrations`, 14 test files / 99 tests passing). *Live OAuth browser verification awaits user-supplied Google Cloud & Meta Developer App credentials and Meta App Review for external users.* | Credentials + Google OAuth sign-in, encrypted Facebook Page & Instagram Professional connection, `REAUTH_REQUIRED` on revoked token, and tenant isolation all verified. |
| **D1. Media Library** | Upload/list/preview/search/filter/safe-delete for JPEG, PNG, WebP (max 10 MB; SVG rejected; magic-byte validation); Cloudinary + private local dev fallback + production fail-closed guard; block delete of attached media. | **Implemented & verified** (`/media`, `/api/media/*`, live Cloudinary upload/read/delete verified, 17 files / 115 tests). | Owner/Admin upload & delete unused assets; Editor upload/view; Viewer read-only; attached media deletion returns `409`. |
| **D2. Posts & Content Composer** | Workspace draft create/edit/delete, multi-target verified `LIVE` social accounts (`PostTarget`), per-platform `contentOverride`, documented platform constraints (`src/lib/platform-validation.ts`, `422` enforcement), connection status badges, Media Library attachment picker, search/status/platform filters, additive `Post.plannedFor` editorial planning date (`20261223010000_add_post_planned_for`). | **Implemented & verified** (`/posts`, `/api/posts/*`, `feat/stage-d2-posts-composer`). | Saved drafts remain `DRAFT` with `scheduledAt: null`; over-limit captions return `422`; Editor edits own drafts only; cross-tenant account/media blocked. |
| **D3. Content Calendar** | Responsive monthly Sun–Sat grid with prev/next/Today, selected-date panel, unscheduled drafts panel, full status/platform filters, semantic status dots/badges, timezone-safe `YYYY-MM-DD` bucketing, SSR-safe hydration, and Posts Composer/Detail reuse. | **Implemented & verified** (`/calendar`). | Moving `plannedFor` updates date cells immediately; unscheduled drafts stay separate; Viewer read-only; zero cross-tenant leakage. |
| **E. Approval** | Full `DRAFT → PENDING_APPROVAL → APPROVED / REJECTED` workflow (`submit`, `withdraw`, `approve`, `reject` routes + transactional service), mandatory rejection reason, platform validation gate on submit (`422`), double-approval/cancelled guards, material-edit reset to `DRAFT`, preserved `Approval` history timeline, inline rejection feedback, `Approved` readiness banner, and live dashboard `Pending Approvals` count linked to `/posts?status=PENDING_APPROVAL`. | **Implemented & verified** (`feat/stage-e-approval-workflow`, **25 files / 152 tests** passing incl. PostgreSQL integration tests + Editor/Owner browser E2E). | Only `post:approve` (`OWNER`/`ADMIN`) can decide; forged IDs ignored; material edit resets approval while keeping history; `scheduledAt` remains `null`. |
| **F. Scheduling and publishing execution** | Schedule/reschedule/cancel (UTC instant + IANA timezone), adapter contract, idempotency keys, atomic claim, retry rules, attempt history (`PublishAttempt`). | **Planned** (`PublishAttempt` & live publishing scopes planned) | Due target executes once with bounded retries and passes DST/idempotency tests. |
| **G. Status dashboard & analytics** | Dashboard showing persisted internal workflow counts (drafts, pending approval, upcoming, failures, connection health). | **Connected accounts & Pending Approvals counts live**; scheduled/published counts **Planned** | Counts match PostgreSQL exactly; zero fabricated social metrics. |
| **H. Testing and report completion** | Regression, cross-tenant security tests, E2E walkthrough, manual browser verification, accessibility/responsive polish, screenshots, test report, final OJT submission pack. | **Planned** | Test report with real evidence, clean build, signed work logs (manual), final report & presentation ready. |

## 2. Dependency Flow
```mermaid
flowchart TD
  A[A. Foundation & Auth] --> B[B. Tenant Isolation & RBAC]
  B --> C[C. Social Account Demo Mode]
  C --> D[D. Composer & Media References]
  D --> E[E. Approval Workflow]
  E --> F[F. Scheduling & DemoAdapter]
  F --> G[G. Calendar & Status Dashboard]
  G --> H[H. Testing & Report Completion]
  F -. conditional after proof of access .-> L[1 Live Official API Adapter]
```

## 3. Infrastructure & Live Integration Gates
- **Conditional live integration:** Attempt **at most one** official live platform adapter (e.g., LinkedIn member posting) **only after** Stages A–G work end-to-end in Demo Mode *and* credentials, scopes, test accounts, and review requirements are proven via a dated spike. Never silently fall back from `LIVE` to `DEMO`.
- **Redis + BullMQ:** Conditional only — adopt only if the deployment host and scheduling workflow genuinely require a persistent queue worker. PostgreSQL remains the source of truth; document a DB-backed scheduler otherwise.
- **Cloudinary:** Optional — adopt only if hosted media uploads are needed and configured. Core composer and media reference flows must work with metadata/fixtures first.

## 4. Frozen Scope Priority
**MVP (Must — 11 items):**
1. Authentication
2. Organization/workspace creation and switching
3. Multi-tenant isolation
4. Four-role RBAC
5. Demo social accounts
6. Post composer
7. Per-platform content validation
8. Approval workflow
9. Scheduling
10. `DemoAdapter` (**“Demo — not published”**)
11. Calendar and status dashboard (internal workflow counts)

**Supporting (Should, after core flow works):** lightweight audit/activity view, in-app notifications, media metadata reuse/safe-delete check.

**Deferred / Out of semester MVP:** billing and subscriptions, unified inbox/DMs, social listening, AI caption generation, mobile apps, white-labeling, advanced social analytics, multiple live platform integrations, advanced invitations & enterprise admin, email notifications, email verification & password recovery, Google sign-in.

## 5. OJT Review Alignment
Exact dates follow the official SOP (confirm Review 2 date — 24 Dec vs 26 Dec 2026 — with the coordinator):
- **Review 1 (12 Dec 2026):** Problem statement, scope, tools, timeline.
- **Review 2 (26 Dec SOP; 24 Dec 2026 only if confirmed by coordinator):** Feasibility, users, modules, process model, use cases, SRS.
- **Review 3 (09 Jan 2027):** Architecture, UML/DFD/ERD, data dictionary, API contracts — align with Stages A–C.
- **Review 4 (23 Jan 2027):** Wireframes, module design, form/report layouts — align with Stages C–G.
- **Review 5 (06 Feb 2027, midterm):** Working end-to-end Demo Mode vertical slice (Stages A–G).
- **Review 6 (13 Feb 2027):** Integrated MVP, test strategy, conditional live-adapter spike decision.
- **Review 7 (27 Feb 2027):** Regression & security test report, bug fixes, real user feedback, draft final report.
- **Review 8 (05 Mar 2027):** Final report, source, signed logs, plagiarism report, certificate, viva.

## 6. Testing Milestones
- **Current verified baseline (`feat/stage-e-approval-workflow`):** `npm test` (**25 files, 152 tests** — unit + real PostgreSQL integration tests on `socialfusion_test`), `npm run lint`, `npm run typecheck`, and `npm run build` all passing.
- **Stage E gate (verified):** Per-target validation on create/edit/submit (`422`), approval state machine, double-approval & cancelled-post guards, forged `reviewerId`/`organizationId` protection, transaction rollback atomicity, mandatory rejection comment, reset-on-edit, and Editor/Owner/multi-workspace browser walkthrough.
- **Stage F gate:** `DemoAdapter` contract tests (`DEMO_PUBLISHED`, no fake ID/URL), adapter registry (`LIVE` never falls back to `DEMO`), idempotency, atomic claim, retry classification, UTC/DST timezone tests.
- **Stage G–H gate:** Dashboard count reconciliation against PostgreSQL, full end-to-end Demo Mode walkthrough, manual browser verification (including logout & Back button), responsive/accessibility checks.

## 7. Definition of Done
Feature works end-to-end with persisted state; server-side auth, tenant scoping, and RBAC enforced; loading/empty/error/disabled states handled; relevant tests added and run; `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` reported accurately; Demo Mode clearly labelled **“Demo — not published”**; docs updated; diff clean of secrets and unrelated edits.
