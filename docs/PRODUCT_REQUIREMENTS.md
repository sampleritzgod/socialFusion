# SocialFusion — Product Requirements Document

Status: Draft v0.1 (for review) · Source: project proposal PDF + kickoff brief

## 1. Product Vision
SocialFusion is a multi-tenant SaaS that lets businesses, agencies and creators manage several social accounts from one workspace: compose once, schedule, publish through **official platform APIs only**, collaborate with approvals, and see performance in one place.

Positioning: match core Buffer-style features (calendar, multi-account publishing, basic analytics) and differentiate with **workflow** (roles, approvals, unified media library) and **honest status reporting** (never fake success; explicit Demo Mode).

## 2. Target Users (Personas)
| Persona | Needs | Typical role |
|---|---|---|
| Social media manager | Plan, schedule, monitor many accounts | Editor |
| Agency owner | Multiple client workspaces, approvals, oversight | Owner/Admin |
| Small business owner / creator | Simple scheduling, little time | Owner |
| Client / stakeholder | Review & approve content, view reports | Viewer / Approver |

## 3. User Problems
1. Too many disconnected tools and logins.
2. Content must be re-formatted per platform; limits differ (length, media, ratios).
3. No safe approval flow before posts go live.
4. Scattered media assets.
5. Hard to see cross-platform performance.
6. Opaque failures (expired tokens, quota limits) with no clear remediation.

## 4. Functional Requirements
Priority: **M** = MVP, **S** = Should (Phase 2), **C** = Could (future).

### 4.1 Identity & Access
- FR-1 (M) Email+password sign-up/login, email verification, password reset (Auth.js).
- FR-2 (S) Google sign-in.
- FR-3 (M) Create workspace; user may belong to many workspaces.
- FR-4 (M) Invite members by email (expiring, single-use token); accept invite.
- FR-5 (M) Roles per workspace: OWNER, ADMIN, EDITOR, VIEWER. (Proposal listed Admin/Member; we use 4 roles since the RBAC matrix is cheap and a stated project objective.)
- FR-6 (M) Audit log of sensitive actions.

### 4.2 Social Account Connections
- FR-7 (M) Connect accounts via OAuth 2.0 (YouTube, LinkedIn, Facebook Pages + Instagram Business, X).
- FR-8 (M) Tokens encrypted at rest; never returned to client.
- FR-9 (M) Connection health: ACTIVE / EXPIRING / REAUTH_REQUIRED / REVOKED / DEMO.
- FR-10 (M) Automatic token refresh; user notified when re-auth is needed.
- FR-11 (M) Disconnect account (revoke token where API supports it).

### 4.3 Content & Publishing
- FR-12 (M) Composer: base text, per-platform overrides, media, target accounts, schedule time (with timezone).
- FR-13 (M) Per-platform validation (length, media type/count, aspect ratio) before scheduling.
- FR-14 (M) Post states: DRAFT → PENDING_APPROVAL → APPROVED → SCHEDULED → PUBLISHING → PUBLISHED / PARTIALLY_FAILED / FAILED / CANCELLED. Tracked per target.
- FR-15 (M) Publish now and schedule for later (scheduler is ours; most APIs lack native scheduling).
- FR-16 (M) Approval workflow: Editors submit, Admin/Owner approve/reject with comment. Workspace setting can disable approval.
- FR-17 (M) Retry with backoff for transient errors; no retry for permanent errors; manual retry button.
- FR-18 (M) Idempotent publishing (no duplicate posts on retry/worker crash).
- FR-19 (M) Store real platform post ID/URL on success; show real error on failure.
- FR-20 (S) Instagram carousels, LinkedIn multi-image, YouTube video metadata (title, privacy, thumbnail).
- FR-21 (C) Recurring/queue slots ("best time" queues), bulk CSV import.

### 4.4 Calendar & Media
- FR-22 (M) Unified calendar (month/week/list) with filters by account/status; drag-to-reschedule for SCHEDULED posts.
- FR-23 (M) Media library (upload to Cloudinary via signed upload, tags, search, reuse, delete with usage check).

### 4.5 Analytics
- FR-24 (M) Dashboard: counts by status, upcoming posts, failures, connection health (internal data — always available).
- FR-25 (S) Platform metrics sync (followers, impressions, likes, comments) via scheduled jobs; charts with Recharts; per-post and per-account views.
- FR-26 (C) CSV/PDF reports, scheduled email reports.

### 4.6 Notifications
- FR-27 (M) In-app notifications (publish failed, approval requested, token expiring).
- FR-28 (S) Email notifications.

