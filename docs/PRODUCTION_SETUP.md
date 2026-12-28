# SocialFusion — Production Database & OAuth Setup

This guide configures the existing Next.js 16 + Prisma 7 application on Vercel with a managed PostgreSQL database and the OAuth integrations already present in the codebase.

## 1. Create and connect managed PostgreSQL

Use the **Prisma Postgres** Vercel Marketplace integration for the first production database.

1. Open the SocialFusion project in the Vercel dashboard.
2. Open **Storage** and choose **Create Database**.
3. Select **Prisma Postgres**, create the database in a region close to the Vercel deployment, and connect it to this SocialFusion project.
4. Connect it to **Production**. Do not point Preview deployments at the production database. Add a separate preview database later if preview testing is needed.
5. Let the integration create its environment variables. Do not replace these with guessed connection strings.

The integration supplies:
- `DATABASE_URL`: direct PostgreSQL connection. Prisma CLI migration commands use this URL.
- `DATABASE_URL_POOLED`: pooled connection for application traffic.
- `POSTGRES_URL` and `PRISMA_DATABASE_URL`: additional integration variables.

The application runtime prefers `DATABASE_URL_POOLED` and falls back to `DATABASE_URL`. `prisma.config.ts` uses `DATABASE_URL_UNPOOLED` when explicitly set, then falls back to direct `DATABASE_URL` for migrations. For local Neon development, `DATABASE_URL` may hold the pooled URL and `DATABASE_URL_UNPOOLED` the direct URL. Keep Production, Preview, and local database credentials separated; never point integration tests at a production database.

## 2. Apply committed migrations to production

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
