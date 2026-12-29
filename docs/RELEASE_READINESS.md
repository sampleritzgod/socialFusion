# SocialFusion Release Readiness

**Audit date:** 28 Dec 2026 (Production database migration section updated **29 Dec 2026**)
**Decision:** Blocked for production push. All 8 schema migrations were applied to Production Prisma Postgres (`prisma-postgres-byzantine-cable`) on 29 Dec 2026 using a newly generated additional Prisma Console Direct URL (schema only; no Neon data transfer), and a newly generated additional Prisma Console Pooled URL connected via a PostgreSQL client. However, the Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets). Consolidated changes remain on local `main`; no push or live deployment was performed.

## Repository and Git

- Updated local `main` from the fetched `origin/main`, preserving the merged Vercel pooling work from PR #8.
- Merged the Facebook publishing and Stage 3–5 feature branch into `main`. The conflict in `.env.example` was resolved to keep Vercel's pooled runtime contract and direct migration connection, with the optional local Neon direct-URL alias.
- The existing local branches `cleanup/documentation-alignment`, `feat/dashboard-ui-polish`, `feat/real-google-auth-meta-integrations`, `feat/stage-c-social-accounts`, `feat/stage-d2-posts-composer`, `feat/stage-e-approval-workflow`, `feat/stage-f1-facebook-publishing`, `feat/step-3-multi-tenant-security`, and `fix/auth-prerender-form-hydration` are ancestors of `main`. Their corresponding remote branches are also ancestors. `origin/chore/vercel-prisma-postgres-pooling` is included through `origin/main`.
- All discovered branch tips were backed up under `refs/backup/pre-release-2026-12-24/` before integration. Branch deletion is deferred until production release verification succeeds.
- GitHub PRs #1–#8 are closed/merged; no open PR was found in the inspected repository state.

## Local verification

| Check | Result |
|---|---|
| `npm ci` | Passed; Prisma Client generated. Lockfile unchanged. |
| `npm run lint` | Passed. |
| `npm run typecheck` | Passed. |
| `npm test` (29 Dec 2026) | Passed: **37 test files, 237 tests** (superseding the **28 Dec 2026** audit run of 37 test files, 221 tests). PostgreSQL tests used the guarded isolated local test database. No production database was used for tests. |
| `npm run build` | Passed with Next.js 16.4.6; public homepage and legal routes included. |
| `npx prisma migrate status` (legacy/local Neon) | Read-only check: 8 migrations found and up to date on the legacy/local Neon dev target only (Neon is not Production). |
| Production Prisma Postgres (`prisma-postgres-byzantine-cable`) — 29 Dec 2026 | **Schema migrated via Console Direct URL:** A newly generated additional Prisma Console Direct URL connected and applied all 8 existing committed migrations on **December 29, 2026** (migrated schema only; no application data was transferred from Neon). A newly generated additional Prisma Console Pooled URL connected via a PostgreSQL client. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (Vercel CLI could not pull five Production secrets). |

## Redacted environment audit

No variable values are included here. “Present” means present in the local ignored `.env`; `.env.local` was absent. On **29 Dec 2026**, `vercel env run` was successfully executed, a newly generated additional Prisma Console Direct URL applied all 8 migrations to Production Prisma Postgres, and a newly generated additional Prisma Console Pooled URL connected via a PostgreSQL client. However, the Vercel CLI could not pull five Production secrets, and the Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values (along with other Production environment variables) have **not** yet been independently verified at runtime.

