---
name: socialfusion-engineering
description: Implements and maintains SocialFusion's multi-tenant social media planning SaaS. Use for feature development, architecture, Prisma/PostgreSQL, authentication, RBAC, organization isolation, post composer, approvals, calendar, scheduling, Demo Mode, publishing adapters, testing, and UI. Do not use for unrelated repositories or generic coding tasks.
---

# SocialFusion Engineering

## Mission

Build SocialFusion into a secure, demonstrable, end-to-end semester MVP. Prioritize a working and auditable content workflow over a broad but incomplete list of social integrations.

The required demo journey is:

**Register/sign in → create/select organization → create a demo social account → compose a post → validate targets → request approval → approve/reject → schedule → execute through DemoAdapter → inspect calendar, dashboard, and execution history.**

The project must work without social-platform credentials. Live integrations are conditional stretch work, not a prerequisite for a successful MVP.

## Read before acting

Before substantial changes, inspect the current implementation and read:
- `AGENTS.md`
- `README.md`
- `docs/OJT_PROJECT_BLUEPRINT.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/DATABASE_DESIGN.md`
- `docs/API_DESIGN.md`
- `docs/FEATURE_ROADMAP.md`

The docs are plans, not proof that code exists. Confirm every file, route, service, and migration in the repository. Check git status/diff and preserve unrelated user changes.

For Next.js APIs, read the installed Next.js 16 documentation under `node_modules/next/dist/docs/` before coding. Follow the Next.js-generated instructions in the root `AGENTS.md`.

## Baseline and architectural constraints

Root `AGENTS.md` is the highest-priority project instruction and takes precedence over all skills. Do not duplicate its global rules here; apply specialist skills for deep domain guidance:
- `socialfusion-tenant-security` for auth, organization scope, roles, secrets, and cross-tenant tests.
- `socialfusion-publishing-workflow` for composer, approval, scheduling, `DemoAdapter`, retries, and provider integrations.
- `socialfusion-frontend-experience` for pages, forms, responsive UI, accessibility, and Demo transparency.
- `socialfusion-ojt-delivery` for academic reports, review packs, diagrams, and evidence integrity.

Current facts on `main` (21 Dec 2026):
- Next.js 16 App Router, React 19, TypeScript strict, Tailwind CSS 4, Radix/shadcn-style, Lucide, React Hook Form, Zod 4, Prisma 7 (`@prisma/adapter-pg`), PostgreSQL 16, Auth.js v5 Credentials + JWT sessions (7-day `maxAge`), `bcryptjs` cost 12, Vitest 5, npm.
- Key paths: `prisma/schema.prisma`, `prisma.config.ts`, `src/auth.ts`, `src/lib/dal.ts`, `src/lib/permissions.ts`, `src/config/env.ts`, `src/proxy.ts`, `src/app/`, `src/components/`, `src/features/`, `src/services/`, `src/schemas/`.
- Data model names: `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media`, `Approval`, `AnalyticsSnapshot`. Do not introduce duplicate `Workspace`/`Membership`/`MediaAsset` models.
- Roles: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`. `Approver` is the `post:approve` capability on `OWNER`/`ADMIN`, not a stored role.
- Conditional/optional (not integrated): Redis/BullMQ, Cloudinary, and live platform OAuth. Do not add them without proving need and feasibility.

## Core product invariants

1. SocialFusion is a multi-tenant workspace for content planning, platform-specific variants, approvals, scheduling, and truthful execution records.
2. Every organization-owned record and operation is scoped to a verified organization membership.
3. Every post target has its own account, status, provider result, and failure details. A multi-target post can partially succeed.
4. Demo outcomes are not real publication.
5. Live publishing uses official APIs only. Never scrape, automate browser sessions, or bypass scopes, platform reviews, quotas, rate limits, or terms.
6. Internal workflow counts can be shown without a provider integration. Social metrics (followers, impressions, likes, etc.) must never be fabricated.
7. MVP completion is judged by a reliable end-to-end Demo Mode flow and the OJT evidence, not by the number of platform logos shown in the UI.

## Security: organization isolation and RBAC

This is a hard requirement, not a later polish task.

For every protected read or mutation:
1. Resolve the authenticated session on the server.
2. Resolve the target organization from the route/context.
3. Verify the user has an active `OrganizationMember` record for that organization.
4. Enforce the role permission on the server.
5. Validate input with Zod.
6. Call the domain service with trusted context.
7. Scope every query and nested write with `organizationId`.

Never treat a client-supplied `organizationId`, organization slug, account ID, post ID, or media ID as proof of authorization. UI visibility checks are cosmetic; server authorization is mandatory.

Use Prisma composite relations already present in the schema where possible. Do not serialize credentials or encrypted token fields to clients. Secrets and OAuth tokens remain server-side; never log them. Protect OAuth state against replay and bind it to the initiating user and organization. Use transactions for multi-record changes.

Add hostile cross-tenant tests for reading, editing, deleting, targeting a social account, referencing media, viewing approvals, calendar queries, and nested relations. Test each role's allowed and denied operations.

## Product modules

### Identity and organizations
- Email/password registration and login with Auth.js v5 Credentials + JWT sessions (`src/auth.ts`), `bcryptjs` hashing, and DB user revalidation in `src/lib/dal.ts`.
- Create/select `Organization` (`OWNER` assigned on creation). Roles: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`; `Approver` is the `post:approve` capability (`OWNER`/`ADMIN`).
- Re-check membership server-side on protected requests; `sf_active_org` is a preference only.

