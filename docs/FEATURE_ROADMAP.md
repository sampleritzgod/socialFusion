# SocialFusion — Feature Roadmap

Assumption: ~16 weeks, 3 developers, 2-week sprints (aligns with the proposal's two-week review cycle). Adjust to the real OJT calendar (open question).

## 1. Phases

| Phase | Weeks | Goal | Exit criteria |
|---|---|---|---|
| **0 – Foundation** | 1–2 | Repo, tooling, CI, DB, auth skeleton, design system | `pnpm dev` runs with Docker Compose; CI green (lint, typecheck, test); user can register/login |
| **1 – Tenancy & RBAC** | 3–4 | Workspaces, members, invites, permission matrix, audit log | Cross-tenant test suite passes; role matrix tested |
| **2 – Accounts & Adapters** | 5–7 | OAuth framework, token vault, Demo adapter, LinkedIn + YouTube live | Connect/disconnect/refresh works; tokens encrypted; Demo accounts work |
| **3 – Publishing Core** | 6–9 | Composer, media library, post state machine, queue + worker, approvals | Scheduled post publishes (live or demo) with truthful status and retries |
| **4 – Calendar & Dashboard** | 9–10 | Calendar, status dashboard, notifications | Reschedule via calendar; failures surface with reasons |
| **5 – Meta + X + Hardening** | 10–12 | Facebook/Instagram (dev mode), X (demo/paid), security review, rate limits | Security checklist complete; MVP feature-freeze |
| **6 – Analytics** | 12–14 | Metrics sync, Recharts dashboards | Per-account/post charts from real or demo-labelled data |
| **7 – Polish & Delivery** | 14–16 | E2E tests, docs, deployment, demo script, final report | Deployed demo; test report; presentation |
Phases 2/3 overlap: composer/worker are built against the Demo adapter before real adapters land.

## 2. Feature Dependency Graph
```mermaid
flowchart TD
  F[Foundation: env, DB, CI] --> A[Auth]
  A --> W[Workspaces + Membership]
  W --> R[RBAC + Audit]
  W --> I[Invitations + Email]
  R --> SA[OAuth framework + Token vault]
  SA --> DEMO[Demo adapter]
  SA --> LIVE[Live adapters: LI, YT, Meta, X]
  W --> M[Media library]
  DEMO --> P[Post model + state machine]
  M --> P
  P --> Q[Queue + Worker + Sweeper]
  Q --> AP[Approvals]
  Q --> CAL[Calendar]
  LIVE --> Q
  Q --> N[Notifications]
  Q --> AN[Analytics sync]
  AN --> REP[Reports/export]
```

## 3. Priorities (MoSCoW)
**Must (MVP):** auth, workspaces, RBAC, invitations, token vault, OAuth framework, Demo Mode, composer + validation, media library, scheduling worker w/ retries & idempotency, approvals, calendar, status dashboard, audit log, tests for core.
**Should:** LinkedIn+YouTube live, Meta live (dev mode), in-app + email notifications, analytics v1 (YouTube/LinkedIn if API allows), carousels.
**Could:** Google login, queue slots, CSV export, AI captions, theming.
**Won't (this semester):** billing, inbox, TikTok, LinkedIn Pages, mobile app.

**Cut order if behind schedule:** analytics → email notifications → Meta live → X → YouTube live (keep LinkedIn + Demo).

## 4. Sprint Breakdown (suggested)
| Sprint | Deliverables |
|---|---|
| S1 (w1–2) | Scaffold, Prisma schema v1, Docker Compose, CI, Auth.js, layouts/design system, env validation, seed |
| S2 (w3–4) | Workspaces, memberships, invites, RBAC matrix, audit log, workspace switcher, tenant-scoped repo helpers |
| S3 (w5–6) | Crypto/token vault, OAuth state flow, adapter interface, Demo adapter, LinkedIn adapter, accounts UI; Cloudinary signed upload + media library |
| S4 (w7–8) | Post/target model & state machine, composer UI + per-platform validation, BullMQ worker, sweeper, retries, YouTube adapter |
| S5 (w9–10) | Approvals, calendar (DnD reschedule), dashboard, notifications, publish attempt history UI |
| S6 (w11–12) | Meta adapters, X adapter (demo), security hardening, rate limits, token refresh job, MVP freeze |
| S7 (w13–14) | Analytics sync + charts, E2E test suite, performance pass |
| S8 (w15–16) | Deployment, docs, test report, demo script, buffer |

## 5. Testing Milestones
| Milestone | Tests required |
|---|---|
| M0 (end S1) | CI pipeline; unit tests for env validation; smoke Playwright (landing + login) |
| M1 (S2) | RBAC matrix unit tests (every role × permission); **cross-tenant isolation integration suite**; invite expiry/reuse tests |
| M2 (S3) | Crypto tests (round-trip, tamper, key rotation); OAuth state tests (replay, expiry, wrong user); adapters tested with MSW fixtures; Demo adapter contract test |
| M3 (S4) | Post state-machine tests (table-driven); worker tests: idempotency, double-claim, retry/backoff, rate-limit, Redis-loss recovery via sweeper; validation tests per platform |
| M4 (S5) | E2E: register → workspace → demo account → compose → approve → schedule → published(demo) on calendar; approval reset-on-edit |
| M5 (S6) | Security checklist (authz on all routes, rate limits, headers, secret scan); manual live-API smoke checklist with test accounts |
| M6 (S7) | Analytics ingestion tests; accessibility scan (axe) on core pages; load test of calendar endpoint |
| M7 (S8) | Full regression, coverage report (target ≥70% services), written test report for submission |

CI gates: lint, typecheck, unit+integration (Postgres+Redis service containers), Playwright on main/PR to main, `pnpm audit`.

## 6. Definition of Done
Code reviewed (1 approval), tests added, types/lint clean, docs/API spec updated, no secrets, tenant isolation considered, works in Demo Mode, error states handled.