| Variable | Present locally | Format valid | Required environment | Status |
|---|---:|---|---|---|
| `AUTH_GOOGLE_ID` | Yes | Yes, Google Web Client ID shape | Local, Preview, Production | Local format okay; client/secret pairing and console settings unverified. |
| `AUTH_GOOGLE_SECRET` | Yes | Plausible opaque secret; no Stripe-style key prefix | Local, Preview, Production | Cannot verify that it belongs to the configured client. |
| `AUTH_SECRET` | Yes | Yes; sufficient length and distinct from other configured secrets | Local, Preview, Production | Local value passes basic checks; Production unknown. |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` | No | Unverified (CLI could not pull) | Vercel Production & Preview runtime | Vercel Marketplace Prisma Postgres (`prisma-postgres-byzantine-cable`). Primary pooled runtime variable. Only a separate newly generated additional Prisma Console Pooled URL was tested via a PostgreSQL client; this Vercel-managed value has **not** yet been independently verified at runtime. Preview is configured for isolated Preview databases and never falls back to Production; a live Preview runtime connection has not yet been independently tested. |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL` | No | Unverified (CLI could not pull) | Vercel Production & Preview migrations | Primary direct TCP variable used by `prisma.config.ts`. Only a separate newly generated additional Prisma Console Direct URL was used to apply all 8 migrations on 29 Dec 2026 (schema only); this Vercel-managed value has **not** yet been independently verified at runtime. Preview is configured for isolated Preview databases; a live Preview runtime connection has not yet been independently tested. |
| `SOCIALFUSION_PRODUCTION_POSTGRES_URL` | No | N/A | Vercel Production & Preview migrations | Direct TCP fallback alias managed by Vercel integration. |
| `SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL` | No | N/A | Unused | Accelerate protocol (`prisma+postgres://...`); explicitly rejected by `@prisma/adapter-pg` and direct CLI migrations. |
| `DATABASE_URL` | Yes | Yes; PostgreSQL pooled host | Legacy/local dev only | Legacy/local Neon connection configured (not Production). Do **not** duplicate in Vercel Preview. |
| `DATABASE_URL_POOLED` | No | N/A | Production override (optional) / local | **Production only:** explicit pooled runtime override that takes precedence over `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` (must be a pooled PostgreSQL URL; fails closed if invalid). Ignored in **Preview**. Also optional for local/legacy dev. |
| `DATABASE_URL_UNPOOLED` | Yes | Yes; direct PostgreSQL host | Production override (optional) / local migrations | **Production only:** explicit direct migration override that takes precedence over `SOCIALFUSION_PRODUCTION_DATABASE_URL` (must be direct, non-pooled; fails closed if invalid). Ignored in **Preview**. Local value is a legacy/local direct Neon connection. |
| `META_APP_ID` | Yes | Yes, numeric ID shape | Local, Preview, Production | Local Facebook config present; production console and access status unknown. |
| `META_APP_SECRET` | Yes | Opaque secret present | Local, Preview, Production | Pairing and production assignment unverified. |
| `META_GRAPH_API_VERSION` | Yes | Yes, `vN.N` shape | Local, Preview, Production | Local value passes format check. |
| `META_FACEBOOK_REDIRECT_URI` | Yes | Valid URL | Local; production exact callback required | Local URI is not the required production callback. |
| `META_INSTAGRAM_APP_ID` | No | N/A | Optional unless Instagram connection is enabled | External Instagram connection is not configured locally. |
| `META_INSTAGRAM_APP_SECRET` | No | N/A | Optional unless Instagram connection is enabled | Not configured locally. |
| `META_INSTAGRAM_REDIRECT_URI` | No | N/A | Optional unless Instagram connection is enabled | Not configured locally. |
| `TOKEN_ENCRYPTION_KEY` | Yes | Yes; decodes to 32 bytes | Local, Preview, Production | Local format passes. Production key and rotation policy unknown. |
| `CLOUDINARY_CLOUD_NAME` | Yes | Present | Local, Preview, Production media uploads | Local value present. Production assignment unverified. |
| `CLOUDINARY_API_KEY` | Yes | Yes, numeric shape | Local, Preview, Production media uploads | Local format passes. |
| `CLOUDINARY_API_SECRET` | Yes | Opaque secret present | Local, Preview, Production media uploads | Production assignment unverified. |
| `AI_API_KEY` | No | N/A | Optional AI caption feature | Feature fails closed when unconfigured. |
| `AI_BASE_URL` | No | N/A | Optional AI caption feature | Feature fails closed when unconfigured. |
| `AI_MODEL` | No | N/A | Optional AI caption feature | Feature fails closed when unconfigured. |
| `AI_DAILY_REQUEST_LIMIT` | No | N/A | Optional | Application default applies. |
| Redis/BullMQ | No | N/A | Not required by current code | Scheduling worker integration is planned, not configured. |

