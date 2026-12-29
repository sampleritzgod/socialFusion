# SocialFusion — Production Database & OAuth Setup

This guide configures the existing Next.js 16 + Prisma 7 application on Vercel with the **Vercel Marketplace Prisma Postgres** integration (`prisma-postgres-byzantine-cable`, prefix `SOCIALFUSION_PRODUCTION`) and the OAuth integrations already present in the codebase.

## 1. Vercel Marketplace Prisma Postgres & environment isolation

The Vercel project `social-fusion` is connected to the Marketplace Prisma Postgres resource **`prisma-postgres-byzantine-cable`** with connection name **`SOCIALFUSION_PRODUCTION`**.

> **Production DB migration status (29 Dec 2026):** Production uses **Vercel Marketplace Prisma Postgres (`prisma-postgres-byzantine-cable`)**. A newly generated additional Prisma Console Direct URL successfully connected and all **8 existing committed migrations** were applied to the Production database on **December 29, 2026** using that direct connection (migrated schema only; no application data was transferred from Neon). A newly generated additional Prisma Console Pooled URL successfully connected using a PostgreSQL client. Both additional Console URLs point to the same populated database (**18 tables, ~8.8 MB**). By contrast, Prisma Studio's selected `main` branch shows **0 tables** and a different endpoint, and Production Vercel logs report **`P2021: public.User does not exist`**. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets). `src/lib/db-config.ts` now prioritizes explicit Production-only `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED` overrides ahead of `SOCIALFUSION_PRODUCTION_*` (no Vercel variables have been changed yet). Neon remains only as a legacy/local development configuration. Preview is configured for isolated Preview databases under `SOCIALFUSION_PRODUCTION_*` (ignoring `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED` and never falling back to Production credentials), and a live Preview runtime connection has not yet been independently tested. Live Vercel Production deployment from consolidated `main` has **not** been completed.

Configured Vercel integration settings:
- **Production:** connected (`Create Preview Database`: disabled).
- **Preview:** connected (`Create Preview Database`: **enabled** — configured for isolated Preview databases injected under the same `SOCIALFUSION_PRODUCTION_*` variable names; a live Preview runtime connection has not yet been independently tested).
- **Sensitive credentials:** enabled.

### Integration variable semantics

| Variable injected by Vercel | Connection type | Role in SocialFusion |
|---|---|---|
| `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` | Pooled TCP (`pooled.db.prisma.io`) | **Runtime traffic** (`@prisma/adapter-pg` in Production & Preview) |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL` | Direct TCP (`db.prisma.io:5432`) | **Prisma CLI migrations** (`prisma.config.ts`) |
| `SOCIALFUSION_PRODUCTION_POSTGRES_URL` | Direct TCP alias | Secondary direct migration fallback |
| `SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL` | Accelerate (`prisma+postgres://...`) | **Unused** — rejected by `@prisma/adapter-pg` and direct migrations |

### Resolution and isolation rules (`src/lib/db-config.ts`)
- **Accepted URL schemes:** both `postgres://` and `postgresql://` are accepted and validated via the `URL` parser (with matching outer quotes stripped and unbalanced quotes/malformed URLs rejected without exposing credentials).
- **Production (`VERCEL_ENV=production`):**
  - **Runtime:** prefers an explicitly configured **`DATABASE_URL_POOLED`** override (must validate as a pooled PostgreSQL URL; fails closed without falling back if invalid). Only when `DATABASE_URL_POOLED` is absent does it fall back to `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` (pooled).
  - **Migrations:** prefers an explicitly configured **`DATABASE_URL_UNPOOLED`** override (must validate as a direct, non-pooled PostgreSQL URL; fails closed without falling back if invalid). Only when `DATABASE_URL_UNPOOLED` is absent does it fall back to `SOCIALFUSION_PRODUCTION_DATABASE_URL` (or `_POSTGRES_URL`, direct).
  - Never silently runs migrations through a pooled URL or falls back from integration vars to direct/Accelerate URLs.
