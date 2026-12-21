# SocialFusion OJT Project Blueprint

**Working project title:** Design and Development of SocialFusion: A Multi-Tenant SaaS Platform for Social Media Content Planning and Publishing  
**Product name:** SocialFusion  
**Programme:** BCA (Hons.) / B.Sc. IT (Hons.), Semester VIII  
**Academic year:** 2026–2027  
**Status:** Draft for faculty / industry guide approval (documentation aligned 21 Dec 2026). Confirm the final title, organization, modules, Review 2 date, and team members with the guides before submitting.

> **Current Verification Snapshot (21 Dec 2026, `main`):**
> - **Implemented & database/unit/HTTP verified (Steps 1–2):** Local PostgreSQL 16 (Docker Compose), Prisma 7 configuration, initial committed migration (`20261207000000_init`), Prisma Studio connectivity, registration/login/logout (HTTP & unit), `bcryptjs` password hashing, atomic `User` + `Organization` + `OWNER` membership creation, protected routes, DB user revalidation, workspace create/switch, 4-role RBAC matrix (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`). Automated checks on `main`: `npm test` (7 files, 52 tests — 48 unit + 4 PostgreSQL integration on `socialfusion_test`), `npm run lint`, `npm run typecheck`, `npm run build` all passing.
> - **Not yet verified / unimplemented on `main`:** Manual browser logout click-through, live HTTPS `Secure` cookie behavior, auth rate limiting, email verification/password recovery, hostile-ID cross-tenant integration suite, social accounts/DemoAdapter, composer, approvals, scheduling, calendar, and analytics.
> - **Academic records still pending:** Signed work logs, guide approvals, attendance, company acceptance letter, screenshots, and user feedback are **not** in this repository and must never be fabricated.

## 1. Immediate OJT compliance

The SOP requires all OJT tracks to register by **4 December 2026**. The current date is **6 December 2026**, so the stated deadline has passed. Contact the Faculty/Project Coordinator and PDC immediately to ask how to regularize the late enrollment and project-title submission. Do not assume that submitting late is accepted.

If the project is approved as a group, the group may contain at most three students; all must be at the same organization and work on the same project modules. One member submits the enrollment form for the complete group. Submit the title form only after enrollment. Provide the official company acceptance letter through the company-domain email and the verified PDC hard copy as required by the SOP.

## 2. Executive blueprint

SocialFusion is a browser-based SaaS workspace for small marketing teams, student project teams, and small agencies. It centralizes the work that happens before and around publishing: plan content, prepare platform-specific variants, route drafts for approval, schedule them, and see a truthful record of what the system did.

The semester MVP is a **content workflow and scheduling system**, not a promise to publish to every social network. It must work end to end in Demo Mode even when platform credentials or app-review approvals are unavailable. A demo execution must be visibly labelled **“Demo — not published”** and must never be stored or shown as a real published post.

### Proposed project definition

| Item | Definition |
|---|---|
| Domain | Social media content planning and publishing workflow SaaS |
| Problem | Small teams manage content, approvals, schedules, media, and account status across separate tools; failed or simulated publishing can be hard to distinguish from actual publication. |
| Proposed solution | A multi-tenant web app with workspace membership, role-based permissions, a shared media library, post composer, review/approval workflow, calendar, background publishing workflow, audit history, and honest Demo Mode. |
| Primary users | Workspace Owner/Admin, Editor, Approver/Viewer |
| Target users | Small businesses, creators with a team, and small marketing agencies; the OJT demonstration can use a single sample organization. |
| Success evidence | A user can create a workspace, create a post, submit it for approval, approve it, schedule it, see its status in a calendar, and inspect either a real platform result or an explicitly simulated result. |

### Refined report title

**Design and Development of SocialFusion: A Multi-Tenant SaaS Platform for Social Media Content Planning and Publishing**

This title accurately describes a project whose central contribution is workflow and scheduling; it does not claim integrations that may depend on external approval.

## 3. Problem statement and rationale

Small organizations often prepare content in one tool, exchange approval over chat or email, maintain dates in a spreadsheet, and publish through individual platform dashboards. This fragments the workflow and makes it difficult to answer: who approved this content, when should it publish, what accounts were targeted, and did publication actually succeed?

SocialFusion addresses this coordination gap with a tenant-scoped workflow and a per-platform post status. It distinguishes draft, approval, scheduled, publishing, published, failed, and demo outcomes. The distinguishing project objective is **reliable, auditable, truthful workflow**, with live integrations treated as constrained adapters.

## 4. Objectives

1. Build a secure web application with isolated organization workspaces.
2. Support role-based access for owners/admins, editors, and approvers/viewers.
3. Let users create and edit a base post with one or more platform-specific targets and validation feedback.
4. Support media selection, approval/rejection with comments, and a calendar/list view of scheduled content.
5. Process due posts through a background job flow with retries, idempotency, target-level status, and useful error history.
6. Provide Demo Mode that demonstrates the workflow without falsely representing external publication.
7. Integrate one live platform only if credentials, scope approval, test accounts, and time are available; otherwise preserve a tested adapter boundary and demonstrate the complete flow in Demo Mode.
8. Produce design, implementation, test, work-log, and final report artifacts required by the OJT SOP.

## 5. Scope

### In scope — frozen semester MVP (11 core items)

1. Authentication (email/password registration, login, logout, protected routes).
2. Organization/workspace creation and switching.
3. Multi-tenant isolation (`organizationId` scoping, verified memberships, hostile-ID tests).
4. Four-role RBAC (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`; `Approver` = `post:approve` capability on `OWNER`/`ADMIN`).
5. Demo social accounts (`mode = DEMO`, no OAuth tokens, gated by `DEMO_MODE_ALLOWED=true`).
6. Post composer (title/body, target account(s), optional media references, per-target text overrides).
7. Per-platform content validation with actionable per-target errors.
8. Approval workflow (submit, approve/reject with comment, reset approval on material edit).
9. Scheduling (schedule/reschedule/cancel; UTC instant stored + IANA timezone preserved).
10. `DemoAdapter` execution (`DEMO_PUBLISHED`, visibly labelled **“Demo — not published”**, idempotency, bounded retries for transient errors, attempt history).
11. Calendar and status dashboard showing persisted internal workflow counts (drafts, pending approvals, upcoming posts, failures, connection health, demo vs live split).

