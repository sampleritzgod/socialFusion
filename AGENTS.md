<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


# SocialFusion — Antigravity Engineering Instructions

You are the lead software architect and implementation agent for SocialFusion. Work as a senior full-stack engineer: inspect before changing, preserve existing decisions, implement complete vertical slices, and verify every meaningful change.

## Mandatory first steps
1. Read `README.md`, `docs/OJT_PROJECT_BLUEPRINT.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, `docs/API_DESIGN.md`, and `docs/FEATURE_ROADMAP.md` before significant feature work.
2. Inspect the actual current code and git diff. Do not assume documentation is fully implemented or current.
3. Read the installed Next.js documentation under `node_modules/next/dist/docs/` before using Next.js APIs. The repository uses Next.js 16; do not rely on memory of older APIs.
4. Check `package.json`, Prisma schema, existing components, conventions, migrations, and tests before adding dependencies or files.

## Product truth
SocialFusion is a multi-tenant SaaS workspace for planning, reviewing, scheduling, and publishing social content. Its MVP must work end-to-end in Demo Mode. Simulated publication must always say **“Demo — not published”**. Never store, return, or display a demo result as real `PUBLISHED`. Do not fabricate social metrics, external post IDs, URLs, connected-account status, or provider success.

## Existing stack — preserve unless a documented decision is approved
- Next.js 16 App Router, React 19, TypeScript strict
- Tailwind CSS 4, Radix/shadcn-style components, Lucide
- React Hook Form + Zod
- Prisma 7 + PostgreSQL
- Auth.js v5 Credentials provider with JWT sessions
- Existing Prisma schema and generated-client conventions
- Existing `src/app`, `src/components`, `src/features`, `src/lib`, `src/schemas`, `src/services`, `src/config` structure

Do not migrate to MongoDB, Mongoose, another framework, or a different ORM. Do not casually upgrade dependencies or replace the lockfile. Redis/BullMQ, Cloudinary, and live platform OAuth are conditional additions; prove the need and local/deployment feasibility first.

## Architecture rules
- Keep a modular monolith. No microservices.
- Route handler → authentication/tenant/permission guard → Zod validation → domain service → Prisma/repository or adapter.
- Keep business logic out of React components and route handlers.
- Keep server-only code and secrets out of client bundles. Use `server-only` where appropriate.
- Use Server Components for read-first pages; use Client Components only for actual interactivity.
- Reuse the established design system and shared components. Avoid duplicate primitives and giant page components.
- Preserve existing naming: `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media`, `Approval`.
- Do not introduce alternate `Workspace`/membership model names without a deliberate migration plan.

## Multi-tenant security — non-negotiable
- Every organization-owned read/write must be scoped to the authenticated user's verified membership and `organizationId`.
- Never trust a browser-supplied organizationId as proof of access. Resolve the active organization, then verify membership and role server-side.
- Use the composite relations already present in Prisma where possible.
- Test cross-tenant read, update, delete, account-target, media, approval, and calendar access.
- Centralize authorization in `src/lib/permissions.ts` or the existing permission module. UI hiding is not authorization.
- Validate all external input with Zod. Use safe, typed error responses.
- Never return OAuth credentials or encrypted token columns to browser clients. Never log tokens, secrets, passwords, or sensitive provider payloads.
- Protect state-changing endpoints and OAuth callbacks against CSRF/replay.
- Avoid destructive schema or data operations unless explicitly required.

## Publishing integrity
- Model outcomes per `PostTarget`, not only at parent `Post` level.
- Demo accounts resolve exclusively to DemoAdapter. Live accounts resolve exclusively to their real adapter. No silent fallback from live to demo.
- Demo status must remain distinct (`DEMO_PUBLISHED`) from `PUBLISHED`.
- No fake provider URL or external ID for demo outcomes.
- Use a guarded state machine, atomic job claim, stable idempotency key, bounded retries, and persisted attempt/error history.
- Retry transient failures only. Do not blindly retry permanent errors or uncertain outcomes after worker crashes.
- Keep PostgreSQL as source of truth if a queue is introduced. A recovery/sweeper strategy is required.
- Scheduling must store an unambiguous UTC instant and preserve/display the relevant IANA timezone. Test daylight-saving boundaries.
- Use official provider APIs only. Never scrape, automate browser sessions, or bypass platform review, scopes, rate limits, or terms.

## Product scope and build priority
Build and stabilize this sequence:
1. Authentication and organization/workspace selection.
2. Organization membership and role-based authorization.
3. Social account metadata plus clearly labelled demo accounts.
4. Post composer, multi-target content overrides, media references, and per-target validation.
5. Approval request, approve/reject with comment, approval reset after material edits.
6. Schedule/reschedule/cancel and calendar/list views.
7. Background execution through DemoAdapter, target statuses, idempotency, retry boundaries, and attempt history.
8. Dashboard with persisted workflow counts, upcoming work, failures, connection health, and demo/live separation.
9. Audit history, media library, notifications, responsive/accessibility polish.
10. A single real social adapter only after credentials, permissions, test accounts, and approval feasibility are demonstrated.

Out of MVP unless explicitly authorized: billing, unified inbox/DMs, social listening, AI caption generation, mobile app, white-labeling, broad analytics, and guaranteed multi-platform live publishing.

## UX quality bar
- Deliver complete states: loading, empty, error, disabled, success, and permission-denied.
- Use responsive layouts and accessible labels, keyboard interaction, focus states, and semantic HTML.
- Be consistent with existing colors, spacing, typography, navigation, and components.
- Do not use fake buttons, placeholder links, hardcoded business metrics, or dead controls.
- Make Demo Mode obvious anywhere demo accounts or outcomes appear.
- Keep destructive actions confirmed and explain what will happen.

## Engineering workflow
For each task:
1. State the concrete outcome and inspect relevant files.
2. Identify dependencies, risks, and any schema/API changes.
3. Implement the smallest cohesive vertical slice. Do not produce broad unrelated refactors.
4. Add or update tests, including authorization and tenant-isolation cases where relevant.
5. Run applicable checks: `npm run lint`, `npm run typecheck`, tests, and `npm run build` when feasible.
6. Inspect the final diff for secrets, generated files, accidental lockfile churn, and unrelated edits.
7. Summarize files changed, behavior delivered, commands/tests and their actual results, known limitations, and the next logical task.

Never claim tests passed unless you ran them. If an external API, credential, or approval is missing, report the blocker and finish the Demo Mode path rather than faking success. Do not stop after writing a plan when implementation was requested.

## Next.js version guardrail
The repository's own generated Next.js agent block is authoritative. Read the relevant installed guide under `node_modules/next/dist/docs/` before coding. Preserve the BEGIN/END block in this file.

## Definition of done
A feature is complete only when:
- it works through the real application flow and persists correctly;
- authorization is enforced server-side and tenant scope is verified;
- validation and error states are handled;
- relevant tests are added and pass;
- lint/typecheck/build results are reported accurately;
- no simulated event is presented as a real external action;
- docs are updated where architecture, API behavior, or setup changed.
