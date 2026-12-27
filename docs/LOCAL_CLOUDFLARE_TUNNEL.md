# Local Cloudflare Quick Tunnel Setup (Meta OAuth Testing)

This guide covers exposing your local **SocialFusion** Next.js server (port `3000`) through a temporary public HTTPS URL using Cloudflare Quick Tunnels — without deploying to Vercel or using ngrok.

> **Important scope note:** This setup is strictly for temporary local developer testing. No production deployment or database change is performed.

---

## Step-by-step workflow (macOS)

1. **Install `cloudflared` on macOS** (not installed automatically by this repo):
   ```bash
   brew install cloudflared
   ```

2. **Start SocialFusion locally** in Terminal 1:
   ```bash
   npm run dev
   ```
   Wait until Next.js reports it is ready at `http://localhost:3000`.

3. **Open a second terminal** (Terminal 2) in the repository root.

4. **Start the Cloudflare Quick Tunnel:**
   ```bash
   npm run tunnel:dev
   ```
   Under the hood, [scripts/dev-cloudflare-tunnel.sh](../scripts/dev-cloudflare-tunnel.sh) checks for `cloudflared`, confirms `http://127.0.0.1:3000` is reachable, and runs:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   The tunnel stays in the foreground and prints a temporary HTTPS URL in your terminal.

5. **Copy the generated `https://...trycloudflare.com` URL** printed by `cloudflared` (each run produces a new random temporary URL).

6. **Append the OAuth callback path:**
   ```text
   <TUNNEL_HTTPS_URL>/api/integrations/instagram/callback
   ```
   *(Do not use a hardcoded or fictional hostname; always use the exact URL printed in Step 5.)*

7. **Register that exact callback URL in Meta** inside your Meta Developer App's valid OAuth redirect URIs list.

8. **Configure the same redirect URL in your local `.env`:**
   - Set `META_INSTAGRAM_REDIRECT_URI` to the exact `<TUNNEL_HTTPS_URL>/api/integrations/instagram/callback` value.
   - When opening SocialFusion through the tunnel origin during OAuth testing, also set `AUTH_URL` to `<TUNNEL_HTTPS_URL>` so Auth.js session cookies and OAuth state cookies match the HTTPS origin.
   - Never commit `.env` or `.env.local` (both are ignored by `.gitignore`).

9. **Restart `npm run dev`** in Terminal 1 after updating `.env` so the server loads the new redirect URL.

10. **Stop the tunnel immediately after testing** by pressing `Ctrl+C` in Terminal 2. Remember to update or revert your local `.env` values once finished.

---

## Security requirements & warnings

- **Public exposure warning:** Anyone who obtains the temporary `trycloudflare.com` URL can reach your exposed local Next.js application until you stop the tunnel with `Ctrl+C`.
- **Port 3000 only:** Only expose the Next.js server on `http://localhost:3000`. Never tunnel PostgreSQL (`5432`), Redis (`6379`), Prisma Studio (`5555`), or any other development port.
- **Keep auth & CSRF active:** Never disable Auth.js authentication, CSRF checks, or single-use OAuth state/nonce verification during tunnel testing.
- **Do not use `--allowed-mail`:** Cloudflare email-gated access (`--allowed-mail`) intercepts the incoming HTTP redirect from Meta and breaks the OAuth callback flow.
- **Protect secrets:** Never print, paste, or commit `.env`, `.env.local`, OAuth tokens, cookies, `AUTH_SECRET`, or `TOKEN_ENCRYPTION_KEY`.
- **Keep it temporary:** Close the tunnel as soon as OAuth testing is done.

---

## Important Instagram OAuth compatibility notice

> **Warning — OAuth architecture mismatch:** Do **not** assume a working Cloudflare Quick Tunnel completes Instagram integration by itself.

SocialFusion currently implements the **Instagram API with Instagram Login** architecture:
- Authorize: `https://www.instagram.com/oauth/authorize` (`enable_fb_login=0`)
- Token exchange: `https://api.instagram.com/oauth/access_token`
- Graph API: `https://graph.instagram.com` (`v25.0`)
- Implemented callback route: `/api/integrations/instagram/callback`
- Source: `src/services/integrations/instagram-oauth.ts`

If your Meta Developer App is being prepared with **Instagram API with Unified Login** (which uses a different authentication flow and Configuration ID model), **those two flows are not interchangeable**.

- This tunnel setup does **not** alter Instagram OAuth architecture, add Configuration ID handling, replace Meta credentials, or modify Instagram publishing logic.
- A separate **Unified Login migration** must be completed and verified before connecting against a Unified Login Meta App configuration.
- Always ensure the redirect URL registered in Meta and `.env` matches the OAuth flow actually implemented in SocialFusion.
