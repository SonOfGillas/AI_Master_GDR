#!/usr/bin/env bash
# Runs every Phase 0 measurement against a deployed (or `wrangler dev --remote`) spike.
# Usage: SPIKE_URL=https://ai-master-gdr-spike.<sub>.workers.dev ADMIN_KEY=... ./run-spike.sh
# In another terminal, first run:  npm run tail > tail.jsonl
set -euo pipefail
: "${SPIKE_URL:?set SPIKE_URL}" "${ADMIN_KEY:?set ADMIN_KEY}"

call() { # method path
  printf '\n### %s %s\n' "$1" "$2"
  curl -sS -X "$1" -H "x-admin-key: $ADMIN_KEY" -H 'content-type: application/json' \
    ${3:+--data "$3"} "$SPIKE_URL$2" | head -c 1500
  echo
}

call POST /spike/reset

# 1. FTS5: 2,000 rows in 4 batches, then 5 queries
for from in 0 500 1000 1500; do call POST "/spike/fts/seed?from=$from&count=500"; done
for q in "tiro+per+colpire+svantaggio" "riposo+breve+punti+ferita" "incantesimo+concentrazione" "copertura+parziale+nemico+nascosto" "veleni+tiro+salvezza"; do
  call GET "/spike/fts/query?q=$q"
done

# 2. bge-m3 embeddings: 1 text, then a batch of 50
call POST "/spike/embed?n=1"
call POST "/spike/embed?n=50"

# 3. int8 cosine: 2,000 random unit vectors (CPU-equivalent to real ones), then scans
for from in 0 500 1000 1500; do call POST "/spike/vec/seed?source=random&from=$from&count=500"; done
for i in 1 2 3 4 5; do call GET "/spike/vec/scan?mode=full&qsource=random"; done
for i in 1 2 3; do call GET "/spike/vec/scan?mode=two_stage&qsource=random"; done
call GET "/spike/vec/scan?mode=full&qsource=ai"

# 4. LLM streaming (open the page in 2 tabs and press "Connetti WebSocket" first)
call POST /spike/llm '{"prompt":"Aldo entra nella taverna del porto, fradicio di pioggia, e cerca il contrabbandiere."}'
call GET /spike/status
