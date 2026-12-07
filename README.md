# SocialFusion

A unified social media management SaaS: manage YouTube, Instagram, Facebook Pages, LinkedIn and X from one workspace — content creation, scheduling, approvals, calendar and analytics.

> **Status: Phase 1b — authentication and workspaces.** Registration, login, protected dashboard, workspace creation/switching and role checks are implemented. There is **no** social OAuth, publishing, scheduling worker or analytics yet. Nothing in the UI pretends otherwise.

## Principles
- Official platform APIs only; no scraping or restriction bypassing.
- Anything without real API access runs in an explicitly labelled **Demo Mode**. A simulated post is never reported as published (`PostTargetStatus.DEMO_PUBLISHED` ≠ `PUBLISHED`).
- OAuth secrets and tokens stay server-side; tokens are stored in encrypted columns (encryption implemented before the first real OAuth integration).
- Every organization-owned record carries `organizationId`.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui-style components (Radix) · Lucide · Recharts · React Hook Form + Zod · Prisma 7 + PostgreSQL · Auth.js v5 (`next-auth@5.0.0-beta.32`). Planned later: Cloudinary, Redis + BullMQ.

## Prerequisites
- Node.js 20.19+ (developed on 24)
- PostgreSQL 14+ (or Docker for the bundled compose file)

## Setup
```bash
npm install                       # also runs `prisma generate`
cp .env.example .env              # then fill in values
```
Required in `.env`: `DATABASE_URL`, `AUTH_SECRET` (`npx auth secret`). See `.env.example` for the rest.

Local database with Docker (optional):
```bash
POSTGRES_USER=socialfusion POSTGRES_PASSWORD=<choose-one> docker compose up -d
# DATABASE_URL="postgresql://socialfusion:<choose-one>@localhost:5432/socialfusion?schema=public"
```
Create the tables (migration SQL in prisma/migrations was generated offline and has not yet been run against a live database by the authors of this phase):
```bash
npm run db:deploy                   # applies the committed init migration
```

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | Dev server on http://localhost:3000 |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Regenerate Prisma client |
| `npm run db:migrate` | Create/apply dev migrations |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:studio` | Prisma Studio |
| `npm test` | Vitest unit tests |

## Structure
```
prisma/schema.prisma        Data model (connection URL lives in prisma.config.ts)
src/app/(auth)/             Auth routes (placeholder; login UI next phase)
src/app/(dashboard)/        Authenticated app shell + pages
src/app/api/                Route handlers (auth, health)
src/components/ui/          Design-system primitives
src/components/layout/      Sidebar, top bar, mobile nav
src/components/shared/      Page header, empty state, stat card
src/features/<domain>/      Feature components & hooks (empty until built)
src/services/               Business logic (no UI imports)
src/schemas/                Zod validation schemas
src/lib/                    db client, permissions, utils
src/config/                 env validation, site + navigation config
src/generated/prisma/       Generated client (git-ignored)
docs/                       Architecture documents
```

## Data model (summary)
`User` ⟷ `OrganizationMember` (role) ⟷ `Organization` → `SocialAccount`, `Post` → `PostTarget` (→ `SocialAccount`), `Media`, `Approval`, `AnalyticsSnapshot`. Composite foreign keys `(organizationId, id)` stop a post from targeting another organization's account. Platform identifiers (`platformAccountId`, `platformPostId`) are separate from internal ids. See `docs/DATABASE_DESIGN.md` for the full design and the notes below for deviations.

## Assumptions / deviations from the design docs
- Models are named per the Phase-1 brief (`Organization`, `OrganizationMember`, `Media`, …) rather than `Workspace`/`Membership`/`MediaAsset` in `docs/`.
- Credentials login uses **JWT sessions**; no Auth.js `Account`/`Session` tables yet (add with Google sign-in).
- `PublishAttempt`, `Invitation`, `AuditLog`, `Notification` tables are deferred to the phases that need them.
- Token columns (`accessTokenEnc`, `refreshTokenEnc`, `encryptionKeyVersion`) are nullable text reserved for AES-256-GCM payloads; DEMO accounts never hold tokens.
- Auth.js v5 is still tagged `beta` on npm but is the version supporting the App Router; v4 is the only "stable" tag.
- `npm audit` reports 3 high advisories, all in the dev-only Prisma CLI's transitive `effect` dependency (ReDoS). It is not shipped in the runtime bundle; revisit on Prisma upgrade.
