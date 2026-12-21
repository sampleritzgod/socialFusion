---
name: socialfusion-publishing-workflow
description: Implements SocialFusion post composition, per-platform validation, approvals, scheduling, Demo Mode, publishing adapters, background jobs, idempotency, retries, and attempt history. Use whenever work touches post states, scheduled jobs, social account publishing, or provider integrations.
---

# SocialFusion Publishing Workflow

## Objective
Follow root `AGENTS.md` for global rules. This skill covers making the SocialFusion post lifecycle truthful and reliable: the MVP must publish through `DemoAdapter` without credentials, and real provider integrations remain conditional (at most one after proof of access) and must never be faked.

## Core lifecycle
Use this blueprint lifecycle as the baseline:
`DRAFT → PENDING_APPROVAL → APPROVED → SCHEDULED → PUBLISHING → PUBLISHED / PARTIALLY_FAILED / FAILED / CANCELLED`

Track status per `PostTarget`. The parent post's aggregate status must be derived from its targets and current state rules. Keep the existing Prisma enum/model names unless a deliberate migration is approved.

## Approval rules
- Submit only a valid draft for approval.
- Reviewer must have the server-side approval permission within the same organization.
- Approve/reject decisions persist actor, timestamp, and comment.
- Rejection requires a comment.
- Material edits after approval invalidate/reset the previous approval.
- Do not allow schedule/publish to bypass required approval.
- Enforce transitions in domain services; UI state is not authoritative.

## Adapter contract
Define a stable provider abstraction that supports:
- provider identifier and capability metadata;
- per-target validation;
- publish operation with stable idempotency key;
- optional token refresh/revoke and provider profile lookup when live auth is implemented;
- typed provider results and normalized error taxonomy.

The adapter registry must resolve by both platform and connection mode:
- `DEMO` → DemoAdapter only.
- `LIVE` → that provider's real adapter only.
- Never silently route a LIVE account to DemoAdapter on failure.

Keep provider-specific API code inside provider adapters. Do not scatter provider HTTP calls across route handlers, services, or React components.

## Demo Mode invariants
- Demo account creation is allowed only when `DEMO_MODE_ALLOWED=true`.
- Demo accounts contain no OAuth credentials.
- DemoAdapter follows the same validation and result contract as a live adapter.
- A simulated success is stored as a distinct state such as `DEMO_PUBLISHED`.
- UI/API/calendar/dashboard/activity/export must display **“Demo — not published”**.
- A demo result has no real provider post ID and no real public post URL.
- Never write a demo result as `PUBLISHED` or combine demo success with real provider success counts.

## Scheduling reliability
- Persist scheduled instant in UTC and preserve the IANA timezone used for the user-facing date/time.
- Validate schedule times (future, timezone conversion, daylight-saving edge cases).
- State transition and queue enqueue must be handled in a reliable transaction/outbox-style flow or a documented recovery design.
- Atomic claim prevents two workers from processing the same target.
- Use deterministic job IDs and stable idempotency keys to avoid duplicate jobs and duplicate publishes.
- PostgreSQL is the source of truth. Redis/BullMQ is optional until persistent worker hosting is available.
- If using Redis/BullMQ, provide a sweeper/recovery process to re-enqueue due database records after queue loss.
- If running on a platform without long-lived workers, do not pretend a request handler or ephemeral serverless invocation is a durable worker.

## Retry and reconciliation
Classify failures:
- transient network / provider 5xx: bounded exponential backoff;
- rate-limited: respect `Retry-After` and provider policy;
- quota exhausted: surface reset/recovery instructions, no rapid retries;
- auth expired: refresh only through the safe token refresh flow; otherwise mark re-auth required;
- permission denied, invalid media, content rejected: permanent failure until user action;
- unknown/ambiguous outcome: reconcile provider state when possible; otherwise mark for manual review.

Never automatically retry an uncertain operation that may already have created a live post. Persist sanitized attempt records, duration, error class, and useful remediation instructions.

## Platform integration gate
Before building any live adapter:
1. Verify official documentation on the implementation date.
2. Confirm app/product configuration, OAuth scopes, account type, callback URI, test account, publishing permission, media requirements, quota, review/app mode, and funding if applicable.
3. Build a proof-of-access spike before committing schedule.
4. Keep the Demo flow complete while integration is blocked.
5. Use official APIs only. No scraping, browser automation, or scope/review bypass.

Do not promise simultaneous Instagram, Facebook, LinkedIn, YouTube, and X publishing. Add one provider at a time, based on proven access and remaining project time.

## Tests required
- state machine legal and illegal transitions;
- approval required / disabled behavior;
- approval reset after material edit;
- per-target validation and mixed target outcomes;
- DemoAdapter contract and no-live-ID/no-live-URL invariant;
- adapter registry never falls back LIVE → DEMO;
- duplicate job enqueue and concurrent worker claim;
- idempotent execution on retries;
- retry only for transient/rate-limited errors;
- ambiguous live outcome reconciliation;
- timezone and DST conversion;
- schedule, cancel, reschedule DB/queue synchronization.

## Done means
A due demo target is executed once, the database records a distinct demo result, all screens label it as not published, and tests prove it cannot become a real published post. For live adapters, require genuine provider evidence; otherwise state the blocker honestly.