Supporting items (as time permits after core flow works): basic media metadata/tagging/safe-delete check, lightweight audit/activity history, and in-app notifications.

### Conditional stretch scope

- A single official live adapter, selected only after a proof-of-access spike. Prefer the least approval-dependent path available (e.g., LinkedIn personal profile posting via `w_member_social`).
- Redis + BullMQ persistent worker or Cloudinary uploads **only if** the deployment host and workflow justify them.

### Deferred / out of scope for the semester MVP

- Billing and subscriptions, multi-plan entitlements, and public customer onboarding.
- Unified inbox and DMs, comment management, social listening, AI caption generation, mobile applications, white-labeling, and advanced social analytics / external metrics sync.
- Multiple live platform integrations or guaranteed simultaneous publishing across YouTube, Instagram, Facebook, LinkedIn, and X.
- Advanced invitations and enterprise administration, email notifications, email verification, password recovery, and Google sign-in.
- Claims of production-grade availability or compliance certification.

## 6. Users, roles, and main use cases

| Role | Core permissions |
|---|---|
| Owner (`OWNER`) | All permissions including `org:update`, `member:manage`, `account:manage`, `post:write`, `post:approve`, `media:write`, `read` |
| Admin (`ADMIN`) | `member:manage`, `account:manage`, `post:write`, `post:approve`, `media:write`, `read` (no `org:update`) |
| Editor (`EDITOR`) | `post:write`, `media:write`, `read` |
| Viewer (`VIEWER`) | `read` only |
| Approver *(capability, not a stored role)* | Currently modelled via the `post:approve` permission held by `OWNER` and `ADMIN` |

Primary use cases: register/sign in; create/select workspace; create a draft; attach media; select targets; submit for approval; approve/reject; schedule/reschedule/cancel; view calendar; inspect publish result and attempt history; manage members and account connection health.

## 7. Functional requirements (initial SRS baseline)

