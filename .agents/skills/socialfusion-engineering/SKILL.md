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

Current project stack:
- Next.js 16 App Router, React 19, TypeScript strict
- Tailwind CSS 4, Radix/shadcn-style components, Lucide
- React Hook Form and Zod
- Prisma 7 and PostgreSQL
- Auth.js v5 Credentials provider with JWT sessions

Important existing paths:
- `prisma/schema.prisma`: organization, membership, social account, post, target, media, approval, analytics models
- `src/auth.ts`: Auth.js credentials/JWT wiring
- `src/lib/permissions.ts`: current role permission matrix
- `src/config/env.ts`: lazy server environment validation
- `src/app/`, `src/components/`, `src/features/`, `src/lib/`, `src/schemas/`, `src/services/`, `src/config/`
- `docs/`: product, database, API, architecture, roadmap, OJT blueprint

Preserve the established stack, directory structure, model names, conventions, and lockfile unless an explicit, documented decision authorizes a change. Do not migrate to MongoDB/Mongoose or another framework/ORM. Do not introduce microservices. Keep a modular monolith.

Use the current data model names: `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media`, `Approval`. Do not add a second Workspace/Membership model just because older proposal terminology differs.

Before adding a dependency, explain why existing packages cannot satisfy the need. Treat Redis/BullMQ, Cloudinary, and live OAuth as conditional additions; prove local and deployment feasibility first.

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
- Email/password registration and login with the existing Auth.js approach.
- Create/select organization and show memberships.
- Creator becomes OWNER.
- Roles currently modeled: OWNER, ADMIN, EDITOR, VIEWER.
- Blueprint includes an Approver persona; decide whether that is a separate role or an approval permission before changing enums.
- Membership is per organization. Re-check it server-side on protected requests.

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

## Build sequence and exit criteria

### Phase 0 — Audit and stabilize
Inspect the repo, docs, existing routes, schema, migrations, auth, environment, and UI. Verify current build status.
**Exit:** accurate gap list; current app can be run and checked where local services are available.

### Phase 1 — Identity and tenancy
Complete auth UI, organization creation/selection, membership context, server authorization, and tested role permissions.
**Exit:** user cannot read or mutate another organization's records, including via guessed IDs.

### Phase 2 — Social accounts and composer
Add demo-account creation, account list/status, post drafts, targets, overrides, and per-target validation.
**Exit:** a user can create a valid draft targeting demo accounts with persisted data.

### Phase 3 — Approval
Implement submit, approve, reject with comment, and approval reset on material edit.
**Exit:** unauthorized users cannot approve; approval history and state are persisted.

### Phase 4 — Scheduling and Demo publishing
Implement schedule/reschedule/cancel, adapter contract, DemoAdapter, worker/scheduler, state guards, idempotency, retries, and attempt history.
**Exit:** a due demo target executes once, remains demo-labelled, and never gets a real platform URL/ID or PUBLISHED status.

### Phase 5 — Calendar and dashboard
Add calendar/list, timezone display, filters, scheduling interactions, dashboard metrics, and failure visibility.
**Exit:** all views reconcile with database state and clearly distinguish demo/live.

### Phase 6 — Supporting quality
Complete media management, audit trail, in-app notifications, accessibility, responsive behavior, and documentation.
**Exit:** core flow is usable and its relevant tests pass.

### Phase 7 — Conditional live provider
Choose one platform after a proof-of-access spike. Verify current official documentation and implement OAuth/token encryption/refresh/revoke, capability validation, API error taxonomy, rate limits, and adapter contract tests.
**Exit:** genuine provider-side success evidence exists, or integration is marked blocked and Demo Mode remains fully functional.

Cut optional analytics sync, email notifications, advanced upload refinements, additional live platforms, and invitations/advanced roles before cutting authentication, tenant isolation, approvals, workflow correctness, or Demo Mode.

## Testing and verification

Add the tests appropriate to the change:
- Unit: role matrix, schema validation, post state machine, provider error classification, timezone conversion, idempotency.
- Integration: tenant-scoped services, nested relations, approval reset, schedule transaction, queue recovery, attempt persistence.
- Adapter contract: DemoAdapter and live adapters use the same interface and distinct outcomes.
- E2E: registration → organization → demo account → compose → approval → schedule → demo execution → calendar/dashboard/attempt history.
- Security: negative cross-tenant tests and role-denial tests.

Read `package.json` for current scripts. Known commands:
- `npm run lint`
- `npm run typecheck`
- `npm run build`
- `npm run db:generate`
- `npm run db:migrate`

Do not invent a test command. If a test framework is not configured, report that and introduce a minimal, justified setup when needed. Report exact command results. Never claim an unrun test passed.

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
