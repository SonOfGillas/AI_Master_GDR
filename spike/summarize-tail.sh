#!/usr/bin/env bash
# Summarizes CPU and wall time per endpoint from `wrangler tail --format json` output.
# Usage: ./summarize-tail.sh tail.jsonl
set -euo pipefail
jq -rs '
  map(select(.event.request.url != null))
  | map({path: (.event.request.url | sub("^https?://[^/]+"; "") | sub("&key=[^&]*"; "")),
         cpu: (.cpuTime // null), wall: (.wallTime // null), outcome})
  | group_by(.path)
  | map({path: .[0].path, n: length,
         cpu_ms_max: (map(.cpu) | max), cpu_ms_avg: ((map(.cpu) | add) / length),
         wall_ms_max: (map(.wall) | max), outcomes: (map(.outcome) | unique | join(","))})
  | (["path","n","cpu_avg","cpu_max","wall_max","outcome"] | @tsv),
    (.[] | [.path, .n, (.cpu_ms_avg|tostring), (.cpu_ms_max|tostring), (.wall_ms_max|tostring), .outcomes] | @tsv)
' "$1" | column -t -s $'\t'
