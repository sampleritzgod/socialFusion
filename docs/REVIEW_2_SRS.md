# SocialFusion — Review 2 Pack: Requirement Analysis & SRS

**Project:** Design and Development of SocialFusion: A Multi-Tenant SaaS Platform for Social Media Content Planning and Publishing
**Programme:** BCA (Hons.) / B.Sc. IT (Hons.), Semester VIII · **Academic year:** 2026–2027
**Review:** Review 2 — Requirement Analysis / SRS (online)
**Prepared:** 21 Dec 2026 · **Version:** 1.0 (draft for guide review)

> **Date check.** The SOP lists Review 2 as **26 Dec 2026**. Use **24 Dec 2026 only if confirmed by the coordinator** (e.g., if 26 Dec is observed as a holiday).
>
> **Evidence rule.** Status labels below distinguish **implemented**, **database verified**, **unit tested**, **integration tested**, **manually tested**, **planned**, and **deferred**. Everything marked verified below cites dated Step 1 / Step 2 execution evidence (21 Dec 2026) on `main`. Signed work logs, guide signatures, attendance, company acceptance, screenshots, and user-feedback records are **not** in the repo and are listed as pending in §9.

---

## 0. Where the project stands today (21 Dec 2026, `main`)

| Item | Status | Evidence |
|---|---|---|
| Architecture, requirements, DB, API, roadmap documents | Aligned draft (`docs/*.md`) | `README.md`, `docs/*.md` |
| Next.js 16 + TypeScript + Tailwind + Prisma 7 project | **Implemented** | `package.json`, `src/` |
| Database schema (9 models, 8 enums) + 2 committed migrations (`20261207000000_init`, `20261221000000_enforce_media_post_same_org`) | **Implemented & database verified (Steps 1 & 3)** | Local PostgreSQL 16 (Docker Compose), `prisma migrate status`, Prisma Studio connectivity; 11 tables (incl. `_prisma_migrations`), 8 enums, 32 indexes (incl. `Media_organizationId_id_key`), 19 FKs, `enforce_media_post_same_org_trigger` on `_MediaToPost` |
| Register, login, logout (Auth.js v5 Credentials, `bcryptjs` cost 12, JWT cookie) | **Implemented, database verified, unit tested, integration tested (Step 2)** | `src/auth.ts`, `src/features/auth/`, `src/services/auth/`; `auth.integration.test.ts` (4 tests on `socialfusion_test`), live HTTP/cookie checks (`HttpOnly`, `SameSite=Lax`, 7-day `maxAge`, generic error, `Max-Age=0` logout, deleted-user DB revalidation). **Manually tested:** *pending* (browser logout click-through & Back button); live HTTPS `Secure` cookie *not verified* |
| Auth hardening gaps (rate limiting, email verification, password recovery) | **Planned / Deferred** | Rate limiting unimplemented; email verification & password recovery **deferred** |
| Workspace creation & switching, 4-role RBAC matrix (`OWNER`/`ADMIN`/`EDITOR`/`VIEWER`) | **Implemented & unit tested** | `src/features/workspace/`, `src/lib/permissions.ts`, `src/lib/dal.ts`; `WorkspaceSwitcher` Radix dropdown fix; `permissions.test.ts`, `workspace-service.test.ts`, `tenant-context.test.ts` (13), `auth-actions-and-protection.test.ts` (19). **Manually tested:** *pending* (browser switching click-through) |
| Multi-tenant isolation & hostile-ID cross-tenant suite (Stage B merged on `main`) | **Implemented, database verified, unit tested, integration tested (Step 3)** | `src/lib/tenant.ts`, hardened `src/lib/dal.ts`, Zod `switchWorkspaceSchema`, `_MediaToPost` trigger migration, `tests/tenant-isolation.integration.test.ts` (11 real PostgreSQL tests on `socialfusion_test`) |
| App shell: sidebar, top bar, dashboard placeholder | **Implemented** | `src/components/layout/`, `src/app/(dashboard)/` |
| Automated checks (`main`) | **Unit + integration tested** | `npm test`: **9 files, 76 tests passing** (61 unit + 15 PostgreSQL integration on `socialfusion_test`); `npm run lint`, `npm run typecheck`, `npm run build` clean (21 Dec 2026) |
| Demo social accounts, composer, approvals, calendar, media refs, scheduler, `DemoAdapter` | **Planned** (schema foundation only) | — |
| Billing, inbox/DMs, social listening, AI captions, mobile app, white-label, advanced analytics, extra live integrations, email notifications, advanced invitations | **Deferred** | See `docs/PRODUCT_REQUIREMENTS.md` §5 |