| ID | Requirement | Priority / acceptance evidence |
|---|---|---|
| FR-01 | Authenticate users and protect application routes. | Must; unauthenticated access redirects to sign-in. |
| FR-02 | Enforce workspace membership and role permissions on every read/write. | Must; cross-workspace IDs cannot read or mutate records. |
| FR-03 | Create/edit/save a draft with target(s), timezone-aware schedule, and media references. | Must; valid draft appears in post list and calendar. |
| FR-04 | Validate content per target before approval/scheduling. | Must; invalid targets show actionable errors and cannot be scheduled. |
| FR-05 | Submit for approval; approver can approve/reject with comment. | Must; state and actor/time are recorded; edits invalidate approval when needed. |
| FR-06 | Schedule and cancel/reschedule a post subject to state and permission rules. | Must; calendar and database reflect the same schedule. |
| FR-07 | Execute due targets through an adapter interface; retain per-target result and attempts. | Must; Demo adapter works end-to-end; live adapter conditional. |
| FR-08 | Avoid duplicate target publication on worker retry using idempotency and state guards. | Must; repeated execution does not create duplicate success records. |
| FR-09 | Clearly distinguish live and demo results in UI/API/export. | Must; demo never uses real `PUBLISHED` state or real platform URL. |
| FR-10 | Show dashboard status counts, upcoming work, failed work, and connection health. | Must; counts are derived from persisted records. |
| FR-11 | Maintain a change/attempt history for approvals and publishing. | Should; visible to permitted workspace members. |
| FR-12 | Upload, tag/search, reuse, and safely remove media. | Should; deletion is blocked or warned when media is referenced. |
| FR-13 | Notify users in-app about approval requests and failures. | Should; notification links to relevant record. |

### Non-functional requirements and measurable targets

- **Security:** server-side authorization; tenant context included in every data access; validate inputs; protect OAuth tokens and redact secrets from logs.
- **Isolation:** all tenant-owned records carry `organizationId`; test attempts to access another workspace's records.
- **Reliability:** job execution is idempotent; transient failures retry with bounded backoff; permanent errors are visible without repeated retries.
- **Performance:** target p95 under 500 ms for ordinary local API/database reads with seeded data; calendar should render 500 scheduled items within 2 seconds in the demonstration environment. Treat as targets to measure, not guarantees.
- **Usability:** core flow works on desktop and mobile widths; clear empty, error, loading, and Demo Mode states.
- **Maintainability:** TypeScript strict mode, modular server-side domain services, validation schemas, migrations, and documented environment setup.
- **Accessibility:** keyboard access and labels for core forms/actions; aim for WCAG 2.1 AA on the primary workflows.

## 8. Proposed modules and data design

1. **Identity & Workspace:** users, organizations, memberships, roles, invitations.
2. **Account Connections:** provider, external account identifier, LIVE/DEMO mode, health status, encrypted tokens if live OAuth is implemented.
3. **Content & Media:** post, platform-specific target, media asset, tags, validation results.
4. **Approval Workflow:** approval request, reviewer decision, comments, timestamps.
5. **Scheduling & Publishing:** scheduled target, job/attempt, idempotency key, provider result/error, retry state.
6. **Calendar & Dashboard:** filtered views and aggregate status counts.
7. **Audit & Notifications:** actor/action/record/time history and in-app alerts.

### Entity relationship sketch (implemented vs planned)

Implemented Prisma models on `main`: `User`, `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media` (implicit `_MediaToPost`), `Approval`, `AnalyticsSnapshot`. Planned future additions (not in schema yet): `PublishAttempt`, `AuditLog`, `Notification`, and optional `Invitation`/`OAuthState`. See [docs/DATABASE_DESIGN.md](DATABASE_DESIGN.md) for the exact implemented schema.

```mermaid
erDiagram
  USER ||--o{ ORGANIZATION_MEMBER : joins
  ORGANIZATION ||--o{ ORGANIZATION_MEMBER : contains
  ORGANIZATION ||--o{ SOCIAL_ACCOUNT : owns
  ORGANIZATION ||--o{ POST : owns
  POST ||--o{ POST_TARGET : targets
  SOCIAL_ACCOUNT ||--o{ POST_TARGET : receives
  POST }o--o{ MEDIA : "_MediaToPost"
  POST ||--o{ APPROVAL : reviewed
  SOCIAL_ACCOUNT ||--o{ ANALYTICS_SNAPSHOT : measures
  POST_TARGET ||--o{ PUBLISH_ATTEMPT : "executes (planned)"
  ORGANIZATION ||--o{ AUDIT_EVENT : "records (planned)"
```

Keep tenant identifiers on tenant-owned rows and use composite foreign keys or equivalent constraints where practical. Every service must derive workspace authorization from the authenticated membership, not trust an `organizationId` supplied by the browser.

### Architecture

Use the existing stack as a **modular monolith**: Next.js App Router + TypeScript UI/API, Prisma 7 + PostgreSQL, Auth.js, and Zod validation. Separate domain services from route handlers/UI. A worker processes scheduled targets using an adapter contract (`validate`, `publish`, optional `refreshAuth`). Start with DemoAdapter; add Redis/BullMQ only if the hosting/runtime supports a persistent worker and it fits available time. Never simulate a successful external API call as a real publish.

