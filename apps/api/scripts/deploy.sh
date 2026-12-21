#!/usr/bin/env bash
# Production deploy of the API Worker (docs/DEPLOY.md). Runs typecheck and tests first; the Cloudflare
# token comes from the same file as scripts/dev.sh, so `wrangler login` is not needed.
set -euo pipefail
CF_ENV="${HOME}/.config/ai-master-gdr/cloudflare.env"
if [[ -f "$CF_ENV" ]]; then
  set -a; . "$CF_ENV"; set +a
fi
cd "$(dirname "$0")/.."
npx tsc --noEmit
npx vitest run
exec npx wrangler deploy --env prod "$@"