Overall: Step 1 (PostgreSQL/Prisma), Step 2 (authentication, session, logout HTTP/unit, protected routes), and Step 3 / Stage B (multi-tenant isolation, `_MediaToPost` DB trigger, hostile-ID cross-tenant integration tests) are merged and verified on `main`. Do **not** describe publishing, approvals, scheduling, or social OAuth as working at this review, and do **not** describe manual browser click-through or live HTTPS cookies as verified.

---

## 2.1 Feasibility Study

| Area | Question | Assessment |
|---|---|---|
| **Technical** | Can the team build it with the chosen tools? | **Feasible for the MVP.** Next.js App Router, Prisma/PostgreSQL, Auth.js and Zod are mature and already running in the repo (auth + workspaces built). The risky part is *external*, not internal: live publishing depends on platform OAuth apps, scopes, reviews and, for X, paid API access. Mitigation: adapter interface + **Demo Mode** so the full workflow is demonstrable without any platform approval. |
| **Operational** | Will users actually use it? Does it fit how they work? | **Feasible.** Target users (small teams, student groups, small agencies) already do plan → review → schedule → publish, but across chat, spreadsheets and each platform's dashboard. SocialFusion keeps that flow in one place with roles and a status history. Validation plan: scripted tasks with 3–5 classmates / a guide-approved organisation (feedback collected for Review 7 — *pending*). |
| **Economic** | Can it be built and run within a student budget? | **Feasible.** Entire stack is open-source/free for development (Next.js, PostgreSQL, Prisma, Auth.js, Vitest). Local Docker PostgreSQL. Optional paid items — cloud hosting, Cloudinary beyond free tier, X API usage — are excluded from the MVP or kept optional. No licence cost in the core build. |
| **Schedule** | Can it be done in the OJT period? | **Feasible only with a frozen MVP.** About 15–16 weeks, 8 reviews; the working slice is due at Review 5 (06 Feb 2027). Core flow first; analytics, email, extra live platforms are cut first (cut order in §8). |
| **Legal / ethical** | Is it allowed? | Official APIs only; no scraping; user consent for any connected account; tokens encrypted at rest before any live OAuth; minimal personal data; passwords stored only as bcrypt hashes; simulated results are always labelled "Demo — not published". |

**Platform feasibility (researched 6 Dec 2026 — re-verify before each integration):**

| Platform | Feasibility for this project | Decision |
|---|---|---|
| LinkedIn | Member posting via self-serve product (`w_member_social`); company pages need extra approval | Best candidate for the *one* optional live adapter |
| Instagram / Facebook | Professional account + Meta app permissions/review path | Demo Mode; live only if a test path is proven |
| YouTube | Upload API exists; OAuth + project quota set-up; large effort | Stretch / Demo |
| X | Paid API usage | Demo Mode by default |

**Conclusion:** the project is feasible as a *content workflow and scheduling system with truthful status*, with Demo Mode as the guaranteed path and one live adapter as a conditional extra.

---

## 2.2 Users of the System

### Actors

| Actor | Type | Description |
|---|---|---|
| **Owner** | Primary | Creates the workspace; full control incl. settings, members, accounts, content |
| **Admin** | Primary | Manages members, accounts, content; approves posts |
| **Editor** | Primary | Writes drafts, uploads media, submits for approval |
| **Approver** | Primary (capability) | Reviews pending posts; approve / reject with comment |
| **Viewer** | Primary (optional) | Read-only access to posts, calendar, dashboard |
| **Scheduler / Worker** | System | Picks up due scheduled targets and runs the adapter |
| **Social Platform API** | External system | Receives real publish requests (LinkedIn etc.) — conditional |
| **Demo Adapter** | Internal system | Simulates publishing; result stored as `DEMO_PUBLISHED` |

> **Decision to confirm with the guide:** "Approver" is a *capability*, not a stored role, in the current code — Owner and Admin hold `post:approve`. A dedicated `APPROVER` role is possible but would need a schema change. Recommendation: keep the capability model for the MVP.

