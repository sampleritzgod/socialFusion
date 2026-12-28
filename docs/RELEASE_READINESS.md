# SocialFusion Release Readiness

**Audit date:** 28 Dec 2026
**Decision:** Blocked for production push. Consolidated changes are on local `main`; no push or deployment was performed.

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
| `npm test` | Passed: 37 test files, 221 tests. PostgreSQL tests used the guarded isolated local test database. No production database was used for tests. |
| `npm run build` | Passed with Next.js 16.4.6; public homepage and legal routes included. |
| `npx prisma migrate status` | Read-only check: 8 migrations found and up to date on the locally configured Neon target. This is not evidence about Vercel Production. |

## Redacted environment audit

No variable values are included here. “Present” means present in the local ignored `.env`; `.env.local` was absent. Production assignments could not be inspected because the Vercel CLI session requires sign-in.

| Variable | Present locally | Format valid | Required environment | Status |
|---|---:|---|---|---|
| `AUTH_GOOGLE_ID` | Yes | Yes, Google Web Client ID shape | Local, Preview, Production | Local format okay; client/secret pairing and console settings unverified. |
| `AUTH_GOOGLE_SECRET` | Yes | Plausible opaque secret; no Stripe-style key prefix | Local, Preview, Production | Cannot verify that it belongs to the configured client. |
| `AUTH_SECRET` | Yes | Yes; sufficient length and distinct from other configured secrets | Local, Preview, Production | Local value passes basic checks; Production unknown. |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` | No | N/A | Vercel Production & Preview runtime | Managed by Vercel Marketplace Prisma Postgres (`prisma-postgres-byzantine-cable`). Primary pooled runtime URL; Preview receives isolated branch URLs. |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL` | No | N/A | Vercel Production & Preview migrations | Managed by Vercel Marketplace Prisma Postgres. Primary direct TCP URL used by `prisma.config.ts`. |
| `SOCIALFUSION_PRODUCTION_POSTGRES_URL` | No | N/A | Vercel Production & Preview migrations | Direct TCP fallback alias managed by Vercel integration. |
| `SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL` | No | N/A | Unused | Accelerate protocol (`prisma+postgres://...`); explicitly rejected by `@prisma/adapter-pg` and direct CLI migrations. |
| `DATABASE_URL` | Yes | Yes; PostgreSQL pooled host | Local dev only | Local Neon connection configured. Do **not** duplicate in Vercel Preview. |
| `DATABASE_URL_POOLED` | No | N/A | Optional local / legacy Production | Optional locally; superseded by `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` on Vercel. |
| `DATABASE_URL_UNPOOLED` | Yes | Yes; direct PostgreSQL host | Local Prisma migrations | Local direct Neon migration connection configured. |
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
- Runtime (`src/lib/db-config.ts` → `src/config/env.ts` → `src/lib/db.ts`) prefers `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` and fails closed if missing in Production (when integration vars exist) or Preview (never falling back to unprefixed/Production variables). Prisma CLI (`prisma.config.ts`) requires a direct non-pooled PostgreSQL URL (`SOCIALFUSION_PRODUCTION_DATABASE_URL` / `_POSTGRES_URL` on Vercel, `DATABASE_URL_UNPOOLED` locally) and refuses pooled or `prisma+postgres://` Accelerate URLs.
- No automatic Production migration is attached to `npm run build`.
- No production environment values were pulled into the repository or printed. Vercel CLI reported that login is required; no `vercel env pull` was run.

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

- Vercel project linkage, Production branch, Production/Preview variable assignments, current deployment commit, and project domains remain unverified because CLI authentication expired. The repository does not contain `.vercel/project.json`.
- The intended configuration is Production branch `main`, domains `socialfusion.in` and `www.socialfusion.in`, and exact callbacks documented in `docs/PRODUCTION_SETUP.md`.
- No production migration, deploy, or Git push was performed. The read-only Neon status belongs only to the configured local target.
- If DNS is managed in Hostinger, confirm the apex and `www` records point to the Vercel project after Vercel confirms the expected domains. No Hostinger account configuration was available in this audit.

## Release blockers and next steps

1. Sign in to Vercel locally and link the intended project. Inspect Production branch, domain assignments, deployment commit, and environment-variable **names and environments** without displaying or pulling secrets. Confirm Production is set to `main`.
2. In Vercel (`social-fusion`), confirm the `prisma-postgres-byzantine-cable` (`SOCIALFUSION_PRODUCTION`) integration variables are present in both **Production** and **Preview** (without displaying secrets), verify **no** stale manual `DATABASE_URL*` overrides exist in Preview that could mask Preview DB isolation, confirm backup/restore readiness, and run read-only `npx vercel env run -e production -- npx prisma migrate status` before deciding whether to run `db:deploy`. Do not run migrations until target and backup are verified.
3. In Google Cloud, verify the Web Client ID/secret pairing, exact production callback `https://socialfusion.in/api/auth/callback/google`, OAuth branding, external audience, verified domain, privacy/terms URLs, and publishing status. Keep Preview credentials appropriately separated.
4. In Meta, verify Facebook and Instagram product settings, exact production callbacks, permissions, Page test account, and App Review/Advanced Access. Complete a controlled test only after those checks.
5. Replace every legal placeholder with the actual operator, contact, effective date, provider, retention, and terms information; have the operator review it. Define a monitored deletion request and safe operational process before advertising deletion support.
6. Verify Cloudinary Production configuration and run authenticated smoke checks on the intended Production deployment. Keep the local passing test results as build evidence only.
7. Once all gates pass, commit the completed release changes on `main`, push normally, verify the Vercel Production deployment and both domains, then delete obsolete local/remote branches while retaining the backup refs through release verification.

Until these blockers are cleared, do not push `main` because it triggers Production deployment.
