// What has happened in a match, the same way in both games (Riccardo, 01/01/2027: "rendile uguali").
//
//   facts      one event each, with who and what it is about, and how much it weighs: 1 a detail … 5 a turning point.
//              A turning point still open is in front of the Master at every turn; the others come back when the
//              scene calls for them. What is over stays, and can be found again, but no longer takes a place.
//   chapters   some turns in a few lines, and the synopsis of the whole story.
//   relations  how each character sees another (relations.ts).
//
// Who writes them differs: Call of Cthulhu has its archivist after the turn, Pokérole its planner within it. The
// tables, the choice of what to recall, the tidying and the undo are these.

import { z } from "zod";

import { estimateTokens, ftsQuery, indexText } from "../text/normalize";
import { factLine, fitLines, insertFact, normName, searchFacts, type FactRow, type ScoredFact } from "./memory";
import { loadRelations, relationLine } from "./relations";

const now = () => new Date().toISOString();

// ======================= writing =======================

export interface NewFact { text: string; about?: string[]; keywords?: string[]; weight: number; secret?: boolean }

/** A fact of a turn; said already, it only takes the greater weight. */
export function remember(sql: SqlStorage, f: NewFact, turnId: number | null, source = "archivist"): number {
  const same = sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0").toArray().find((x) => normName(x.text) === normName(f.text));
  if (same) {
    if (f.weight > same.importance) weigh(sql, same, f.weight, turnId);
    return same.id;
  }
  return insertFact(sql, { turn_id: turnId, text: f.text, entities: f.about ?? [], keywords: f.keywords ?? [], importance: f.weight, visibility: f.secret ? "gm" : "party", source }, "it");
}

const weigh = (sql: SqlStorage, f: FactRow, weight: number, turnId: number | null) =>
  sql.exec("UPDATE facts SET importance = ?, old_importance = ?, weighed_turn = ? WHERE id = ?", weight, f.importance, turnId, f.id);

/** These are over: still true, and nothing more to expect of them. Returns how many were known and open. */
export function conclude(sql: SqlStorage, ids: number[], turnId: number): number {
  return ids.reduce((n, id) => n + sql.exec("UPDATE facts SET closed_turn = ? WHERE id = ? AND retracted = 0 AND closed_turn IS NULL RETURNING id", turnId, id).toArray().length, 0);
}
/** Not true, or said twice: out of the memory, until the turn is undone. */
export function withdraw(sql: SqlStorage, id: number, turnId: number | null): FactRow | null {
  const f = sql.exec<FactRow>("SELECT * FROM facts WHERE id = ? AND retracted = 0", id).toArray()[0];
  if (f) sql.exec("UPDATE facts SET retracted = 1, retracted_turn = ? WHERE id = ?", turnId, id);
  return f ?? null;
}

// ======================= recalling =======================

export interface Wanted {
  /** What is being done, where, with whom. */
  query: string; vec: number[] | null; model: string | null;
  turn: number;
  /** Who and what the scene is about; the players' characters, who are in nearly every fact, count less. */
  about: string[]; party: string[];
  secrets: boolean;
}
export interface Recalled { turning: string; facts: string; used: ScoredFact[]; dropped: number }

/** In the order they happened. `id`: for who has to say which ones are over. */
const told = (rows: FactRow[], id: boolean) => [...rows].sort((a, b) => a.id - b.id).map((f) => factLine(f, id)).join("\n");

/**
 * What a turn has in front: every turning point still open, then the facts closest to the scene. Too many turning
 * points for their room: the closest to the scene stay, and the others compete with the rest.
 */