### Role–permission matrix (matches `src/lib/permissions.ts`)

| Permission | Owner | Admin | Editor | Viewer |
|---|:-:|:-:|:-:|:-:|
| Read workspace content (`read`) | ✔ | ✔ | ✔ | ✔ |
| Create/edit posts (`post:write`) | ✔ | ✔ | ✔ | — |
| Upload/manage media (`media:write`) | ✔ | ✔ | ✔ | — |
| Approve / reject (`post:approve`) | ✔ | ✔ | — | — |
| Manage social accounts (`account:manage`) | ✔ | ✔ | — | — |
| Manage members (`member:manage`) | ✔ | ✔ | — | — |
| Update workspace settings (`org:update`) | ✔ | — | — | — |

*Evidence:* `tests/permissions.test.ts` checks this matrix.

---

## 2.3 Modules of the System

| # | Module | Main functions | MVP | Status (21 Dec) |
|---|---|---|---|---|
| M1 | **Identity & Workspace** | Register, login/logout, protected routes, create/switch workspace, membership, roles; invite members (later) | Must | **Implemented** (invites planned) |
| M2 | **Social Account Connections** | Add Demo account; connect live account via OAuth (conditional); show health; disconnect; encrypted tokens | Must (Demo) / Conditional (live) | Schema only |
| M3 | **Content & Media** | Post composer, per-target text, validation, media library (upload, tag, reuse, safe delete) | Must | Schema only |
| M4 | **Approval Workflow** | Submit, approve/reject with comment, reset approval after material edit | Must | Schema only |
| M5 | **Scheduling & Publishing** | Schedule/reschedule/cancel, worker, adapter interface, Demo adapter, retries, idempotency, attempt history | Must | Planned |
| M6 | **Calendar & Dashboard** | Month/list calendar, status counts, upcoming, failures, connection health | Must | Dashboard shell only |
| M7 | **Audit & Notifications** | Activity history, in-app notifications | Should | Planned |

**Module relationships:** M1 → everything (tenant + role gate). M2 + M3 → M4 → M5 → M6/M7.

---

## 2.4 Process Model

**Chosen model: Iterative Incremental model with review checkpoints.**

```mermaid
flowchart LR
  R[Requirements<br/>freeze MVP] --> D[Design<br/>per increment]
  D --> I[Implement]
  I --> T[Test]
  T --> V{Review / guide feedback}
  V -- next increment --> D
  V -- done --> F[Final release]
```

**Why not the alternatives**
| Model | Why not (as the main model) |
|---|---|
| Waterfall | External API access is uncertain; we must be able to change the integration plan late without redoing everything. |
| Pure Scrum | Three students, fixed academic review dates; ceremony overhead is too high. We borrow *sprints and backlog* only. |
| Prototype | Used only for UI wireframes (Review 4), not as the delivery model. |

**Increments**

| Increment | Content | Target review |
|---|---|---|
| 0 | Project foundation, schema, UI shell | Done (Step 1 verified) |
| 1 | Auth + workspace + roles + tenant isolation (Stages A–B) | **Merged & verified on `main`** (Steps 1–3; manual browser click-through pending) |
| 2 | Social accounts (Demo) + adapter interface | Planned (Review 5) |
| 3 | Composer + media references + validation | Planned (Review 5) |
| 4 | Approval + scheduling + `DemoAdapter` + calendar (**end-to-end vertical slice**) | Planned (Review 5, 06 Feb) |
| 5 | Dashboard counts, history, notifications, hardening | Planned (Review 6) |
| 6 | Optional single live adapter | Conditional (only if access proven) |
| 7 | Test, fix, report | Planned (Review 7–8) |

**Rules:** scope frozen at Review 2; stretch features cut before core workflow, tenant isolation or truthful status.

---

## 2.5 Hardware & Software Requirements

### Development (per team member)
| Item | Requirement |
|---|---|
| Computer | Laptop/desktop, 8 GB RAM minimum (16 GB recommended), 4+ cores, 10 GB free disk |
| OS | macOS (current dev machine), Windows 10/11 or Linux |
| Network | Internet for npm packages, GitHub, platform API docs |
| Optional | Docker Desktop (local PostgreSQL), a smartphone for responsive testing |