### Social account connections
- Support metadata for YouTube, Instagram, Facebook Pages, LinkedIn, and X.
- Every account has a distinct immutable `LIVE` or `DEMO` mode.
- Allow creating demo accounts without OAuth when `DEMO_MODE_ALLOWED=true`.
- Demo accounts never store OAuth tokens.
- Show genuine connection health. Do not invent a connected state.
- Add a real OAuth provider only after confirming credentials, app mode, scopes, callback URLs, test account access, review requirements, quota, and publishing permissions.

### Composer and validation
- Create/edit a base post and select one or more social account targets.
- Support optional title, text, media references, scheduled time, timezone, and per-target content overrides.
- Validate each target independently. Show which target failed and how to correct it.
- Keep provider-specific limits/capabilities in adapter/configuration code, not duplicated across UI components.
- Do not permit scheduling when required validation or approval is incomplete.
- A material edit after approval invalidates the previous approval.

### Approval
- Submit a draft for review.
- Authorized reviewer approves or rejects with a persisted decision, actor, timestamp, and comment.
- Rejection requires a comment.
- Editing material content resets approval.
- Enforce permissions in the service/API, not only in buttons.

### Scheduling and execution
- Support schedule, reschedule, cancel, and publish-now only where state and permission allow.
- Enforce transitions in a domain state machine/service.
- Store the exact scheduled instant in UTC; preserve IANA timezone for input and display.
- Test timezone conversion and daylight-saving boundaries.
- Process each target independently.
- Use stable idempotency keys, atomic job claims, bounded retries, and persisted attempt history.
- Retry only transient/rate-limited errors. Do not blindly retry permanent failures or uncertain outcomes after a worker crash.
- If a durable worker/queue is unavailable in the deployment environment, use a clearly documented database-backed scheduler rather than pretending an ephemeral request is a persistent worker.
- PostgreSQL remains the source of truth; a Redis queue requires recovery/sweeper behavior so queued schedules are not lost.

### DemoAdapter — mandatory MVP path

Demo Mode is a real end-to-end adapter implementation, not a UI-only mock.

- Use the same adapter contract as live providers.
- Resolve `DEMO` accounts only to DemoAdapter.
- Record the attempted payload/result safely and persist per-target status.
- Use a distinct terminal state such as the existing `DEMO_PUBLISHED`.
- Show the exact user-facing label **“Demo — not published”** anywhere the result appears, including details, dashboard, calendar, activity, and exports.
- Never set a demo target or aggregate post to real `PUBLISHED`.
- Never invent a platform post ID or public URL for a demo result.
- A LIVE account must never silently fall back to DemoAdapter.