- **Preview (`VERCEL_ENV=preview`):** configured for isolated Preview databases and strictly accepts only the isolated Preview `SOCIALFUSION_PRODUCTION_*` variables. **Never** accepts Production overrides from `DATABASE_URL_POOLED` or `DATABASE_URL_UNPOOLED`, and never falls back to `DATABASE_URL` or Production credentials. **Do not** manually add unprefixed `DATABASE_URL*` overrides to Preview, as manual variables can mask or collide with the integration's Preview database isolation. A live Preview runtime connection has not yet been independently tested.
- **Local development (legacy Neon / local PostgreSQL only — not Production):** continues using standard `DATABASE_URL` / `DATABASE_URL_POOLED` / `DATABASE_URL_UNPOOLED`. Neon is retained only as a legacy/local development option and is not the Production database.
- **Tests:** `tests/helpers/test-db.ts` strictly enforces `localhost`/`127.0.0.1` and a `*_test` database (`socialfusion_test`), refusing any Production, Preview, or Neon host.

Do not rename, duplicate, or delete the `SOCIALFUSION_PRODUCTION_*` variables managed by Vercel.

## 2. Apply committed migrations to production

> **Initial schema migration completed (29 Dec 2026):** All 8 existing committed migrations were successfully applied to the Production Prisma Postgres database (`prisma-postgres-byzantine-cable`) on December 29, 2026 using a newly generated additional Prisma Console Direct URL (migrated schema only; no application data was transferred from Neon). A newly generated additional Prisma Console Pooled URL also successfully connected via a PostgreSQL client. The Vercel integration-managed `SOCIALFUSION_PRODUCTION_DATABASE_URL` and `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` values have **not** yet been independently verified at runtime (the Vercel CLI could not pull five Production secrets). Use the procedure below to inspect status or apply future committed migrations.

First link a local checkout of this repository to the same Vercel project:

```bash
npx vercel login
npx vercel link
```

Select the Vercel team and the existing `social-fusion` project when prompted.

Run the committed migrations against the Production environment:

```bash
npx vercel env run -e production -- npm run db:deploy
npx vercel env run -e production -- npx prisma migrate status
```

The expected final status is that the database schema is up to date.

Important:
- Use `npm run db:deploy` / `prisma migrate deploy` for production.
- Do **not** use `prisma migrate dev` against production.
- Do not run seed, reset, drop, or destructive database commands against production.
- Never paste database URLs or passwords into chat, GitHub files, issue comments, or screenshots.
- Keep a database backup/restore path before adding real customer data.

After the migration succeeds, redeploy the Production deployment so it runs with the new Production environment variables.

## 3. Required Vercel Production environment variables

Add credentials in **Vercel → SocialFusion → Settings → Environment Variables**. Select **Production** for each value. Keep secrets server-side; never use a `NEXT_PUBLIC_` prefix for these variables.

### Database (managed automatically by Vercel Prisma Postgres)

Do **not** manually duplicate credentials when the integration is connected. Confirm these variable **names** exist under **Production** and **Preview**:

| Variable | Role |
|---|---|
| `SOCIALFUSION_PRODUCTION_DATABASE_URL_POOLED` | Pooled runtime connection (`@prisma/adapter-pg`, `postgres://` or `postgresql://`) |
| `SOCIALFUSION_PRODUCTION_DATABASE_URL` | Direct TCP connection (Prisma CLI migrations, `postgres://` or `postgresql://`) |
| `SOCIALFUSION_PRODUCTION_POSTGRES_URL` | Direct TCP fallback alias |
| `SOCIALFUSION_PRODUCTION_PRISMA_DATABASE_URL` | Accelerate URL (not used by this codebase; rejected) |

Local/legacy development (for example, local Neon or local PostgreSQL) continues using `DATABASE_URL`, `DATABASE_URL_POOLED`, and `DATABASE_URL_UNPOOLED` in `.env` (never committed). In **Vercel Production only**, explicitly setting `DATABASE_URL_POOLED` (pooled) or `DATABASE_URL_UNPOOLED` (direct) overrides the integration-managed `SOCIALFUSION_PRODUCTION_*` variables. Scope any such overrides strictly to **Production** — `VERCEL_ENV=preview` ignores them and uses only its isolated Preview database.

> Do **not** add `prisma migrate deploy` to the Vercel `build` command. Run migrations intentionally via `npx vercel env run -e production -- npm run db:deploy` after verifying the target database and backup readiness.

### Application authentication

| Variable | Value |
|---|---|
| `AUTH_SECRET` | A newly generated random secret (at least 32 random bytes recommended) |
| `AUTH_GOOGLE_ID` | Google OAuth Web Client ID |
| `AUTH_GOOGLE_SECRET` | Google OAuth Web Client secret |

Generate an Auth.js secret locally with:

```bash
openssl rand -base64 32
```

### Facebook Pages connection (Meta)