### Software
| Layer | Tool (version in repo) | Purpose |
|---|---|---|
| Runtime | Node.js ≥ 20.19 (developed on 24) | Run Next.js / tooling |
| Framework | Next.js 16.4.6, React 19.3.0 | UI + server (App Router, route handlers, server actions) |
| Language | TypeScript 5.x (strict) | Type safety |
| Styling/UI | Tailwind CSS 4.3.3, Radix UI primitives, Lucide, Recharts 3.x | Interface, charts |
| Forms/validation | Zod 4.x, React Hook Form 7.x | Input validation |
| Database | PostgreSQL (16 via Docker) | Persistent store |
| ORM | Prisma 7.10.1 + `@prisma/adapter-pg` | Data access, migrations |
| Authentication | Auth.js `next-auth` 5.0.0-beta.32, bcryptjs | Login, sessions, password hashing |
| Testing | Vitest 5.x (Playwright planned) | Unit / E2E tests |
| Tooling | ESLint 9, Git + GitHub, VS Code / Antigravity | Quality, version control |
| Planned | Redis + BullMQ (only if a persistent worker is hosted), Cloudinary (optional media) | Scheduling, media storage |

### Deployment / demo (to be decided)
Web app host with Node 20+, managed PostgreSQL, a persistent process for the worker (serverless alone cannot run it). Decision pending with guide; local Docker demo is the fallback.

### End-user (client)
Any current browser (Chrome, Edge, Firefox, Safari) on desktop or mobile; no installation; internet connection.

---

## 2.6 Use Cases

### Use case diagram

```mermaid
flowchart LR
  Own([Owner]):::actor
  Adm([Admin]):::actor
  Edt([Editor]):::actor
  Apv([Approver]):::actor
  Vwr([Viewer]):::actor
  Sch([Scheduler / Worker]):::sys
  Plat([Social Platform API]):::sys

  subgraph SocialFusion
    UC1([Register / Sign in])
    UC2([Create & switch workspace])
    UC3([Manage members & roles])
    UC4([Connect social account<br/>Demo or Live])
    UC5([Upload & manage media])
    UC6([Create / edit draft post])
    UC7([Submit for approval])
    UC8([Approve / reject with comment])
    UC9([Schedule / reschedule / cancel])
    UC10([Publish due target])
    UC11([View calendar & dashboard])
    UC12([View history & results])
  end

  Own --- UC1 & UC2 & UC3 & UC4
  Adm --- UC3 & UC4 & UC8
  Edt --- UC5 & UC6 & UC7 & UC9
  Apv --- UC8
  Vwr --- UC11 & UC12
  Sch --- UC10
  UC10 -. "Live only" .-> Plat
  UC7 -. include .-> UC6
  UC9 -. include .-> UC8
  classDef actor fill:#eef,stroke:#55a;
  classDef sys fill:#efe,stroke:#5a5;
```

All signed-in roles also use UC1, UC11, UC12 within their permissions.

### Use case list

| ID | Use case | Primary actor | Priority | Related FR |
|---|---|---|---|---|
| UC-01 | Register and sign in | Any user | Must | FR-01 |
| UC-02 | Create / switch workspace | Any user | Must | FR-02 |
| UC-03 | Manage members and roles | Owner, Admin | Should | FR-02 |
| UC-04 | Connect social account (Demo / Live) | Owner, Admin | Must (Demo) | FR-09, FR-14 |
| UC-05 | Upload and manage media | Editor+ | Should | FR-12 |
| UC-06 | Create / edit draft post | Editor+ | Must | FR-03, FR-04 |
| UC-07 | Submit post for approval | Editor+ | Must | FR-05 |
| UC-08 | Approve / reject post | Approver (Owner/Admin) | Must | FR-05 |
| UC-09 | Schedule, reschedule, cancel | Editor+ | Must | FR-06 |
| UC-10 | Publish due target (system) | Scheduler | Must | FR-07, FR-08, FR-09 |
| UC-11 | View calendar and dashboard | All roles | Must | FR-10 |
| UC-12 | View history and publish result | All roles | Should | FR-11 |

### Use case narratives

