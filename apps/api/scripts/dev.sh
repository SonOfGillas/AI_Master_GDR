#!/usr/bin/env bash
# Starts the API locally. Loads the Cloudflare token (for Workers AI embeddings) from outside the repo.
set -euo pipefail
CF_ENV="${HOME}/.config/ai-master-gdr/cloudflare.env"
if [[ -f "$CF_ENV" ]]; then
  set -a; . "$CF_ENV"; set +a
else
  echo "Attenzione: $CF_ENV non trovato, gli embedding di Workers AI non funzioneranno." >&2
fi
cd "$(dirname "$0")/.."
exec npx wrangler dev --port 8787 "$@"
