import { ftsQuery, stems, type Lang } from "../text/normalize";
import { cosineInt8, quantize } from "./vectors";

export type GlossaryEntry = { term_play: string; term_source: string };

export interface Hit {
  id: number;
  score: number;
  vector_rank: number | null;
  /** Cosine similarity with the query, when the hit came from the vector side. */
  vector_score: number | null;
  lexical_rank: number | null;
}

const RRF_K = 60; // plan 8.4

/**
 * Source-language keyword query for a play-language question (16.5). Across languages the play words
 * themselves only add noise (Italian words matched against English text), so the query keeps:
 * - the source term of every glossary entry whose stemmed play term is contained in the question;
 * - capitalized words not at the start of a sentence (names, game terms typed in the original).
 * An empty result means: no keyword search, vectors only.
 */
export function bridgeQuery(query: string, playLang: Lang, glossary: GlossaryEntry[]): string {
  const q = new Set(stems(query, playLang));
  const extra: string[] = [];
  for (const g of glossary) {
    const t = stems(g.term_play, playLang);
    if (t.length && t.every((s) => q.has(s))) extra.push(g.term_source);
  }
  const tokens = query.match(/[\p{L}\p{N}'’-]+|[.!?]/gu) ?? [];
  const words = tokens.filter((t) => !/^[.!?]$/.test(t));
  const names = tokens.filter(
    (t, i) => /^\p{Lu}/u.test(t) && (words.length === 1 || (i > 0 && !/^[.!?]$/.test(tokens[i - 1]!))),
  );
  return [...new Set([...extra, ...names])].join(" ");
}

/** Full int8 cosine scan (plan 8.4 version A, needed across languages: see docs/ESEMPIO_COC.md). */
export function vectorRank(
  rows: Iterable<{ id: number; emb: ArrayBuffer }>,
  queryVec: number[],
  limit = 50,
): { id: number; score: number }[] {
  const { q } = quantize(queryVec);
  const scored: { id: number; score: number }[] = [];
  for (const row of rows) scored.push({ id: row.id, score: cosineInt8(q, new Int8Array(row.emb)) });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/** Reciprocal Rank Fusion of the vector ranking (with scores) and the lexical ranking. */
export function rrf(vector: { id: number; score: number }[], lexical: number[], k = RRF_K): Hit[] {
  const map = new Map<number, Hit>();
  const get = (id: number) => {
    const hit = map.get(id) ?? { id, score: 0, vector_rank: null, vector_score: null, lexical_rank: null };
    map.set(id, hit);
    return hit;
  };
  vector.forEach((v, i) => {
    const hit = get(v.id);
    hit.score += 1 / (k + i + 1);
    hit.vector_rank = i + 1;
    hit.vector_score = Math.round(v.score * 1000) / 1000;
  });
  lexical.forEach((id, i) => {
    const hit = get(id);
    hit.score += 1 / (k + i + 1);
    hit.lexical_rank = i + 1;
  });
  return [...map.values()].sort((a, b) => b.score - a.score);
}

export { ftsQuery };