**UC-01 Register and sign in** — *Actor:* visitor. *Pre:* none. *Trigger:* opens `/register` or `/login`.
Main flow: 1) enters name, email, password (≥ 10 chars); 2) system validates; 3) system creates user with hashed password and a first workspace where the user is Owner; 4) user is signed in and sent to the dashboard.
Alternate: email already used → field error; wrong credentials on sign-in → generic "Invalid email or password"; signed-in user opening these pages → redirected to dashboard. *Post:* session cookie set. *Status:* implemented.

**UC-02 Create / switch workspace** — *Actor:* signed-in user. Main: opens workspace menu → selects a workspace or "Create workspace" → enters name → system creates it with user as Owner and makes it active. Alternate: switching to a workspace the user is not a member of is ignored. *Post:* active workspace remembered in a cookie; every later query is scoped to it. *Status:* implemented.

**UC-04 Connect social account** — *Actor:* Owner/Admin. Main (Demo): chooses platform → "Add demo account" → system stores a `DEMO` account with no tokens and a visible Demo badge. Main (Live, conditional): OAuth redirect → consent → callback → tokens encrypted → status ACTIVE. Alternate: consent denied / token expires → status REAUTH_REQUIRED. *Status:* planned.

**UC-06 Create / edit draft** — *Actor:* Editor+. Main: opens composer → writes content → selects one or more accounts as targets → optional per-target text and media → saves → system validates per platform and stores as DRAFT. Alternate: validation errors listed per target; Viewer cannot access. *Post:* post visible in list and calendar. *Status:* planned.

**UC-07 Submit for approval** — *Pre:* valid draft. Main: Editor clicks Submit → status PENDING_APPROVAL → approvers notified. Alternate: invalid draft blocked. *Status:* planned.

**UC-08 Approve / reject** — *Actor:* Owner/Admin. Main: opens pending post → approves (optional comment) → status APPROVED with reviewer and time recorded. Alternate: rejects with mandatory comment → REJECTED; editing an approved post later resets approval. *Status:* planned.

**UC-09 Schedule / reschedule / cancel** — *Pre:* APPROVED (or approval disabled). Main: picks date, time and timezone → system stores UTC instant plus timezone → status SCHEDULED and calendar updated. Alternate: time in the past rejected; cancel → CANCELLED. *Status:* planned.

**UC-10 Publish due target (system)** — *Actor:* Scheduler. Main: 1) finds due targets; 2) atomically claims one (QUEUED → PUBLISHING); 3) resolves adapter by account mode; 4) Demo account → Demo adapter stores `DEMO_PUBLISHED` with **no** external ID or URL; Live account → real adapter; 5) saves result and attempt; 6) recomputes post status. Alternate: transient error → bounded retry; permanent error → FAILED with message; worker crash → recovery sweep, no blind re-publish. *Rule:* a demo result is never shown as `PUBLISHED`. *Status:* planned.

**UC-11 View calendar and dashboard** — Main: user opens dashboard/calendar → system shows counts and items for the active workspace only, filtered by status/account. *Status:* shell implemented, data planned.

---

## 2.7 Software Requirements Specification (SRS)

*(Structure follows IEEE 830 / 29148 style.)*

