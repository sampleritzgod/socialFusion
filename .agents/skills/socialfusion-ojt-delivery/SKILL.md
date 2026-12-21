---
name: socialfusion-ojt-delivery
description: Prepares SocialFusion OJT project documentation, review presentations, diagrams, test evidence, work-log summaries, final report content, and submission checklists based on actual repository and project evidence. Use for academic deliverables and project review preparation.
---

# SocialFusion OJT Delivery

## Objective
Help produce accurate, traceable academic deliverables for the SocialFusion OJT project. Documentation must reflect the actual implementation and verified work, not merely the intended blueprint.

## Required source material
Before drafting an OJT deliverable, inspect:
- `docs/OJT_PROJECT_BLUEPRINT.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/DATABASE_DESIGN.md`
- `docs/API_DESIGN.md`
- `docs/FEATURE_ROADMAP.md`
- current source code, schema, migrations, test results, screenshots, and dated project evidence relevant to the requested review.

The supplied SocialFusion blueprint defines the report structure and eight OJT reviews. Preserve the institute's required terminology and format when producing those deliverables.

## Evidence integrity
Follow root `AGENTS.md` and use this explicit status vocabulary when reporting progress:
- **implemented** · **database verified** · **unit tested** · **integration tested** · **manually tested** · **planned** · **deferred**

Rules:
- Never invent dates worked, attendance, hours, meeting records, mentor signatures, approvals, company acceptance, user feedback, test results, API access, screenshots, or deployment status.
- Never backfill work logs with estimated or fabricated activity.
- Mark unavailable evidence as pending and identify who/what must provide it.
- Cite real commands and test outputs when describing verification (e.g., Step 1/2 evidence vs pending browser/HTTPS checks).
- If screenshots or signed records are not supplied, create placeholders/checklists rather than claiming they exist.

## Report organization
Follow the blueprint's final-report structure:
1. Introduction to Project System
2. Feasibility Study
3. System Requirement Specification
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

Use current implemented features for development and testing chapters. Keep intended features in Future Enhancements or explicitly label them planned.

## Review readiness
For each review, prepare:
- required academic deliverable;
- relevant SocialFusion implementation evidence;
- gaps/risks;
- next review actions.

The blueprint's review schedule includes:
- Review 1: project definition, problem, scope, outcomes, tools, timeline.
- Review 2: feasibility, users/roles, modules, requirements, use cases, hardware/software.
- Review 3: architecture, UML, ERD/data dictionary, tenant security, API contracts.
- Review 4: wireframes, module design, forms and report layouts.
- Review 5: working vertical slice, database evidence, Demo Mode disclosure.
- Review 6: scoped MVP, target status, retries/idempotency, integration blockers.
- Review 7: test cases/results, defects, user feedback, report draft and bibliography.
- Review 8: final report, signed logs, source, plagiarism report, certificate, presentation/viva.

Dates in the supplied blueprint may drift (e.g., SOP lists Review 2 as 26 Dec 2026; use 24 Dec 2026 **only** if confirmed by the coordinator). Always verify against the official SOP / coordinator message before presenting dates as confirmed.

## Technical accuracy
- Architecture diagrams must match actual deployed components and code.
- ER diagrams must match the current Prisma schema.
- API tables must match implemented routes; label proposed endpoints as proposed.
- Data dictionaries must reflect field names and types from the schema.
- Test reports include test ID, preconditions, steps, expected result, actual result, status, and evidence reference.
- References should identify official documentation actually consulted.

## Final quality check
Before delivering:
- verify all claims against code or supplied evidence;
- label assumptions, open decisions, and unimplemented features;
- preserve required academic section order and terminology;
- remove claims of live social publishing unless genuine provider evidence exists;
- report missing signatures, approvals, acceptance letters, or logs as pending;
- provide a submission checklist and presentation notes where useful.