| Variable | Value |
|---|---|
| `META_APP_ID` | Meta app ID for the Facebook Login product |
| `META_APP_SECRET` | Meta app secret |
| `META_GRAPH_API_VERSION` | `v25.0` |
| `META_FACEBOOK_REDIRECT_URI` | `https://socialfusion.in/api/integrations/facebook/callback` |

The implemented Facebook Page flow requests `pages_show_list` and `pages_read_engagement`. It is an external social-account connection, not Facebook-based sign-in to SocialFusion.

### Instagram Professional connection (Instagram Login)

| Variable | Value |
|---|---|
| `META_INSTAGRAM_APP_ID` | Instagram Login app/client ID from Meta |
| `META_INSTAGRAM_APP_SECRET` | Instagram Login app/client secret |
| `META_INSTAGRAM_REDIRECT_URI` | `https://socialfusion.in/api/integrations/instagram/callback` |

The current Instagram flow is for eligible Business/Creator accounts and requests `instagram_business_basic`. Connecting an account does not by itself mean that live content publishing has been implemented or approved; publishing permissions and publishing API calls are a separate milestone.

### Encryption key for connected social accounts

Generate a separate key locally:

```bash
openssl rand -base64 32
```

Save it as `TOKEN_ENCRYPTION_KEY` in Vercel Production. It must decode to exactly 32 bytes. Do not rotate this key after encrypted tokens exist unless a deliberate re-encryption/key-version migration is planned.

### Other production services

If the production Media Library is expected to accept uploads, configure the Cloudinary credentials used by this codebase:
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

The production media storage adapter fails closed when no cloud storage is configured; local filesystem media is not a durable Vercel production store.

## 4. Google OAuth Web Client

In Google Cloud Console:

1. Create/select a Google Cloud project.
2. Configure the OAuth consent screen and add test users while the app is in testing.
3. Create an OAuth client of type **Web application**.
4. Add this exact Authorized redirect URI:

```
https://socialfusion.in/api/auth/callback/google
```

5. Copy the Client ID and Client Secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` in Vercel Production.
6. Redeploy Production and test sign-in with a Google account whose email is verified.

For local development, add the separate redirect URI `http://localhost:3000/api/auth/callback/google` to the Google client and use local credentials only in the local environment.

## 5. Meta Developer App

The project already has separate OAuth flows for Facebook Pages and Instagram Professional accounts.

1. In Meta for Developers, create/select the app and add the **Facebook Login** product for the Facebook Pages flow.
2. Register the exact Facebook callback URI:
   `https://socialfusion.in/api/integrations/facebook/callback`.
3. Configure the permissions used by the implemented flow: `pages_show_list`, `pages_read_engagement`.
4. Add the **Instagram API with Instagram Login** product/flow and register:
   `https://socialfusion.in/api/integrations/instagram/callback`.
5. Copy the relevant app credentials into the matching Vercel variables above.
6. Test first with Meta app admins/developers/testers and eligible Facebook Pages / Instagram Business or Creator accounts.
7. Request Meta App Review and Advanced Access for permissions before onboarding people who do not have a role on the Meta app.

The app's Development Mode is not equivalent to public access. Unapproved permissions/features are restricted to people with a role on the app. App Review requires Meta to be able to test the permission-dependent workflow.

## 6. Verify production

After environment variables are saved and Production is redeployed:

1. Open `https://socialfusion.in/api/health` to confirm the app is serving requests. This is a liveness endpoint, not a database health check.
2. Open `/login` and confirm the Google button is enabled.
3. Test Google sign-in and sign-out.
4. Register/sign in with email and password, then test sign-out.
5. Check that the created user and initial organization persist after a new browser session.
6. Sign in to `/accounts` and test Meta OAuth using app-role test accounts.
7. Confirm social access tokens are stored encrypted and never returned to the browser.
8. Test a second user and verify organization data remains isolated.

Do not invite the general public until the production database migration, application authentication, tenant isolation, backup/restore, and relevant provider review requirements have been verified.

## 7. Important distinction: sign-in vs social account connection

- **Google sign-in** authenticates a person into SocialFusion.
- **Facebook Pages OAuth** connects a Facebook Page to a SocialFusion organization.
- **Instagram Login** connects an eligible Instagram Professional account to a SocialFusion organization.

The current Auth.js provider configuration contains Credentials and Google. Facebook Login is currently implemented for Page connection, not as a Facebook identity provider for signing into SocialFusion.

Live Facebook/Instagram publishing, scheduling execution, and platform App Review are separate from merely connecting the accounts.