### 1. Introduction
**1.1 Purpose.** Defines the requirements of SocialFusion for the development team, guides and testers.
**1.2 Scope.** A multi-tenant web application for planning, reviewing, scheduling and tracking social media posts, with a role-based workspace, approval workflow, calendar, background execution and an explicit Demo Mode. It does not guarantee live publishing to any particular network.
**1.3 Definitions.**
| Term | Meaning |
|---|---|
| Workspace / Organization | A tenant; all content, accounts, media and members belong to exactly one |
| Post | Content with a base text, schedule and status |
| Target | A post's delivery to one social account; has its own status |
| Adapter | Code that talks to one platform (or simulates it) |
| Demo Mode | Simulated publishing, always labelled "Demo — not published" |
| Tenant isolation | A user can never read or change another workspace's data |
**1.4 References.** `docs/OJT_PROJECT_BLUEPRINT.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, `docs/API_DESIGN.md`; official platform docs listed in the blueprint §17; OJT SOP.
**1.5 Overview.** §2 describes context; §3 lists specific requirements; §4 traceability.

### 2. Overall description
**2.1 Product perspective.** Stand-alone modular monolith: browser → Next.js (UI + route handlers/server actions) → PostgreSQL; background worker calls adapters; external platform APIs only for live accounts.
**2.2 Product functions.** Modules M1–M7 (§2.3 above).
**2.3 User classes.** Owner, Admin, Editor, Approver, Viewer (§2.2).
**2.4 Operating environment.** Modern browser; Node 20+ server; PostgreSQL; persistent worker process.
**2.5 Design and implementation constraints.**
- Official platform APIs only; no scraping or bypassing restrictions.
- Stack fixed: Next.js, TypeScript, Prisma/PostgreSQL, Auth.js, Zod.
- OAuth tokens never exposed to client code; encrypted at rest before live OAuth.
- Simulated results must never be stored or displayed as real published posts.
**2.6 Assumptions and dependencies.** Platform access, scopes and app review may be delayed or denied; X posting is paid; hosting for a persistent worker is available or a database-backed scheduler is used.

### 3. Specific requirements

#### 3.1 External interface requirements
- **User interface:** responsive web UI (desktop and mobile), keyboard accessible, with loading, empty, error and permission-denied states.
- **Software interfaces:** PostgreSQL via Prisma; platform REST APIs via adapters; Cloudinary (optional).
- **Communication:** HTTPS; httpOnly session cookie.

#### 3.2 Functional requirements
| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-01 | Users register, sign in, sign out; app routes require a session | Must | Unauthenticated `/dashboard` redirects to `/login`; wrong password gives a generic error | **Implemented, DB/unit/integration verified** (Step 2; manual browser logout pending; no rate limiting yet) |
| FR-02 | Every read/write is limited to workspaces the user belongs to and permitted by role | Must | A user from workspace A requesting B's record ID gets "not found" | **Implemented, database verified, unit tested, integration tested** (Stage B merged on `main`; 11 hostile-ID PostgreSQL tests; apply to future modules as built) |
| FR-03 | Create/edit a draft with targets, media references and a timezone-aware schedule | Must | Saved draft appears in list and calendar | Planned |
| FR-04 | Validate content per target before approval/scheduling | Must | Invalid target shows an actionable error and cannot be scheduled | Planned |
| FR-05 | Submit for approval; approve/reject with comment; edits reset approval | Must | Actor, time and comment stored | Planned |
| FR-06 | Schedule, reschedule, cancel by state and permission rules | Must | Calendar and DB show the same schedule (UTC stored) | Planned |
| FR-07 | Due targets run through an adapter interface; result and attempts stored per target | Must | Demo adapter completes end-to-end | Planned |
| FR-08 | No duplicate publication on retry (idempotency key + guarded state change) | Must | Running the same job twice yields one success record | Planned |
| FR-09 | Live and demo results are distinct in UI, API and export | Must | Demo never uses `PUBLISHED` or a real URL | Schema ready (`DEMO_PUBLISHED`); logic planned |
| FR-10 | Dashboard shows counts, upcoming, failed, connection health from stored data | Must | Counts equal database queries; no invented numbers | Shell only |
| FR-11 | History of approvals and publish attempts | Should | Visible to permitted members | Planned |
| FR-12 | Upload, tag, search, reuse, safely delete media | Should | Delete blocked/warned when media is in use | Planned |
| FR-13 | In-app notifications for approval requests and failures | Should | Notification links to the record | Planned |
| FR-14 | Add Demo account; connect Live account via OAuth (conditional) | Must/Cond. | Demo account shows Demo badge; no tokens stored for Demo | Planned |
| FR-15 | Create workspace, switch active workspace, assign member roles | Must | New workspace makes creator Owner; switching only to own memberships | **Implemented & unit tested** (manual browser switch check pending; role assignment UI **planned**; invitations **deferred**) |

*\* Auth, DB, and tenant-isolation foundation verified via Steps 1–3 (21 Dec 2026); see §0 for exact limitations.*

#### 3.3 Business rules
| ID | Rule |
|---|---|
| BR-1 | Post status flow: DRAFT → PENDING_APPROVAL → APPROVED → SCHEDULED → PUBLISHING → PUBLISHED / PARTIALLY_FAILED / FAILED; CANCELLED/REJECTED reachable from allowed states |
| BR-2 | Each target has its own status: QUEUED, PUBLISHING, PUBLISHED, DEMO_PUBLISHED, FAILED, CANCELLED |
| BR-3 | Demo accounts can only use the Demo adapter; live accounts only their real adapter — no silent fallback |
| BR-4 | Editing approved content resets approval |
| BR-5 | Transient errors retry with bounded backoff; permanent errors do not retry |
| BR-6 | Last Owner of a workspace cannot be removed or demoted |
| BR-7 | Schedule is stored as a UTC instant with the author's IANA timezone |

#### 3.4 Non-functional requirements
| Category | Requirement | How verified |
|---|---|---|
| Security | Server-side authorization; Zod input validation; bcrypt password hashes; tokens encrypted at rest; secrets only in server env; no tokens in logs | Code review, tests |
| Tenant isolation | `organizationId` on all tenant rows; composite foreign keys; cross-tenant tests | Schema + test cases (Review 7) |
| Reliability | Idempotent jobs; atomic claim; attempt history | Worker tests |
| Performance (targets, to measure) | p95 < 500 ms for local reads; calendar of 500 items < 2 s | Measured in Review 7 |
| Usability / accessibility | Core flows on mobile and desktop; labelled forms; keyboard operable; aim WCAG 2.1 AA | Manual + axe check |
| Maintainability | Strict TypeScript, service layer separate from UI, migrations, documented setup | Lint, type-check |
| Portability | Runs locally with Node + PostgreSQL/Docker | README |

#### 3.5 Data requirements (summary)
Entities (current Prisma schema): User, Organization, OrganizationMember, SocialAccount, Post, PostTarget, Media, Approval, AnalyticsSnapshot. Platform identifiers are stored separately from internal IDs; token columns are reserved for encrypted values. Planned additions: PublishAttempt, AuditEvent, Notification, Invitation. Full data dictionary: Review 3.

### 4. Traceability matrix
| Requirement | Use case | Module | Test (planned/actual) |
|---|---|---|---|
| FR-01 | UC-01 | M1 | Password/schema/action unit tests + 4 PostgreSQL integration tests + live HTTP checks (actual); manual browser logout click-through (pending) |
| FR-02, FR-15 | UC-02, UC-03 | M1 | Permission, workspace & tenant-context unit tests + 11 hostile-ID PostgreSQL integration tests (actual on `main`); manual browser switch check (pending) |
| FR-03, FR-04 | UC-06 | M3 | Composer validation tests (planned) |
| FR-05 | UC-07, UC-08 | M4 | State-machine tests (planned) |
| FR-06 | UC-09 | M5 | Timezone/DST tests (planned) |
| FR-07, FR-08, FR-09 | UC-10 | M5 | Worker idempotency tests (planned) |
| FR-10 | UC-11 | M6 | Count-vs-DB tests (planned) |
| FR-11, FR-13 | UC-12 | M7 | Planned |
| FR-12 | UC-05 | M3 | Planned |
| FR-14 | UC-04 | M2 | Planned |

---

## 8. Project pipeline and planning

### 8.1 Delivery pipeline (what flows into each review)

```mermaid
flowchart LR
  R2[Review 2<br/>24 Dec<br/>SRS, use cases] --> R3[Review 3<br/>09 Jan<br/>UML, ERD, data dictionary, API]
  R3 --> R4[Review 4<br/>23 Jan<br/>wireframes, module design]
  R4 --> R5[Review 5<br/>06 Feb<br/>working vertical slice]
  R5 --> R6[Review 6<br/>13 Feb<br/>integrated MVP + test strategy]
  R6 --> R7[Review 7<br/>27 Feb<br/>tests, fixes, feedback, draft report]
  R7 --> R8[Review 8<br/>05 Mar<br/>final report, source, viva]
