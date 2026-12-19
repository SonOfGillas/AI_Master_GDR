#!/usr/bin/env python3
"""Rules retrieval eval (plan, Phase 2): the right page in the top 5 for at least 24/30 questions.

  python tools/eval/run_eval.py --campaign ID [--k 5] [--api http://localhost:8787]
"""

import argparse
import json
import sys
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ingest"))
from client import Client, admin_key  # noqa: E402


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--campaign", required=True)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--api", default="http://localhost:8787")
    p.add_argument("--file", default=str(Path(__file__).with_name("rules_questions.jsonl")))
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    client = Client(args.api, admin_key())
    questions = [json.loads(l) for l in Path(args.file).read_text().splitlines() if l.strip()]
    hits = 0
    for q in questions:
        res = client.call("GET", f"/admin/campaigns/{args.campaign}/search?k={args.k}&q={urllib.parse.quote(q['q'])}")
        expected = set(q["pages"])
        rank = None
        for i, r in enumerate(res["results"], 1):
            pages = set(range(r["page_from"] or 0, (r["page_to"] or r["page_from"] or 0) + 1))
            if pages & expected:
                rank = i
                break
        hits += rank is not None
        mark = f"#{rank}" if rank else "--"
        print(f"{mark:>3}  {q['id']:>2}. {q['topic']}")
        if args.verbose or not rank:
            for r in res["results"]:
                print(f"       p. {r['page_from']}-{r['page_to']}  vec {r['vector_rank']} ({r['vector_score']})  lex {r['lexical_rank']}  {r['heading_path'][:90]}")
    print(f"\nPagina giusta tra i primi {args.k}: {hits}/{len(questions)} (obiettivo: almeno 24/30)")
    if res.get("warning"):
        print("Attenzione:", res["warning"])


if __name__ == "__main__":
    main()
