import { estimateTokens, stems, type Lang } from "../text/normalize";

// Token budgets of plan 16.7. The scenario stays (almost) whole; the rules are compressed.
export const BUDGET = {
  /** A scenario up to this size enters the prompt whole, in its original text. */
  scenarioFullMax: 20_000,
  /** Long campaigns: the current chapter in its original text. */
  chapter: 15_000,
  /**
   * Long campaigns: chapter titles always, plus the section lines of the current chapter, then of
   * the next and previous ones while they fit (the full index of Orient Express is ~39k tokens).
   */
  index: 4_000,
  /** Long campaigns: reference sheets not already in the chapter text, and sheets of names cited. */
  references: 3_000,
  /** Long campaigns: original passages found by search outside the current chapter. */
  passages: 3_000,
  passagesMax: 4,
  /** Rules: approved digest ≤ 1,600 tokens is enforced by the prompt; retrieved chunks below. */
  rulesChunks: 900,
  rulesChunksMax: 2,
  /** Room for the best chunk of the player's own words, when the main query missed it. */
  rulesFocus: 600,
  glossary: 300,
  /** 16.8: list of showable handouts of the current chapter (label + one line). */
  handouts: 300,
  /**
   * 16.8: maps and travel material usable in the current chapter. A map line carries its legend
   * (numbered places), up to 800 characters, so the Master can give directions on it.
   */
  maps: 900,
  /** 16.9: conversion block, only for scenarios written for another edition. */
  conversion: 600,
  /** Every possible check: characteristics and all skills with base values (Riccardo, 19/12/2026). */
  rollables: 1000,
} as const;

/**
 * Narrative turns (Riccardo, 22/12/2026: "porta il Pianificatore a 150K token per le chiamate narrative",
 * then "abbassa il turno narrativo a 100k" and "abbassa lo spazio occupato dallo scenario puro e lascia molto più
 * spazio alle istruzioni che riceve dalla sessione, ai giocatori, alle relazioni ed ai fatti passati"; 30k in fights
 * and chases, which keep BUDGET). The pure scenario is ~30k; the rest goes to BUDGET_P4_WIDE. The model reads 1M tokens; the scenario part is in the cached prefix.
 */
export const WIDE_BUDGET = {
  /**
   * Long campaigns: the current chapter, then the next and previous ones whole while they fit (a campaign
   * up to this size enters whole). Short scenarios (≤ scenarioFullMax) are always whole.
   */
  chapters: 20_000,
  index: 3_000,
  references: 4_000,
  passages: 3_000,
  passagesMax: 4,
  rulesChunks: 3_500,
  rulesChunksMax: 4,
} as const;

/**
 * Minimum cosine for a rules chunk to enter the prompt (16.7 point 3). bge-m3 cosines between
 * unrelated texts sit around 0.3–0.4; to be calibrated on tools/eval/rules_questions.jsonl.
 */
export const RULES_MIN_COSINE = 0.5;

export interface Block {
  name: string;
  text: string;
  tokens: number;
}

export const block = (name: string, text: string, lang: Lang = "it"): Block => ({
  name,
  text,
  tokens: estimateTokens(text, lang),
});

/** Takes items in order while they fit the budget (at least the first one if `always`). */
export function fit<T extends { tokens: number }>(items: T[], budget: number, max = Infinity): T[] {
  const out: T[] = [];
  let used = 0;
  for (const it of items) {
    if (out.length >= max) break;
    if (used + it.tokens > budget) continue;
    out.push(it);
    used += it.tokens;
  }
  return out;
}

/** Glossary terms relevant to the texts in the prompt (play or source term present). */
export function relevantGlossary(
  entries: { term_play: string; term_source: string }[],
  playText: string,
  playLang: Lang,
  sourceText: string,
  sourceLang: Lang,
): { term_play: string; term_source: string }[] {
  const play = new Set(stems(playText, playLang));
  const source = new Set(stems(sourceText, sourceLang));
  const contains = (set: Set<string>, term: string, lang: Lang) => {
    const t = stems(term, lang);
    return t.length > 0 && t.every((s) => set.has(s));
  };
  const picked = entries.filter(
    (g) => contains(play, g.term_play, playLang) || contains(source, g.term_source, sourceLang),
  );
  const lines = picked.map((g) => ({ ...g, tokens: estimateTokens(`${g.term_play} = ${g.term_source}`, playLang) + 1 }));
  return fit(lines, BUDGET.glossary).map(({ term_play, term_source }) => ({ term_play, term_source }));
}

/** Renders a list of blocks as tagged prompt sections. */
export const render = (blocks: Block[]) =>
  blocks
    .filter((b) => b.text.trim())
    .map((b) => `<${b.name}>\n${b.text}\n</${b.name}>`)
    .join("\n\n");