export function recall(sql: SqlStorage, w: Wanted, room: { turning: number; facts: number; most: number }, o: { ids?: boolean } = {}): Recalled {
  const found = searchFacts(sql, { query: w.query, queryVec: w.vec, model: w.model, lang: "it", currentTurn: w.turn, entities: w.about, party: w.party, includeGm: w.secrets, limit: room.most + 60 });
  const score = new Map(found.map((f) => [f.id, f.score]));
  const open = turningPoints(sql, w.secrets).map((f) => ({ ...f, score: score.get(f.id) ?? 0 })).sort((a, b) => b.score - a.score || b.id - a.id);
  const first = fit(open, room.turning, o.ids);
  const has = new Set(first.map((f) => f.id));
  const left = [...found, ...open.filter((f) => !score.has(f.id))].filter((f) => !has.has(f.id)).sort((a, b) => b.score - a.score).slice(0, room.most);
  const rest = fit(left, room.facts, o.ids);
  return { turning: told(first, !!o.ids), facts: told(rest, !!o.ids), used: [...first, ...rest], dropped: left.length - rest.length };
}
export const turningPoints = (sql: SqlStorage, secrets = true) =>
  sql.exec<FactRow>(`SELECT * FROM facts WHERE retracted = 0 AND importance = 5 AND closed_turn IS NULL ${secrets ? "" : "AND visibility = 'party'"} ORDER BY id`).toArray();

function fit<T extends FactRow>(rows: T[], room: number, id?: boolean): T[] {
  let used = 0;
  return rows.filter((f) => {
    const t = estimateTokens(factLine(f, id)) + 1;
    if (used + t > room) return false;
    used += t;
    return true;
  });
}

type Chapter = { id: number; text: string; from_turn: number; to_turn: number };
const chapterLine = (c: Chapter) => `${c.to_turn ? `Turni ${c.from_turn}–${c.to_turn}: ` : "- "}${c.text.replace(/\s*\n\s*/g, " ")}`;

/** The chapters played, in order: all while they fit, else the newest and those the scene calls back. */
export function chapters(sql: SqlStorage, room: number, o: { query?: string; skipLast?: boolean } = {}): string {
  if (room <= 0) return "";
  const all = sql.exec<Chapter>("SELECT id, text, from_turn, to_turn FROM summaries WHERE kind = 'chapter' ORDER BY to_turn DESC, id DESC").toArray().slice(o.skipLast ? 1 : 0);
  const size = (c: Chapter) => estimateTokens(chapterLine(c)) + 1;
  const whole = all.reduce((n, c) => n + size(c), 0) <= room;
  const match = !whole && o.query ? ftsQuery(o.query, "it") : "";
  const called = match ? sql.exec<{ id: number }>("SELECT rowid AS id FROM summaries_fts WHERE summaries_fts MATCH ? ORDER BY bm25(summaries_fts) LIMIT 12", match).toArray().map((r) => r.id) : [];
  const chosen = new Set<number>();
  let used = 0;
  const take = (list: Chapter[], limit: number) => {
    for (const c of list) {
      if (chosen.has(c.id)) continue;
      if (used + size(c) > limit) break;
      chosen.add(c.id);
      used += size(c);
    }
  };
  take(all, called.length ? room * 0.6 : room);
  take(called.flatMap((id) => all.find((c) => c.id === id) ?? []), room);
  take(all, room);
  return all.filter((c) => chosen.has(c.id)).reverse().map(chapterLine).join("\n");
}
export const lastChapter = (sql: SqlStorage) => sql.exec<{ text: string }>("SELECT text FROM summaries WHERE kind = 'chapter' ORDER BY to_turn DESC, id DESC LIMIT 1").toArray()[0]?.text ?? "";
export const synopsis = (sql: SqlStorage) => sql.exec<{ text: string }>("SELECT text FROM summaries WHERE kind = 'synopsis' ORDER BY to_turn DESC, id DESC LIMIT 1").toArray()[0]?.text ?? "";

/** For the rare wide calls, plan and preparation: everything that weighs, the heaviest first when there is no room. */
export function wholePast(sql: SqlStorage, room: { turning: number; facts: number; most: number; chapters: number; relations: number }) {
  const turning = fit(turningPoints(sql).reverse(), room.turning);
  const has = new Set(turning.map((f) => f.id));
  const rest = sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 ORDER BY CASE WHEN closed_turn IS NULL THEN importance ELSE min(importance, 2) END DESC, id DESC LIMIT ?", room.most + has.size).toArray().filter((f) => !has.has(f.id));
  return {
    synopsis: synopsis(sql), chapters: chapters(sql, room.chapters), turning: told(turning, false), facts: told(fit(rest, room.facts), false),
    relations: fitLines(loadRelations(sql, "recent").map((r) => relationLine(r, "full")), room.relations).text,
  };
}

// ======================= closing a chapter =======================