### Secret handling and configuration findings

- `.env` is ignored and not tracked; `.env.example` is the only tracked env file found. No `.env.local` file was present.
- A scan across available Git history for common live/test Stripe, Google API, GitHub, AWS, PEM, and OAuth-secret token patterns found no matches. This is a pattern scan, not a guarantee against every secret format.
- Local Google ID format is valid and the local Google secret does not use the suspected `sk_live_` or `sk_test_` shape. Vercel values could not be checked, so any previously seen console-field mix-up remains unresolved there.
- Runtime (`src/lib/db-config.ts` → `src/config/env.ts` → `src/lib/db.ts`) accepts `postgres://` and `postgresql://` URLs. In **Production**, it prefers an explicit `DATABASE_URL_POOLED` override (validated pooled; fails closed if invalid) and falls back to `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` only when absent. In **Preview**, it strictly requires `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` and ignores `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED`. Prisma CLI (`prisma.config.ts`) in **Production** prefers an explicit `DATABASE_URL_UNPOOLED` override (validated direct, non-pooled; fails closed if invalid) and falls back to `SOCIALFUSION_PRODUCTION_DATABASE_URL` / `_POSTGRES_URL` only when absent; **Preview** strictly requires integration-managed direct variables and refuses pooled endpoints (`pooled.db.prisma.io`, PgBouncer/pooler hosts) and `prisma+postgres://` Accelerate URLs. Local development resolution is preserved.
- No automatic Production migration is attached to `npm run build`.
- No production environment values were committed to the repository or printed. On **29 Dec 2026**, `vercel env run` was successfully executed against Production, while five Production secrets could not be pulled by the CLI; not all Production environment variables have been independently verified.

## Public website and legal routes

Local code now has public `/`, `/privacy`, `/terms`, and `/data-deletion` routes. The protected route matcher continues to cover dashboard, accounts, media, posts, and calendar. The legal pages explicitly show draft status and mark missing operator, contact, retention, and policy decisions. Account deletion is not implemented.

The currently deployed `socialfusion.in` was observed redirecting `/` to `/login`; `/privacy`, `/terms`, and `/data-deletion` returned 404. The local changes are not deployed. These draft pages must be completed and reviewed before they are treated as launch-ready policies.

## Authentication, tenant safety, and deletion

- Auth.js resolves Google sign-ins to persistent database users; new Google users receive an organization. Matching email does not automatically link an existing account. Explicit linking is authenticated and protected by a signed HttpOnly cookie.
- Google requests the identity scopes `openid`, `email`, and `profile`; provider configuration enables PKCE and state checks. Code inspection does not verify Google Cloud consent, domain, redirect, or Production credential settings.
- Organization access is resolved from the authenticated database user and verified membership. Browser-provided organization IDs are treated as hints, and central permissions gate operations. Social OAuth credentials are AES-256-GCM encrypted and omitted from browser DTOs.
- The schema and code do not support safe self-service account deletion yet. A safe flow needs explicit owner transfer or organization disposition, member and auth-account handling, social-account token revocation/clearing, post and publish-history retention decisions, Cloudinary asset cleanup, AI usage treatment, backup expiry, and auditable completion. No deletion behavior was added.

## Social provider readiness

- Facebook uses Facebook Login to authorize a person's Pages and an explicit Page selector. Publishing targets eligible Pages; it does not target a personal timeline. The publisher requires the right granted permission and Page task, approval, owner/admin authorization, and persisted per-target outcomes.
- Instagram code uses the separate Instagram API with Instagram Login (`graph.instagram.com`) and separate credentials/scopes/callback. Local Instagram credentials are absent.
- Local Meta Facebook credentials exist, but the Facebook callback is not the production callback. Meta App Review and Advanced Access are unverified. No live Facebook or Instagram post was made in this audit.

## Vercel and external production checks