## 9. Process model and build strategy

Use an **iterative incremental model with short review checkpoints**. Freeze scope around an end-to-end vertical slice first (auth/workspace → draft → approve → schedule → Demo publish → calendar/status). Implement adapter interfaces early, prove external platform access as a separate spike, and add live integrations only after the MVP flow is reliable. Maintain a risk register and cut stretch features before cutting core workflow, isolation, or truthful status.

## 10. Feasibility

| Feasibility area | Assessment |
|---|---|
| Technical | Feasible as a focused web SaaS MVP using the current repo stack. Production-grade multi-platform publishing is not a safe assumption for one semester because external permissions, OAuth configuration, media requirements, and background-worker hosting vary. |
| Operational | Fits small teams that coordinate social content. Usability should be validated with a few classmates or a real guide-approved organization using scripted tasks. |
| Economic | Development can use the current open-source stack and local Docker services. Cloud media hosting, production hosting, and some platform API access may add costs; keep them optional. |
| Schedule | Feasible if approvals, enrollment status, and guide feedback are resolved immediately and the MVP is frozen early. Review 5 occurs just 8 weeks after Review 1. |
| Legal/ethical | Use official APIs, respect platform rules, obtain consent for test accounts/data, and avoid scraping. Store the minimum personal data and provide deletion/disconnection paths for any real connected account. |

## 11. Platform research and integration risk

Research checked 6 December 2026. Recheck official documentation and permissions at the start of each integration because APIs, quotas, scopes, and approval requirements change.

| Platform | Research finding | Plan implication |
|---|---|---|
| LinkedIn | The self-serve Share on LinkedIn product grants `w_member_social` for member sharing; organization posting requires separate organization permissions and an eligible page role. Current Posts API docs use versioned headers and can change/sunset versions. | Best early live-adapter candidate only if the app product and test account are available; target member posting first, not company-page posting. |
| Instagram | Meta documents an Instagram Login path with `instagram_business_basic` and `instagram_business_content_publishing`; only professional account workflows apply. There are multiple login/API paths and required scopes differ. | Do not promise personal-account posting or assume one generic Instagram integration. Validate professional test account, permissions, media URL, and app mode before committing to live publish. |
| YouTube | `videos.insert` uploads videos and has a dedicated upload quota bucket with default daily limits; OAuth, project configuration, and quota access still apply. | Video upload is a substantial integration; classify as stretch unless OAuth and test channel are already ready. |
| X | X currently publishes transparent pay-per-use API pricing; the official price page lists post creation at a per-request charge. | Cost is an explicit external dependency; default to Demo Mode unless the organization/team authorizes and funds API usage. |

Platform execution uses official APIs only. Store platform outcome per target. A multi-target post can therefore be partially successful. Display actual errors and provider IDs when live; Demo outcomes remain separate. Avoid hardcoding claims like fixed rate limits or permissions into product copy; keep them in adapter configuration/docs and verify before implementation.

## 12. OJT timeline mapped to official reviews

The Semester SOP says 15–16 weeks, 32 hours per week, and 16 credits. It schedules eight reviews and asks for daily/weekly work evidence. Use actual work dates/hours and keep the prescribed logs current; do not backfill invented work.