/** What whoever closes a chapter says of the facts they were shown: only what changes. */
export const TidyOp = z.object({
  id: z.preprocess((v) => (typeof v === "string" ? v.replace(/^#/, "") : v), z.coerce.number().int()),
  importanza: z.coerce.number().int().min(1).max(5).optional().catch(undefined),
  concluso: z.boolean().catch(false).default(false),
  doppione: z.boolean().catch(false).default(false),
});
export type Tidy = z.infer<typeof TidyOp>;

export const ChapterSchema = z.object({
  capitolo: z.coerce.string().trim().min(20).transform((t) => t.slice(0, 3_500)),
  sinossi: z.coerce.string().trim().transform((t) => t.slice(0, 4_500)).default(""),
  fatti: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => { const r = TidyOp.safeParse(x); return r.success ? [r.data] : []; })),
});

/** The facts to go over: those of the chapter, those nobody has weighed yet, and the open ones that count most. */
export function toTidy(sql: SqlStorage, from: number, room: number): { ids: Set<number>; text: string } {
  const rows = sql.exec<FactRow>(
    "SELECT * FROM facts WHERE retracted = 0 AND (turn_id >= ? OR source = 'import' OR (importance >= 4 AND closed_turn IS NULL)) ORDER BY CASE WHEN importance = 5 OR turn_id >= ? THEN 0 ELSE 1 END, id DESC LIMIT 120", from, from,
  ).toArray();
  const shown = fit(rows, room, true).sort((a, b) => a.id - b.id);
  return { ids: new Set(shown.map((f) => f.id)), text: shown.map((f) => `${factLine(f, true)} (importanza ${f.importance})`).join("\n") };
}

/** Only on facts that were shown, and never against the admin's own word. */
export function tidy(sql: SqlStorage, ops: Tidy[], shown: Set<number>, turnId: number) {
  for (const op of ops) {
    const f = shown.has(op.id) ? sql.exec<FactRow>("SELECT * FROM facts WHERE id = ? AND retracted = 0", op.id).toArray()[0] : undefined;
    if (!f || f.source === "admin") continue;
    if (op.doppione) withdraw(sql, f.id, turnId);
    else {
      if (op.importanza && op.importanza !== f.importance) weigh(sql, f, op.importanza, turnId);
      if (op.concluso) conclude(sql, [f.id], turnId);
    }
  }
  for (const id of shown) sql.exec("UPDATE facts SET source = 'archivist' WHERE id = ? AND source = 'import'", id);
}

export function addSummary(sql: SqlStorage, kind: "chapter" | "synopsis", text: string, from: number, to: number) {
  const id = sql.exec<{ id: number }>("INSERT INTO summaries (kind, from_turn, to_turn, text, tokens, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id", kind, from, to, text, estimateTokens(text), now()).one().id;
  sql.exec("INSERT INTO summaries_fts (rowid, stems) VALUES (?, ?)", id, indexText(text, "it"));
}

// ======================= Pokérole's memory of before =======================

/**
 * A story of before 01/01/2027 had a list of lines, none heavier than another. They become facts to be weighed at the next
 * chapter. It may come back with an undo to a turn of then: what is already here, word for word, stays as it is.
 */
export function bringIn(sql: SqlStorage, old: { summary?: string; episodes?: string[]; facts?: string[] }) {
  const lines = new Map((old.facts ?? []).map((t) => [normName(t), t]));
  for (const f of sql.exec<FactRow>("SELECT * FROM facts ORDER BY id").toArray()) {
    const here = lines.delete(normName(f.text));
    sql.exec("UPDATE facts SET retracted = ?, retracted_turn = NULL, turn_id = NULL WHERE id = ?", here ? 0 : 1, f.id);
  }
  for (const text of lines.values()) insertFact(sql, { turn_id: null, text, entities: [], keywords: [], importance: 3, visibility: "party", source: "import" }, "it");
  sql.exec("DELETE FROM summaries");
  sql.exec("DELETE FROM summaries_fts");
  for (const e of old.episodes ?? []) if (e.trim()) addSummary(sql, "chapter", e, 0, 0);
  if (old.summary?.trim()) addSummary(sql, "synopsis", old.summary, 0, 0);
}