### 4.7 Demo Mode (explicit)
- FR-29 (M) Per social account a `mode`: `LIVE` or `DEMO`. Demo accounts use a `DemoAdapter` that records the would-be request, and results are **visibly labelled "DEMO – not published"** in UI, API (`isDemo: true`) and exports. Demo posts are never shown with a real "Published" state or a fake external URL.
- FR-30 (M) Global `DEMO_MODE_ALLOWED` env flag; demo accounts can be seeded for presentations.

### 4.8 Billing (out of scope for MVP)
- FR-31 (C) Plans/limits (channels, members) with Stripe. MVP only enforces simple configurable limits (e.g. members per workspace).

## 5. Non-Functional Requirements
| Area | Requirement |
|---|---|
| Security | OAuth secrets server-side only; AES-256-GCM token encryption with key versioning; HTTPS; secure httpOnly SameSite cookies; CSRF protection; input validation (Zod); rate limiting on auth & publish endpoints; OWASP Top 10 review |
| Tenant isolation | Every tenant row has `workspaceId`; all queries go through a workspace-scoped data layer; automated cross-tenant tests |
| Reliability | At-least-once jobs + idempotent publish = effectively once; scheduled post published within 60 s of due time (target, MVP) |
| Performance | p95 API < 500 ms for non-publishing endpoints; calendar loads < 2 s for 500 posts |
| Scalability | Stateless web; workers scale horizontally; queue concurrency & per-platform rate limiters |
| Observability | Structured JSON logs (pino) with request/job IDs; job history; health endpoint; tokens/PII redacted from logs |
| Maintainability | Modular monolith, TypeScript strict, ESLint/Prettier, feature modules, ≥70% coverage on core services |
| Compliance | Respect platform ToS and rate limits; privacy policy & data deletion endpoint (needed for Meta app review); account/data deletion |
| Accessibility | WCAG 2.1 AA target for core flows |
| Portability | Docker Compose for local dev (Postgres, Redis); deployable on free/cheap tiers |

## 6. Platform Constraints (must be shown in the UI)
> Limits below come from the project proposal and change often. **Re-verify against official docs before implementation.**

| Platform | Capability | Approval / cost |
|---|---|---|
| YouTube | Video upload via Data API v3; analytics via YouTube Analytics API | Google OAuth app verification for sensitive scopes; default quota (~10k units/day; `videos.insert` is far costlier than the proposal's "1 unit" — **verify**; uploads from unverified API projects are forced private) → compliance audit needed for public uploads |
| Instagram | Business/Creator accounts linked to a FB Page; feed image/video/carousel/Reels; no Stories publishing for most apps | Meta App Review + (for non-testers) Business Verification. Dev mode works for app role users |
| Facebook | Pages only (no personal timeline) | `pages_manage_posts`, `pages_read_engagement` need App Review |
| LinkedIn | Personal profile via `w_member_social` (self-serve product "Share on LinkedIn"); Company pages require Community Management API approval | Company pages = partner approval (post-MVP) |
| X | Posting needs a paid API tier | **Paid**; treat as Demo-only unless funded |
| TikTok | Content Posting API; unaudited apps limited to private posts | Audit required; **future** |

## 7. MVP Scope
**In:** auth, workspaces, invites, 4-role RBAC, social account connect (YouTube, LinkedIn personal, Facebook Page, Instagram Business; X in Demo mode), composer with per-platform validation, media library, scheduling worker, approval workflow, calendar, status dashboard, notifications (in-app), audit log, Demo Mode, encrypted tokens, tests for core flows.

**Out:** analytics sync beyond basics, inbox/comments, AI captions, billing, TikTok, LinkedIn company pages, Stories, white-label, mobile app.

Pragmatic live-API order: LinkedIn (self-serve) → YouTube → Facebook/Instagram (dev-mode with team test accounts) → X (Demo).

## 8. Future Features
Analytics sync & reports, unified inbox, AI caption/hashtag assistant, queue/best-time posting, link shortener & UTM, TikTok, LinkedIn Pages, client approval portal (magic link), Stripe billing, webhooks/public API, white-label branding.

## 9. Success Criteria (Academic/Portfolio)
- End-to-end demo: signup → create workspace → invite → connect (live or demo) → compose → approve → scheduled publish → calendar/dashboard reflects truthful status.
- Documented architecture, test report, and security measures.

## 10. Assumptions & Open Questions
See `SYSTEM_ARCHITECTURE.md` §10 (risks and unresolved decisions).
