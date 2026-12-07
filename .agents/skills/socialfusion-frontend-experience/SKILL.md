---
name: socialfusion-frontend-experience
description: Builds SocialFusion's responsive SaaS UI, dashboard, composer, approval inbox, calendar, media library, account settings, component patterns, accessibility, and visual polish. Use for React/Next.js pages, layouts, forms, and client interactions.
---

# SocialFusion Frontend Experience

## Objective
Build a coherent, responsive SaaS experience that makes the SocialFusion content workflow easy to understand and operate. The interface must reflect persisted backend state and never pretend an unavailable or simulated integration is real.

## Before UI work
- Inspect existing route groups, layouts, sidebar/topbar/mobile navigation, design tokens, shared UI primitives, and feature folders.
- Read the relevant product/architecture docs and current server/data contract.
- Read the installed Next.js 16 documentation for any framework API being changed.
- Reuse existing components and class conventions; do not replace the design system or build a second component library.

## Rendering and state
- Prefer Server Components for read-first pages and initial data.
- Use Client Components only for true interactivity (composer editor, modal, calendar drag/drop, filters).
- Do not import Prisma, secrets, or server-only services into client components.
- Keep domain logic in services and API handlers. UI is not the source of truth for permission or workflow state.
- Use React Hook Form + Zod for forms where appropriate; share validation contracts with server code without shipping secrets.
- Show optimistic updates only when rollback/error handling is implemented.

## Product experience priorities
Build in the workflow order:
1. Auth pages and onboarding/organization selection.
2. Dashboard with persisted status counts, upcoming posts, failure list, and connection health.
3. Social accounts page with clearly separated LIVE and DEMO connection modes.
4. Composer with target selector, platform variants, media selection, preview, validation errors, schedule controls.
5. Approval inbox and post detail/history.
6. Calendar/list with filters, clear status markers, eligible reschedule interactions.
7. Media library, members/settings, audit and notifications.

## Visual quality
- Use consistent spacing, typography hierarchy, page headers, card density, button styles, form spacing, borders, and responsive breakpoints.
- Use Lucide icons already installed.
- Avoid excessive gradients, decorative clutter, generic oversized hero sections in authenticated product screens, and inconsistent one-off styling.
- Use real content states and meaningful empty states rather than dummy data.
- Charts must use genuine persisted values or be omitted/clearly labelled as sample data in a development-only preview.
- Do not show fabricated social metrics.

## Required interaction states
Every meaningful screen needs appropriate:
- loading/skeleton state;
- empty state with a relevant next action;
- validation and server error state;
- disabled/in-progress state;
- success feedback;
- permission-denied or unavailable state.

No dead buttons, inert menus, fake navigation, placeholder URLs, or CTA elements with no implemented action. For destructive operations, show a confirmation step and communicate impact.

## Demo transparency
- Label demo accounts where they are listed or selected.
- Label any simulated execution **“Demo — not published”**.
- Do not style Demo results as real provider-published outcomes.
- On account pages, distinguish unavailable credentials, re-authentication needed, and Demo connection state.
- Do not imply live connection from a logo or static account card.

## Accessibility and responsive design
- Semantic HTML and accessible names for icon-only controls.
- Keyboard access and visible focus.
- Correct dialog focus behavior and escape handling.
- Inputs have labels and actionable validation messages.
- Respect reduced-motion preferences.
- Check mobile widths; tables and calendars need usable alternatives on narrow screens.
- Maintain sufficient contrast and do not rely on color alone to convey state.

## Verification
- Run `npm run lint`, `npm run typecheck`, and `npm run build` where possible.
- Test key interactions, keyboard navigation, loading/empty/error states, and mobile layouts.
- Confirm that every visible metric/status comes from a real API/data source or is explicitly disclosed as sample/demo data.
- Report what was manually or automatically verified; never claim browser checks that were not performed.
