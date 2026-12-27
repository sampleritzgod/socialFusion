# SocialFusion — Feature Roadmap

**Status:** Aligned v0.3 (26 Dec 2026, `feat/stage-f1-facebook-publishing`).  
Tracks implemented & verified work honestly apart from external credential gates and planned/deferred stages.

## 1. Core Build Order & Current Status

| Stage | Scope | Status (26 Dec 2026) | Verification Level |
|---|---|---|---|
| **A. Foundation & Authentication** | Next.js 16 + Prisma 7 + PostgreSQL, Auth.js v5 Credentials (`bcryptjs` cost 12) + JWT, protected routes, DB user revalidation. | **Implemented** | Automated tests + Neon migrations verified. *Live HTTPS cookie check pending.* |
| **B. Tenant Isolation & RBAC** | `Organization` / `OrganizationMember`, 4-role RBAC (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`), `src/lib/tenant.ts`, composite FKs, `_MediaToPost` same-org trigger. | **Implemented** | Previously verified against `socialfusion_test` (11 hostile-ID tests); re-run locally requires running Docker PostgreSQL. |
| **C. Google Auth & Meta OAuth Connections** | Auth.js v5 Google OAuth (`AuthAccount`, explicit linking, no auto-linking); Facebook Pages OAuth (`pages_show_list`, `pages_read_engagement`, PKCE S256, Page selector, optional `publish_upgrade` for `pages_manage_posts`); Instagram Login (`instagram_business_basic`, Business/Creator only); AES-256-GCM encryption; `OAuthState`. | **Implemented** | Automated unit/mocked-fetch tests verified. *Instagram credentials unset locally; external Meta App Review required for public users.* |
| **D1. Media Library** | Upload/list/preview/search/filter/safe-delete for JPEG, PNG, WebP (max 10 MB; SVG rejected; magic-byte validation); Cloudinary + local dev fallback + `409` delete guard. | **Implemented** | Automated tests passing; Cloudinary configured in `.env`. |
| **D2. Posts & Unified Publish Experience (Stage 2)** | Single-screen responsive composer (`post-composer-dialog.tsx`), eligible account multi-select with connection & publish-capability badges, single Original caption + isolated per-platform `contentOverride` (`composer-state.ts`, future AI seam only — no fake Generate button), inline compact media upload + library picker, platform-aware approximation previews (`platform-preview-card.tsx`), inline per-platform validation, direct `Save draft` / `Submit for approval`, dynamic platform filter options. | **Implemented** | Automated unit tests (`composer-state.test.ts`), `typecheck`, `lint`, and `build` passing. *Manual browser responsive check not run in this verification gate.* |
| **D3. Content Calendar** | Monthly Sun–Sat grid, selected-date panel, unscheduled drafts panel, filters, timezone-safe `YYYY-MM-DD` bucketing, composer/detail reuse. | **Implemented** | Automated unit tests passing. |
| **E. Approval Workflow** | Transactional `DRAFT | REJECTED → PENDING_APPROVAL → APPROVED / REJECTED`, `withdraw`, mandatory reject comment, validation gate on submit (`422`), material-edit reset, preserved history, live dashboard `Pending approvals` count. | **Implemented** | Route & unit tests passing; DB integration tests await local Docker Postgres re-run. |
| **Platform Integration Foundation** | Platform-agnostic registry (`src/services/platforms/registry.ts`), `facebook.ts`, `instagram.ts`, fail-closed `planned-adapter.ts` (`linkedin.ts`, `youtube.ts`, `x.ts`), unified capability badges in Channels & Publish. | **Implemented** | Automated unit tests (`platform-integration-foundation.test.ts`) passing. |
| **F1. Facebook Live Publishing** | `POST /api/posts/[id]/publish`, `facebook-publisher.ts`, `publish-service.ts`, migration `20261224010000_stage_f1_facebook_publishing` (`PublishAttempt`, `SocialAccount.pageTasks`). Supports text, link, and single image; enforces `post:publish` (`OWNER`/`ADMIN`), `pages_manage_posts` + `CREATE_CONTENT`, approval gate, 2-phase atomic claims, full `UNCERTAIN` attempt check, partial multi-target failure handling, rate-limit/auth/transient/permanent classification, and safe retry without re-claiming non-publishable `FAILED` targets. | **Implemented** | Automated unit/route/mocked-fetch tests passing; migration applied on Neon. **External live Facebook Page smoke test: BLOCKED** (needs dedicated safe test Page & credentials). |
| **Stage 3. AI Content Intelligence** | Organization-scoped `BrandVoice` profile (`GET/PUT /api/brand-voice`, `brand_voice:manage` RBAC), isolated OpenAI-compatible server-side provider (`src/services/ai/ai-provider.ts`), `POST /api/ai/captions`, atomic daily quota (`AiDailyQuota`) + metadata-only `AiUsageLog`, strict Zod output validation, untrusted-data prompt boundary, compact `BrandVoicePanel`, and explicit review/apply UI in `PostComposerDialog` (no auto-save, no auto-publish). | **Implemented** | Automated unit, mocked-provider, and route tests passing; migration `20261226010000_stage_3_ai_content_intelligence` applied on Neon. **Real AI API smoke test: BLOCKED** (`AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL` unset). |
| **Stage 4. Lightweight Media Adaptation** | Sharp server-side processor (`image-processor.ts`), `POST /api/media/[id]/adapt`, presets (`Original`, `Square 1:1`, `Portrait 4:5`, `Landscape 16:9`, `Vertical 9:16`, `Wide 1.91:1`), interactive drag/slider/zoom `MediaAdaptDialog` inside existing Media Library, derivative provenance (`sourceMediaId`, `aspectPreset`, same-org trigger `enforce_media_source_same_org_trigger`). Original asset always preserved. | **Implemented** | Automated Sharp/unit/route tests passing; migration `20261227010000_stage_4_media_adaptation` applied on Neon. *Live Cloudinary & manual browser checks not executed in this environment.* |
| **F2. Automatic Scheduling & Queue Workers** | Scheduled UTC instant + IANA timezone column (`Post.scheduledTz`), durable DB/queue sweeper, retries, cancel/reschedule. | **Planned** | Not implemented yet. |
| **G. Analytics Sync & Expanded Dashboard** | Real provider metrics ingestion, historical trends, notification/audit views. | **Planned** | Internal persisted workflow counts live on Overview; external analytics not implemented. |
| **H. Hardening, Browser QA & Release Readiness** | Rate limiting on auth/publish routes, full local Postgres integration re-run, manual desktop/mobile E2E walkthrough, safe live test-Page smoke test, OJT report pack. | **Pending** | Open items tracked below. |

## 2. Platform Availability Matrix

| Platform | Connect | Verify Health | Live Publish | Analytics | State |
|---|:-:|:-:|:-:|:-:|---|
| **Facebook Pages** | Implemented | Implemented | Implemented (text/link/single image; gated on `pages_manage_posts` + `CREATE_CONTENT`) | Unavailable | Live smoke test blocked (needs dedicated safe test Page) |
| **Instagram** | Implemented | Implemented | Unavailable | Unavailable | Credentials unset locally; publishing not started |
| **LinkedIn** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |
| **YouTube** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |
| **X** | Unavailable | Unavailable | Unavailable | Unavailable | Planned placeholder only |

## 3. Strict Scope Boundary (Deferred / Later Stages)
Do not implement until explicitly scheduled as separate stages:
- Instagram live publishing
- LinkedIn, YouTube, and X integrations
- AI image generation, AI background removal, AI image enhancement, video trimming/editing/subtitles
- Automatic background scheduling / Redis + BullMQ workers
- External analytics synchronization / Performance Coach
- Payment / billing integration / AI credit purchasing
- Unified inbox/DMs, social listening, mobile apps, white-labeling, advanced invitations, email notifications

## 4. Verification Gates
- **Code & build gate (`feat/stage-f1-facebook-publishing`):** `npm run typecheck`, `npm run lint`, `npm run build`, and all 22 unit/route test files (including `composer-state.test.ts`, `platform-integration-foundation.test.ts`, `facebook-publisher.test.ts`, `publishing-routes.test.ts`).
- **Database integration gate:** Run all 10 PostgreSQL integration test files against local `socialfusion_test` (requires Docker PostgreSQL running on `127.0.0.1:5432`; never point tests at Neon).
- **External live Facebook gate:** Execute a single text/image smoke test strictly against a **dedicated test Facebook Page** with confirmed `pages_manage_posts` and `CREATE_CONTENT` capability. Verify real `platformPostId`, `platformPostUrl`, and `PublishAttempt` persistence, then clean up test post.
- **Browser QA gate:** Manual desktop & mobile walkthrough of Stage 2 Unified Publish, approval flow, honest capability badges, light/dark modes, and logout/Back-button behavior.
