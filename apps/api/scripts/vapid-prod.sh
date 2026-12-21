#!/usr/bin/env bash
# Makes a new VAPID key pair for push notifications and stores it straight into the production
# Worker's secrets (docs/DEPLOY.md). The keys are never printed or written to disk.
# Run once; running it again replaces the keys and every phone must re-enable notifications.
set -euo pipefail
CF_ENV="${HOME}/.config/ai-master-gdr/cloudflare.env"
if [[ -f "$CF_ENV" ]]; then
  set -a; . "$CF_ENV"; set +a
fi
cd "$(dirname "$0")/.."
keys=$(node -e '
const { generateKeyPairSync } = require("node:crypto");
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const j = privateKey.export({ format: "jwk" });
const x = Buffer.from(j.x, "base64url"), y = Buffer.from(j.y, "base64url");
process.stdout.write(Buffer.concat([Buffer.from([4]), x, y]).toString("base64url") + " " + j.d);
')
printf '%s' "${keys% *}" | npx wrangler secret put VAPID_PUBLIC_KEY --env prod
printf '%s' "${keys#* }" | npx wrangler secret put VAPID_PRIVATE_KEY --env prod
unset keys
echo "Chiavi VAPID impostate sul Worker di produzione."