| Date / review | SOP deliverable | SocialFusion work and evidence |
|---|---|---|
| **By 04 Dec 2026 — prerequisite (overdue as of 06 Dec)** | Enrollment form first; project title/profile form second; acceptance letter via company-domain email and verified PDC hard copy; one group submission, max three at same organization/same modules. | Contact coordinator/PDC immediately about late submission. Obtain confirmed organization, title, module breakdown, guides, and written acceptance before relying on this plan. |
| **12 Dec — Review 1, offline** | Definition, description, current work environment, problem/need, proposed system/features, scope, outcomes, tools, timeline. | Approved charter and title; user/problem evidence; scope in/out; initial competitor scan; stack rationale; risk register; milestone plan; initial workflow sketch. |
| **26 Dec — Review 2, online *(use 24 Dec 2026 only if confirmed by coordinator)*** | Feasibility, users, modules, process model, hardware/software, use cases, SRS. | Freeze MVP requirements and acceptance criteria; use-case narratives; feasibility table; hardware/software needs; process model and updated risk/permissions evidence. |
| **09 Jan 2027 — Review 3, offline** | Scenarios, UML/structured diagrams, ER diagram, data dictionary, architecture, database design. | Use-case/activity/sequence/class diagrams; ERD and data dictionary; tenancy and permission design; API contracts; migration/schema draft. |
| **23 Jan — Review 4, online** | UI/wireframes, module-wise design, forms, reports. | Wireframes for sign-in, dashboard, composer, approval, calendar, connection status; form/error states; report/dashboard layouts; demo scripts. |
| **06 Feb — Review 5, offline, midterm** | 60% implementation, business logic, module implementation and presentation. | Working vertical slice: sign-in/workspace, draft, approval, schedule, DemoAdapter execution, calendar/status. Show database records and artifact evidence; no fake live success. |
| **13 Feb — Review 6, online** | 80–100% implementation, integration, test strategy. | Feature-complete scoped MVP; integrated services/UI; conditional live adapter only if approved; test plan and early test evidence; deployment/demo environment. |
| **27 Feb — Review 7, offline** | Full implementation, test cases, manual/automated testing, bug fixes, test report, bibliography. | Freeze features; run regression/security/tenant-isolation checks; document failures and fixes; user feedback; test report; final bibliography; draft report and screenshots. |
| **05 Mar — Review 8, offline** | Consolidated 15-day work log, soft + hard-bound final report, final presentation, source/softcopy, UGC-compliant plagiarism report, OJT completion certificate. | Final source tag and setup instructions; signed logs from all reviews; completed report using Annexure II initial pages and 14 report points; presentation/viva; certificate and plagiarism report. |

### Workload tracking

At the SOP target of 32 hours/week across 15–16 weeks, the plan represents **480–512 hours**. Track actual time daily in the required format and reconcile weekly. The review work-log template records period days, days present, hours (32 hours/week target), cumulative completion, artifacts, remarks, and signatures. Obtain **both External Guide and Internal Faculty Guide signatures at every review**. The separate faculty logbook has Week 01–16 meeting/progress/action/signature fields and final mentor/HOD status.

### Work packages between reviews

| Window | Work package |
|---|---|
| Nov 23–Dec 12 | Administrative regularization; project charter; platform-access spike; initial risks and wireframe. |
| Dec 13–26 | Requirements workshops; SRS; use cases; acceptance criteria; define first end-to-end slice. |
| Dec 27–Jan 09 | Data model, ERD, architecture, sequence/activity/class diagrams, API contracts. |
| Jan 10–23 | UI wireframes, module interfaces, report layouts, schema and environment readiness. |
| Jan 24–Feb 06 | Implement MVP vertical slice and midterm demo; prioritize working persisted flows. |
| Feb 07–13 | Integrate remaining MVP modules; only then add eligible live adapter; finalize test strategy. |
| Feb 14–27 | Stabilize, test, fix, gather user feedback, capture screenshots, draft report and bibliography. |
| Feb 28–Mar 05 | Feature freeze; final verification, report formatting, signed work logs, presentation and viva prep. |

## 13. Optional role allocation (only if team size is confirmed)

Confirm actual team size before assigning work; do not assume three developers or two-week sprints. See [docs/THREE_MEMBER_TEAM_PLAN.md](THREE_MEMBER_TEAM_PLAN.md) for the optional reference breakdown if a valid three-member group is approved:

| Member | Primary ownership | Shared evidence |
|---|---|---|
| A — Platform/core | Auth, tenant isolation, workspace roles, schema/migrations, server authorization, audit events. | ERD/data dictionary, security test cases, report sections. |
| B — Product/UI | Dashboard, composer, approval screens, calendar, responsive/accessibility states. | Wireframes, screenshots, user feedback, report sections. |
| C — Scheduling/integrations | Adapter interface, DemoAdapter, job processing, idempotency/retries, conditional live API. | Sequence diagram, integration test evidence, API constraints, report sections. |

All members should understand the end-to-end flow, review each other’s changes, contribute to logs, and present. If working individually, keep the same sequence but cut all conditional integrations and optional UI before sacrificing workflow reliability.

## 14. Risk register and cut order

