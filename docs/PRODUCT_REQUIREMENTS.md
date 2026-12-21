# SocialFusion — Product Requirements Document

**Status:** Aligned Draft v0.2 (21 Dec 2026) · **Source of truth:** `main` repository state + frozen semester MVP.  
See [docs/OJT_PROJECT_BLUEPRINT.md](OJT_PROJECT_BLUEPRINT.md) for academic review context and [docs/FEATURE_ROADMAP.md](FEATURE_ROADMAP.md) for build order.

## 1. Product Vision
SocialFusion is a multi-tenant SaaS workspace that lets small teams, student groups, creators, and small agencies plan, review, schedule, and track social media content across multiple accounts from one place using **official platform APIs only**.

Differentiators for the semester MVP:
- **Auditable workflow:** organization-scoped roles, per-target validation, approvals, scheduling, and execution history.
- **Honest status reporting:** never fake success; simulated runs execute through `DemoAdapter`, persist as `DEMO_PUBLISHED`, and always display **“Demo — not published”**.

## 2. Target Users (Personas)
| Persona | Needs | Mapped Role / Capability |
|---|---|---|
| Workspace owner | Create/configure organization, oversee members, accounts, and content | `OWNER` |
| Operations / agency manager | Manage accounts, team, content, and approvals | `ADMIN` |
| Social media manager / writer | Draft posts, attach media, submit for approval, view schedule | `EDITOR` |
| Approver | Review pending posts and approve/reject with comments | Capability `post:approve` (`OWNER` / `ADMIN`; **not** a stored role) |
| Stakeholder / client | Read-only visibility into content, calendar, and workflow status | `VIEWER` |

## 3. User Problems
1. Disconnected tools, chats, and spreadsheets for planning and approvals.
2. Different content constraints per platform (text length, media type/count).
3. No controlled approval gate before content is scheduled or published.
4. Scattered media references.
5. Unclear distinction between draft, scheduled, failed, simulated, and published outcomes.

## 4. Semester MVP Functional Requirements (Frozen Scope — 11 Core Items)

Status legend: **Implemented** (in code on `main`), **Verified** (backed by Step 1/2 evidence), **Planned** (not yet built).

| ID | MVP Item | Requirement | Status on `main` (21 Dec 2026) |
|---|---|---|---|
| FR-01 | Authentication | Email/password registration & login (Auth.js v5 Credentials + JWT, `bcryptjs` cost 12, Zod 10–128 chars), logout, protected routes, DB user revalidation. | Implemented; DB/unit/HTTP verified (manual browser logout click-through pending) |
| FR-02 | Organization / workspace creation & switching | Create `Organization` (creator becomes `OWNER`), switch active organization via verified membership (`sf_active_org` is a preference only). | Implemented; unit tested (full browser check pending) |
| FR-03 | Multi-tenant isolation | Scope all reads/writes to verified `organizationId`; composite FKs where defined; deny foreign ID access without leaking existence. | Partial (DAL + schema composite FKs in place; hostile-ID integration suite pending on `main`) |
| FR-04 | Four-role RBAC | Enforce `OWNER`, `ADMIN`, `EDITOR`, `VIEWER` server-side via `src/lib/permissions.ts`; `Approver` is the `post:approve` capability on `OWNER`/`ADMIN`. | Implemented; unit tested |
| FR-05 | Demo social accounts | Add clearly labelled `DEMO` accounts (no OAuth tokens, gated by `DEMO_MODE_ALLOWED=true`) and show truthful connection status. | Planned (schema ready) |
| FR-06 | Post composer | Create/edit drafts with base text, optional title, target account selection, optional per-target text overrides, and media references. | Planned (schema ready) |
| FR-07 | Per-platform content validation | Validate each `PostTarget` independently before approval/scheduling; surface actionable per-target errors. | Planned |
| FR-08 | Approval workflow | Submit valid drafts (`PENDING_APPROVAL`), approve/reject with comment (mandatory on reject), record actor & timestamp, reset approval after material edits. | Planned (schema ready) |
| FR-09 | Scheduling | Schedule/reschedule/cancel by state & permission rules; store unambiguous UTC instant and preserve IANA timezone for display. | Planned (`scheduledAt` column ready; timezone field planned) |
| FR-10 | `DemoAdapter` execution | Execute due `DEMO` targets through the same adapter contract as future live providers; persist `DEMO_PUBLISHED` (no fake ID/URL), visibly labelled **“Demo — not published”**; idempotency keys, bounded retries on transient errors, attempt history. | Planned (enum `DEMO_PUBLISHED` ready; `PublishAttempt` model planned) |
| FR-11 | Calendar & status dashboard | Month/list calendar (filters by account/status/date) and dashboard showing **persisted internal workflow counts** (drafts, pending approval, upcoming, failures, connection health, demo vs live split). | Dashboard shell implemented; calendar & live counts planned |

