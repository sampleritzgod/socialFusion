#!/usr/bin/env bash
set -euo pipefail

CLOUDFLARED_BIN="${CLOUDFLARED_BIN:-cloudflared}"
LOCAL_CHECK_URL="${LOCAL_CHECK_URL:-http://127.0.0.1:3000}"

if ! command -v "$CLOUDFLARED_BIN" >/dev/null 2>&1; then
  cat >&2 <<'EOF'
Error: cloudflared is not installed on this machine.

Install it on macOS with:
  brew install cloudflared

Then re-run:
  npm run tunnel:dev
EOF
  exit 1
fi

if ! curl -sS --connect-timeout 2 --max-time 4 -o /dev/null "$LOCAL_CHECK_URL"; then
  cat >&2 <<EOF
Error: Local SocialFusion server is not reachable at ${LOCAL_CHECK_URL}.

Start it in another terminal first:
  npm run dev

Wait until http://localhost:3000 is ready, then re-run:
  npm run tunnel:dev
EOF
  exit 1
fi

cat <<'EOF'
Starting temporary Cloudflare Quick Tunnel for SocialFusion (port 3000 only)...

Notes:
- Only the local Next.js server on http://localhost:3000 is exposed.
  Never expose PostgreSQL, Redis, Prisma Studio, or other development ports.
- Anyone with the generated public trycloudflare.com URL can reach your local app.
- Copy the generated https://...trycloudflare.com URL printed below and append:
    /api/integrations/instagram/callback
- Do not use --allowed-mail for OAuth callback testing (it breaks provider redirects).
- Press Ctrl+C when finished to close the tunnel immediately.

EOF

exec "$CLOUDFLARED_BIN" tunnel --url http://localhost:3000