| Risk | Likelihood/impact | Mitigation / trigger |
|---|---|---|
| Late/uncertain enrollment approval | High / critical | Contact coordinator and PDC immediately; obtain written direction before assuming eligibility. |
| Platform app review or credentials unavailable | High / high | Build DemoAdapter first; prove access by Review 2; drop live adapter if blocked. |
| Scope too large for Review 5 | High / high | Freeze MVP; demo an end-to-end vertical slice by 06 Feb. |
| Cross-tenant data leak | Medium / critical | Centralize workspace authorization; include tenant in queries/keys; test hostile cross-workspace IDs. |
| Duplicate/late scheduled execution | Medium / high | Idempotency, state transitions, retry boundaries, attempt log, clock/timezone tests. |
| Media upload/hosting complexity | Medium / medium | Use local/demo fixtures for early build; add hosted uploads only after workflow works. |
| Group contribution ambiguity | Medium / medium | Agree module ownership and evidence weekly; ensure same organization and project modules. |
| OJT paperwork/signatures missed | Medium / high | Update worklog every week; request both guide signatures at each review; scan backups. |

**Cut order:** analytics sync → email notifications → hosted media refinements → additional live platforms → invitations/advanced role customization. Keep authentication, tenant isolation, core workflow, truthful status, review artifacts, and signed work logs.

## 15. Report and submission checklist

Use the supplied final-report DOCX for initial pages, including golden-font cover, front page, institute certificate, and project approval certificate. Confirm the exact department/programme fields with the faculty before printing. The SOP's final report structure is:

1. Introduction to Project System
2. Feasibility Study
3. System Requirement Specification (introduction, hardware/software requirements, users/roles, modules, timeline chart)
4. System Flow Diagram
5. Data Flow Diagram — all levels
6. Use Case Diagram and use case, activity, class, ER, sequence diagrams
7. Data Dictionary
8. Development Phase 1 screenshots
9. Development Phase 2 screenshots
10. Development Phase 3 screenshots
11. Test Case
12. Conclusion
13. Future Enhancements
14. References

Final review pack: consolidated 15-day work log as specified in SOP; all review work logs signed by student(s), external guide with company stamp, and internal guide; soft copy and hard-bound report; presentation; source code and softcopy; UGC-compliant plagiarism report; OJT completion certificate. Keep the separate weekly logbook updated for Weeks 1–16 and route it to the Faculty Project Mentor.

## 16. Review presentation checklist

- **Review 1:** project title and authorization, problem, current workflow, proposal, scope, outcomes, tools, timeline.
- **Review 2:** feasibility, actors/roles, modules, process model, requirements, use cases, hardware/software.
- **Review 3:** architecture, all required diagrams, ERD/data dictionary, tenant security design.
- **Review 4:** wireframes, module design, form and report layouts.
- **Review 5:** live demonstration of the complete vertical slice; show Demo Mode label and saved state.
- **Review 6:** integrated MVP, target-level status, retries/idempotency and test strategy; disclose any blocked live API.
- **Review 7:** test cases/results, defects/fixes, user feedback, final report draft, bibliography.
- **Review 8:** signed logs, report, source, plagiarism report, completion certificate, viva presentation.

## 17. References checked for this blueprint

### Supplied academic documents

- *OJT SOP semester 8 BCA (Hons.), B.Sc. IT (Hons.)*, Academic Year 2026–2027, supplied PDF, especially Sections 5–7 and Annexures II–III.
- *OJT Work Log Template review template*, supplied PDF.
- *Weekly Project Logbook and Progress Monitoring Format*, supplied PDF.
- *Format of submission of final reports OJT 8 sem*, supplied DOCX.
- Existing project proposal and project docs in this repository.

### External technical research (checked 06 Dec 2026)

- LinkedIn, [Share on LinkedIn](https://learn.microsoft.com/linkedin/consumer/integrations/self-serve/share-on-linkedin) and [Posts API](https://learn.microsoft.com/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2024-10).
- Meta, [Instagram Platform changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/) and [Facebook Page Feed endpoint](https://developers.facebook.com/docs/graph-api/reference/page/feed/).
- Google, [YouTube `videos.insert`](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert), [quota calculator](https://developers.google.com/youtube/data/determine_quota_cost), and [revision history](https://developers.google.com/youtube/data/revision_history).
- X Developer Platform, [API pricing](https://developer.x.com/en/products/x-api).
- OWASP, [Multi-Tenant Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html).
- Buffer, [publishing and collaboration capabilities](https://buffer.com/publish) (used only as a high-level comparator for calendar, tailored composer, queue, and approval workflow).

---

**Approval note:** This is a planning blueprint, not evidence of company acceptance, platform authorization, guide approval, actual work completed, hours attended, test results, or external publication. Replace assumptions with verified project facts and retain dated evidence.