```
Dates after Review 2 come from the blueprint/SOP summary — verify against the official SOP.

### 8.2 Engineering pipeline (every change)
Git branch → pull request → `npm run lint` → `npm run typecheck` → `npm test` → `npm run build` → merge to `main`. CI automation (GitHub Actions) is *planned*, not yet configured. Branching: `main` + feature branches, conventional commits.

### 8.3 Plan from now to Review 5

| Window | Work | Output |
|---|---|---|
| 21–24 Dec | Finish Review 2 pack; run the app against a real PostgreSQL and verify register/login/workspace; capture screenshots | Slides, verified Phase 1b evidence |
| 25 Dec – 09 Jan | UML diagrams (activity, sequence, class), ERD, data dictionary, API contracts, tenant-security design; build **social accounts + Demo adapter interface** | Review 3 pack |
| 10 – 23 Jan | Wireframes (login, dashboard, composer, approval, calendar); build composer + media (basic) | Review 4 pack |
| 24 Jan – 06 Feb | Approval, scheduling, Demo worker, calendar → **end-to-end vertical slice** | Review 5 live demo |
| 07 – 13 Feb | Dashboard, history, notifications; test strategy; live-adapter spike decision | Review 6 |
| 14 – 27 Feb | Testing, bug fixes, user feedback, screenshots, report draft | Review 7 |
| 28 Feb – 05 Mar | Freeze, final report, signed logs, presentation | Review 8 |

### 8.4 Optional team allocation (confirm actual team size with the guide)
Do not assume three developers or fixed ownership until confirmed. If a three-member group is approved, see `docs/THREE_MEMBER_TEAM_PLAN.md` for the optional vertical split across platform/core, product/UI, and scheduling/DemoAdapter. Otherwise execute stages **A–H** in `docs/FEATURE_ROADMAP.md` sequentially.

### 8.5 Risks and cut order
| Risk | Level | Response |
|---|---|---|
| Platform access/review unavailable | High | Demo Mode is the primary path; live adapter optional |
| Scope too large for Review 5 | High | MVP frozen at this review; vertical slice first |
| Cross-tenant data leak | Medium / critical | Central authorization (`src/lib/tenant.ts`, `dal.ts`), composite FKs, `_MediaToPost` trigger, 11 hostile-ID PostgreSQL tests merged on `main` (repeat per future module) |
| Duplicate/late scheduled execution | Medium | Idempotency key, atomic claim, timezone tests |
| Manual browser logout / HTTPS cookie check pending | Low / medium | Run manual browser logout check; verify `Secure` cookie over HTTPS before deployment |
| Worklog / signature gaps | Medium | Update weekly; both guides sign at each review |

**Cut order:** analytics → email notifications → extra live platforms → invitations/advanced roles. Never cut: authentication, tenant isolation, approval → schedule → status flow, truthful Demo labelling, signed logs.

---

## 9. Evidence checklist — what is still pending

| Item | Owner | State |
|---|---|---|
| Approved project title, organisation, guide names | Team + coordinator | Confirm |
| Company acceptance letter / PDC verification (SOP deadline was 04 Dec) | Team | **Confirm status — not in repo** |
| Review 1 feedback from guides | Team | Not in repo |
| Signed work log for Review 1 / Review 2 | Team + both guides | **Pending** |
| Weekly logbook Weeks 1–… | Team + faculty mentor | **Pending** |
| Screenshots of running app (login, register, dashboard, workspace switcher) | Team | Capture after DB verification |
| User-feedback record | Team | Planned for Review 7 |
| Review 2 date confirmation (24 vs 26 Dec) | Team | **Confirm** |

---

## 10. Presentation plan (10–12 minutes)

| Slide | Content | Minutes |
|---|---|---|
| 1 | Title, team, review | 0.5 |
| 2 | Recap of Review 1 + where we are | 1 |
| 3 | Feasibility study | 1.5 |
| 4 | Users and roles + permission matrix | 1 |
| 5 | Modules | 1 |
| 6 | Process model | 1 |
| 7 | Hardware & software requirements | 1 |
| 8 | Use case diagram | 1 |
| 9 | Key use case narrative (approval→schedule→demo publish) | 1 |
| 10 | SRS: functional + non-functional | 1.5 |
| 11 | Current progress (honest) + pipeline | 1 |
| 12 | Risks, plan to Review 3 | 0.5 |

### Likely questions
1. *Why not guarantee publishing to all platforms?* — Access depends on third-party approval and, for X, payment; Demo Mode proves the workflow and the adapter boundary, and we never fake success.
2. *How do you stop one company seeing another's data?* — `organizationId` on every row, membership check on every request, composite foreign keys, tests with hostile IDs.
3. *Why this process model?* — External uncertainty and fixed review dates favour small increments with early vertical slices.
4. *What is your own contribution vs libraries?* — Be ready to explain the workflow state machine, tenant scoping, permission matrix, Demo/Live separation.
5. *What if the worker crashes mid-publish?* — Atomic claim + attempt history + recovery rule: never blindly republish an uncertain outcome.
