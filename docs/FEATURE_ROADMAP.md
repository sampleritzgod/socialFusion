# SocialFusion — Feature Roadmap

**Status:** Release audit alignment (28 Dec 2026, local `main`).
Tracks implemented & verified work honestly apart from external credential gates and planned/deferred stages. Forward stage numbering follows **Master Product Blueprint v1.0**; historical labels (`A–E`, `F1`, and legacy planned labels `F2`, `G`, `H`) are preserved transparently below.

## 1. Core Build Order & Current Status

| Stage | Scope | Status (28 Dec 2026) | Verification Level |
|---|---|---|---|
| **A. Foundation & Authentication** | Next.js 16 + Prisma 7 + PostgreSQL, Auth.js v5 Credentials (`bcryptjs` cost 12) + JWT, protected routes, DB user revalidation. | **Implemented** | Automated tests pass locally. Read-only migration status is up to date on the configured local Neon target; Production target unverified. *Live HTTPS cookie check pending.* |
| **B. Tenant Isolation & RBAC** | `Organization` / `OrganizationMember`, 4-role RBAC (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`), `src/lib/tenant.ts`, composite FKs, `_MediaToPost` same-org trigger. | **Implemented** | Previously verified against `socialfusion_test` (11 hostile-ID tests); re-run locally requires running Docker PostgreSQL. |
| **C. Google Auth & Meta OAuth Connections** | Auth.js v5 Google OAuth (`AuthAccount`, explicit linking, no auto-linking); Facebook Pages OAuth (`pages_show_list`, `pages_read_engagement`, PKCE S256, Page selector, optional `publish_upgrade` for `pages_manage_posts`); Instagram Login (`instagram_business_basic`, Business/Creator only); AES-256-GCM encryption; `OAuthState`. | **Implemented** | Automated unit/mocked-fetch tests verified. *Instagram credentials unset locally; external Meta App Review required for public users.* |
| **D1. Media Library** | Upload/list/preview/search/filter/safe-delete for JPEG, PNG, WebP (max 10 MB; SVG rejected; magic-byte validation); Cloudinary + local dev fallback + `409` delete guard. | **Implemented** | Automated tests passing; Cloudinary configured in `.env`. |
| **D2. Posts & Unified Publish Experience (Stage 2)** | Single-screen responsive composer (`post-composer-dialog.tsx`), eligible account multi-select with connection & publish-capability badges, single Original caption + isolated per-platform `contentOverride` (`composer-state.ts`, future AI seam only — no fake Generate button), inline compact media upload + library picker, platform-aware approximation previews (`platform-preview-card.tsx`), inline per-platform validation, direct `Save draft` / `Submit for approval`, dynamic platform filter options. | **Implemented** | Automated unit tests (`composer-state.test.ts`), `typecheck`, `lint`, and `build` passing. *Manual browser responsive check not run in this verification gate.* |
| **D3. Content Calendar** | Monthly Sun–Sat grid, selected-date panel, unscheduled drafts panel, filters, timezone-safe `YYYY-MM-DD` bucketing, composer/detail reuse. | **Implemented** | Automated unit tests passing. |
| **E. Approval Workflow** | Transactional `DRAFT | REJECTED → PENDING_APPROVAL → APPROVED / REJECTED`, `withdraw`, mandatory reject comment, validation gate on submit (`422`), material-edit reset, preserved history, live dashboard `Pending approvals` count. | **Implemented** | Route & unit tests passing; DB integration tests await local Docker Postgres re-run. |
| **Platform Integration Foundation** | Platform-agnostic registry (`src/services/platforms/registry.ts`), `facebook.ts`, `instagram.ts`, fail-closed `planned-adapter.ts` (`linkedin.ts`, `youtube.ts`, `x.ts`), unified capability badges in Channels & Publish. | **Implemented** | Automated unit tests (`platform-integration-foundation.test.ts`) passing. |
| **F1. Facebook Publishing** | `POST /api/posts/[id]/publish`, `facebook-publisher.ts`, `publish-service.ts`, migration `20261224010000_stage_f1_facebook_publishing` (`PublishAttempt`, `SocialAccount.pageTasks`). Supports text, link, and single image; enforces `post:publish` (`OWNER`/`ADMIN`), `pages_manage_posts` + `CREATE_CONTENT`, approval gate, 2-phase atomic claims, `UNCERTAIN` checks, per-target failure handling, and bounded retry classification. | **Implemented** | Automated and mocked-provider coverage passes. A prior branch recorded live smoke tests; this release audit did not repeat them. Production app review and credentials are unverified. |
| **Stage 3. AI Content Intelligence** | Organization-scoped `BrandVoice` profile, isolated OpenAI-compatible server-side provider, atomic daily quota and metadata-only usage log, strict output validation, and explicit review/apply UI. | **Implemented** | Automated tests pass. AI provider credentials are not configured locally; no live AI request was made. |
| **Stage 4. Lightweight Media Adaptation** | Sharp image adaptation, preset crops, interactive dialog, derivative provenance, and same-org trigger. Original asset is preserved. | **Implemented** | Automated tests pass. Production Cloudinary and manual browser checks were not performed in this release audit. |
| **Stage 5. Publishing Engine Foundation & Hardening** | Idempotency, dispatch fencing, stale-claim recovery, retry classification, persistence-failure evidence preservation, and guarded parent status transitions. | **Implemented** | Current automated suite passes, including publishing integration tests on the isolated local test database. No live provider request was made in this audit. |
| **Stage 6. Facebook Publishing Verification** | Historical end-to-end verification of the Stage F1/5 publisher. | **Needs revalidation** | Earlier branch notes describe a disposable-page live test, but this audit did not verify its provider or database evidence. Do not treat it as current release evidence. |
| **Stage 7. Instagram Live Publishing** | Single-image Instagram feed publishing via official **Instagram API with Instagram Login** (`graph.instagram.com`, `v25.0`). Adds `instagram_business_content_publish` OAuth grant + `?intent=publish_upgrade` (strict granted-scope check), `instagram-publisher.ts` (`content_publishing_limit` preflight, HTTPS/Cloudinary fail-closed guard, Sharp PNG/WebP → JPEG temporary derivative conversion + cleanup, container create + bounded status polling, `onBeforeDispatch` fencing before `media_publish`, best-effort permalink fetch), honest account capability states, and full reuse of Stage 5/6 engine. **No Prisma schema changes.** | **Implemented** | Automated unit, mocked-provider, Sharp JPEG conversion, hardening, and local `socialfusion_test` PostgreSQL integration tests passing. **External live Instagram smoke test: BLOCKED** (`META_INSTAGRAM_APP_ID`/`SECRET` unset locally; no disposable Professional test account). |
| **Stage 8 (historical label: F2). Reliable Scheduling and Queue Workers** | Scheduled UTC instant + IANA timezone column (`Post.scheduledTz`), durable DB/queue sweeper, retries, cancel/reschedule. | **Planned** | Not implemented yet. |
| **Later (legacy label: G). Analytics Sync & Expanded Dashboard** | Real provider metrics ingestion, historical trends, notification/audit views. | **Planned** | Internal persisted workflow counts live on Overview; external analytics not implemented. |
| **Release Gate (legacy label: H). Hardening, Browser QA & Release Readiness** | Rate limiting on auth/publish routes, full local Postgres integration re-run, manual desktop/mobile E2E walkthrough, safe live test-Page smoke test, OJT report pack. | **Pending** | Open items tracked below. |

## 2. Platform Availability Matrix

| Platform | Connect | Verify Health | Live Publish | Analytics | State |
|---|:-:|:-:|:-:|:-:|---|
| **Facebook Pages** | Implemented | Implemented | Implemented (text/link/single image; gated on `pages_manage_posts` + `CREATE_CONTENT`) | Unavailable | Code and automated tests verified; production Meta review and live readiness unverified |
| **Instagram** | Implemented | Implemented | Implemented (single-image feed via Instagram Login; gated on `instagram_business_content_publish` + Professional account + config) | Unavailable | **Automated/mocked verified** (Stage 7); live smoke test blocked (credentials unset locally) |
| **LinkedIn** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |
| **YouTube** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |
| **X** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |

## 3. Strict Scope Boundary (Deferred / Later Stages)
Do not implement until explicitly scheduled as separate stages:
- Instagram Reels, Stories, video, and carousel publishing
- LinkedIn, YouTube, and X integrations
- AI image generation, AI background removal, AI image enhancement, video trimming/editing/subtitles
- Reliable scheduling / Redis + BullMQ workers (**Stage 8**)
- External analytics synchronization / Performance Coach
- Payment / billing integration / AI credit purchasing
- Unified inbox/DMs, social listening, mobile apps, white-labeling, advanced invitations, email notifications

## 4. Verification Gates (28 Dec 2026)
- **Code & build gate (`main`):** `npm run lint`, `npm run typecheck`, `npm test` (37 files / 221 tests), and `npm run build` passed in this checkout.
- **Database check:** Read-only migration status reports 8 migrations applied on the configured local Neon target. Production database target remains unknown.
- **External live Facebook gate:** Not run in this release audit. Meta App Review status is unknown.
- **External live Instagram gate:** **BLOCKED** — requires configured `META_INSTAGRAM_APP_ID` / `META_INSTAGRAM_APP_SECRET` / `META_INSTAGRAM_REDIRECT_URI`, a dedicated disposable Instagram Professional test account with `instagram_business_content_publish`, and a Cloudinary-hosted HTTPS JPEG test image.
- **Browser QA gate:** **BLOCKED** for authenticated `/accounts` and `/posts` (browser session requires interactive login). `/login` verified clean in desktop/mobile and light/dark modes with zero console/network errors.
- **AI provider smoke test:** **BLOCKED** (`AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` unset locally).