### Calendar and dashboard
- Derive all counts/items from persisted records.
- Provide calendar/list views, filters by account/status/date, and eligible scheduled-item rescheduling.
- Keep UI changes synchronized with persisted schedule and queue state.
- Distinguish live, demo, failed, partially failed, pending approval, and scheduled outcomes.
- Dashboard includes draft/pending/upcoming/failure/connection-health summaries.
- Only show genuine platform analytics if an authorized integration has actually ingested them.

### Media
- Enforce size, MIME, and media-type checks.
- Use signed, server-authorized uploads if Cloudinary is configured.
- Store organization scope, uploader, metadata, tags, and references.
- Block or warn before deleting media referenced by posts.
- Keep provider secrets out of client bundles.

### Audit and notifications
- Audit sensitive actions such as role changes, account connect/disconnect, approvals, schedule changes, and deletion.
- Notifications are user- and organization-scoped, link to the affected record, and reflect real persisted events.
- Do not let notifications delay the core workflow.

## Architecture pattern

Keep responsibilities separated:

**Route handler → auth/tenant/permission guard → Zod validation → domain service → Prisma/repository or platform adapter.**

- Keep route handlers thin.
- Put state transitions, approval rules, and scheduling rules in domain services.
- Keep UI components free of Prisma and server-only modules.
- Use Server Components for read-first screens; Client Components only for interactivity.
- Reuse the existing design system and feature structure.
- Use typed, sanitized errors. Handle loading, empty, error, disabled, success, and permission-denied states.
- Avoid giant components, dead buttons, placeholder links, fake charts, and hardcoded operational metrics.

## Build sequence (aligned with `docs/FEATURE_ROADMAP.md`)

- **A. Foundation and authentication** *(implemented; DB/unit/HTTP verified; manual browser logout check pending)*
- **B. Tenant isolation and permissions** *(DAL + RBAC implemented; hostile-ID cross-tenant integration tests pending on `main`)*
- **C. Social account Demo Mode** — demo account creation, account list, honest connection status
- **D. Composer and media references** — base post, targets, overrides, per-target validation, media metadata
- **E. Approval** — submit, approve/reject with required reject comment, reset on material edit
- **F. Scheduling and `DemoAdapter`** — UTC + IANA timezone, adapter contract, `DEMO_PUBLISHED`, idempotency, retries, attempt history
- **G. Calendar and dashboard** — calendar/list filters, reschedule, persisted internal workflow counts
- **H. Testing and report completion** — regression, cross-tenant security tests, E2E walkthrough, accessibility/responsive polish, docs, OJT report

Conditional live integration (at most one provider) follows proof of access after **A–G** work end-to-end in Demo Mode. Cut deferred items (billing, inbox/DMs, social listening, AI captions, mobile apps, white-label, advanced analytics, extra live integrations, advanced invitations, email notifications) before core workflow, tenant isolation, or Demo Mode.

## Testing and verification

Use the scripts configured in `package.json`:
- `npm test` (Vitest 5 — unit tests + PostgreSQL integration tests against `socialfusion_test`)
- `npm run lint`
- `npm run typecheck`
- `npm run build`
- `npm run db:generate`
- `npm run db:deploy` / `npm run db:migrate`

Report exact command results. Never claim an unrun or manual browser test passed.

## Definition of done

A feature is complete only when:
- the actual user flow works and persists correctly;
- tenant authorization and server-side role checks are enforced;
- validation and failure states are usable;
- relevant tests are added and run;
- lint/typecheck/build results are reported honestly;
- Demo Mode is never presented as real publication;
- docs are updated for schema, API, setup, or architecture changes;
- the final diff contains no secrets, generated artifacts, unrelated refactors, or accidental dependency churn.

## Execution behavior

For a task, inspect code first, identify affected modules and risks, implement the smallest complete vertical slice, run relevant checks, inspect the diff, and report what changed and what remains blocked. Do not stop at a plan when implementation is requested. Do not rewrite unrelated parts of the app to make a feature fit your preferred architecture.