- **Production database target mismatch (29 Dec 2026):** Production uses **Vercel Marketplace Prisma Postgres (`prisma-postgres-byzantine-cable`)**. A newly generated additional Prisma Console Direct URL successfully connected and applied all 8 existing migrations on December 29, 2026 (migrated schema only; no application data was transferred from Neon), and a newly generated additional Prisma Console Pooled URL successfully connected using a PostgreSQL client; both point to the same populated database (**18 tables, ~8.8 MB**). However, Prisma Studio's selected `main` branch shows **0 tables** and a different endpoint, and Production Vercel logs report Prisma **`P2021: public.User does not exist`**. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets). `src/lib/db-config.ts` now honors explicit Production-only `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED` overrides ahead of integration-managed variables; no Vercel variables have been modified yet. Neon remains only as a legacy/local development configuration.
- **Deployment & remaining Vercel checks:** On **29 Dec 2026**, `vercel env run` was successfully executed against Production, but five Production secrets could not be pulled by the CLI; not all Production environment variables have been independently verified. Live deployment from consolidated `main`, Git push, Production branch/domain settings, and a live Preview runtime connection remain unverified.
- The intended configuration is Production branch `main`, domains `socialfusion.in` and `www.socialfusion.in`, and exact callbacks documented in `docs/PRODUCTION_SETUP.md`.
- Preview is configured for isolated Preview databases under `SOCIALFUSION_PRODUCTION_*` and must never fall back to Production database credentials. A live Preview runtime connection has not yet been independently tested.
- If DNS is managed in Hostinger, confirm the apex and `www` records point to the Vercel project after Vercel confirms the expected domains. No Hostinger account configuration was available in this audit.

## Release blockers and next steps

1. Inspect the linked Vercel project and Vercel Dashboard to review Production branch, domain assignments, deployment commit, and environment-variable **names and environments** (including the five Production secrets that the CLI could not pull) without displaying or pulling secrets. Confirm Production is set to `main`.
2. **Database schema migration completed; target mismatch diagnosed (29 Dec 2026):** All 8 existing migrations were applied to Production `prisma-postgres-byzantine-cable` using a newly generated additional Prisma Console Direct URL (migrated schema only; no Neon data transfer), and a newly generated additional Prisma Console Pooled URL connected via a PostgreSQL client; both target the same **18-table (~8.8 MB)** database. Meanwhile, Prisma Studio's selected `main` branch shows **0 tables** and Production Vercel logs report `P2021: public.User does not exist`. `src/lib/db-config.ts` now allows explicit **Production-only** `DATABASE_URL_POOLED` (pooled) and `DATABASE_URL_UNPOOLED` (direct) overrides to take precedence over `SOCIALFUSION_PRODUCTION_*` (no Vercel variables were changed in this task). Remaining database verification: align Production Vercel variables with the populated 18-table database (and independently verify runtime), verify **no** stale manual `DATABASE_URL*` overrides exist in **Preview** (Preview also ignores them in code), independently test a live Preview runtime connection, and confirm backup/restore readiness before adding real customer data.
3. In Google Cloud, verify the Web Client ID/secret pairing, exact production callback `https://socialfusion.in/api/auth/callback/google`, OAuth branding, external audience, verified domain, privacy/terms URLs, and publishing status. Keep Preview credentials appropriately separated.
4. In Meta, verify Facebook and Instagram product settings, exact production callbacks, permissions, Page test account, and App Review/Advanced Access. Complete a controlled test only after those checks.
5. Replace every legal placeholder with the actual operator, contact, effective date, provider, retention, and terms information; have the operator review it. Define a monitored deletion request and safe operational process before advertising deletion support.
6. Verify Cloudinary Production configuration and run authenticated smoke checks on the intended Production deployment. Keep the local passing test results as build evidence only.
7. Once all gates pass, commit the completed release changes on `main`, push normally, verify the Vercel Production deployment and both domains, then delete obsolete local/remote branches while retaining the backup refs through release verification.

Until these blockers are cleared, do not push `main` because it triggers Production deployment.