### Supporting MVP Quality Items (Included as Time Allows)
- Basic media reference management (metadata, tags, safe delete check when referenced by posts; local/fixture metadata works without Cloudinary).
- Lightweight in-app audit/activity history for approvals and publish attempts (depends on planned `AuditLog` / `PublishAttempt` models).
- In-app notifications for approval requests and failures (optional polish after core flow works).

## 5. Deferred & Future Scope (Out of Semester MVP)
Moved out of MVP to keep delivery achievable and honest:
- **Billing & subscriptions** (Stripe, plans, entitlements)
- **Unified inbox & DMs** (comments, replies, message threads)
- **Social listening** & brand monitoring
- **AI caption / hashtag generation**
- **Mobile applications** (native iOS/Android)
- **White-label functionality** & custom domains
- **Advanced social analytics** (cross-platform metrics sync, PDF/CSV exports, scheduled email reports)
- **Multiple live platform integrations** (at most **one** conditional live adapter after proof of access; no guaranteed simultaneous publishing to all 5 platforms)
- **Advanced invitations & enterprise administration** (expiring invite emails, SSO/SAML, complex org policies)
- **Email notifications** (transactional emails, digests)
- **Email verification & password recovery** (not implemented in Step 2)
- **Google sign-in / external OAuth login**

> Internal workflow counts on the dashboard (FR-11) remain **in MVP**; only external social metrics syncing and advanced analytics are deferred.

## 6. Non-Functional Requirements
| Area | Requirement | Current State |
|---|---|---|
| Security | Server-side authz; `bcryptjs` hashing; Zod validation; `HttpOnly`/`SameSite=Lax` JWT cookie (`Secure` over HTTPS); server-only secrets; no tokens in logs/client; rate limiting (planned) | Core auth implemented & verified; rate limiting & live HTTPS cookie test pending |
| Tenant isolation | `organizationId` on all tenant rows; verified membership checks; composite FKs; automated cross-tenant tests | Schema FKs & DAL ready; hostile-ID integration suite pending on `main` |
| Reliability | Atomic claim, idempotency keys, bounded retries for transient errors only, no blind retry of uncertain live publishes | Planned with FR-10 |
| Performance (targets) | p95 < 500 ms for local reads; calendar renders 500 items < 2 s (targets to measure, not guarantees) | Not measured yet |
| Maintainability | Modular monolith, Next.js 16, TypeScript strict, ESLint, Vitest | Active (`npm run lint`, `typecheck`, `test`, `build` green) |
| Accessibility | Semantic HTML, keyboard access, labelled forms, clear error/empty/loading states; WCAG 2.1 AA target | Core auth forms implemented; ongoing check per screen |
| Portability | Docker Compose for local PostgreSQL 16; Redis/BullMQ & Cloudinary remain optional/conditional | Local PostgreSQL 16 verified |

## 7. Platform Constraints (Re-verify Before Any Live Integration)
> API rules, quotas, scopes, and pricing change frequently. **Do not assume live access without a dated proof-of-access spike.**

| Platform | Constraint / Risk | Semester Plan |
|---|---|---|
| LinkedIn | Self-serve `w_member_social` covers personal profile posting only; company pages require partner approval. | Best candidate *if* one conditional live adapter is attempted; otherwise Demo Mode |
| YouTube | Data API v3 OAuth + upload quota; unverified API projects force uploads private. | Demo Mode (conditional stretch only) |
| Instagram | Business/Creator professional accounts + Meta app permissions/review path. | Demo Mode (conditional stretch only) |
| Facebook | Pages only; `pages_manage_posts` / `pages_read_engagement` require Meta review for outside users. | Demo Mode (conditional stretch only) |
| X | Paid API tier required for posting. | Demo Mode by default |

## 8. Success Criteria (Semester MVP)
End-to-end verified journey in Demo Mode:
1. Register / sign in and land on an isolated `Organization` workspace (`OWNER`).
2. Verify another user/organization cannot access foreign records by guessing IDs.
3. Add a clearly labelled `DEMO` social account.
4. Compose a post with target overrides and validate each target.
5. Submit for approval and approve/reject with a comment (material edit resets approval).
6. Schedule, reschedule, or cancel using UTC storage + IANA timezone display.
7. Execute due `DEMO` targets once through `DemoAdapter` as `DEMO_PUBLISHED` (**“Demo — not published”**), with no fake ID or URL.
8. Inspect accurate persisted workflow counts on the calendar and status dashboard.

## 9. Open Questions
See [docs/SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) §9 for settled vs open technical decisions.
