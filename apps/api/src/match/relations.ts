// Relations between characters (Riccardo, 20/12/2026): party PCs, party NPCs and the scenario's NPCs.
// Every edge has a direction (how A sees B), an articulated impression and its episodes, not just a number.
// Improving a relation is hard: the server, not the model, enforces it.

import { z } from "zod";

import { normName } from "./memory";

const now = () => new Date().toISOString();

/** From worst to best. The level is a summary of the impression, never its only content. */
export const LEVELS = ["ostile", "diffidente", "freddo", "neutro", "cordiale", "fiducioso", "legato"] as const;
export type Level = (typeof LEVELS)[number];
const NEUTRAL = LEVELS.indexOf("neutro");

/** A first impression is at most "cordiale": trust is earned over time. */
const FIRST_MAX = LEVELS.indexOf("cordiale");
/** Up by one step at most, and not again before this many turns. Down by up to two at once. */
export const UP_COOLDOWN_TURNS = 8;
const MAX_DOWN = 2;

const T = (n: number) => z.string().trim().max(n);

export const RelationOpSchema = z.object({
  da: T(80).min(1),
  verso: T(80).min(1),
  livello: z.enum(LEVELS),
  impressione: T(700).min(10, "l'impressione è una descrizione, non una parola"),
  pensa: T(300).default(""),
  prova: T(300).default(""),
  vuole: T(300).default(""),
  diffida: T(300).default(""),
  // The episode of this turn that changes the relation: required, or nothing changes.
  episodio: T(300).min(5, "serve l'episodio che cambia la relazione"),
});
export type RelationOp = z.infer<typeof RelationOpSchema>;

export type RelationRow = {
  from_key: string;
  to_key: string;
  from_name: string;
  to_name: string;
  livello: Level;
  impressione: string;
  pensa: string | null;
  prova: string | null;
  vuole: string | null;
  diffida: string | null;
  episodi_json: string;
  last_up_turn: number | null;
  updated_turn_id: number | null;
};

export const relKey = (name: string) => normName(name);

/**
 * Applies one change with the rules: a new edge starts at most "cordiale"; a level goes up one step at a
 * time, not again for UP_COOLDOWN_TURNS turns; it may fall by two. The impression text always follows.
 * Returns a note when the level asked for was held back (shown in the turn for the admin).
 */
export function applyRelation(
  sql: SqlStorage, op: RelationOp, turnId: number | null, source: "archivist" | "admin",
): { note: string | null } {
  const fk = relKey(op.da);
  const tk = relKey(op.verso);
  if (!fk || !tk || fk === tk) return { note: `relazione ${op.da} → ${op.verso} scartata` };
  const prev = sql.exec<RelationRow>("SELECT * FROM relations WHERE from_key = ? AND to_key = ?", fk, tk).toArray()[0];
  const asked = LEVELS.indexOf(op.livello);
  let level = asked;
  let note: string | null = null;
  let lastUp = prev?.last_up_turn ?? null;
  if (source === "archivist") {
    if (!prev) {
      if (asked > FIRST_MAX) {
        level = FIRST_MAX;
        note = `${op.da} → ${op.verso}: prima impressione al massimo «cordiale»`;
      }
      if (level > NEUTRAL) lastUp = turnId;
    } else {
      const cur = LEVELS.indexOf(prev.livello);
      if (asked > cur) {
        const waited = turnId === null || lastUp === null || turnId - lastUp >= UP_COOLDOWN_TURNS;
        level = waited ? cur + 1 : cur;
        if (level !== asked) note = `${op.da} → ${op.verso}: ${waited ? "sale di un solo gradino" : `non sale ancora (ultima salita al turno ${lastUp})`}`;
        if (level > cur) lastUp = turnId;
      } else if (asked < cur - MAX_DOWN) {
        level = cur - MAX_DOWN;
        note = `${op.da} → ${op.verso}: scende di due gradini al massimo`;
      }
    }
  } else if (!prev || asked > LEVELS.indexOf(prev.livello)) lastUp = turnId;
  const episodes = [...(prev ? (JSON.parse(prev.episodi_json) as string[]) : []), op.episodio].slice(-6);
  const next: RelationRow = {
    from_key: fk, to_key: tk, from_name: op.da, to_name: op.verso, livello: LEVELS[level]!,
    impressione: op.impressione, pensa: op.pensa || null, prova: op.prova || null, vuole: op.vuole || null, diffida: op.diffida || null,
    episodi_json: JSON.stringify(episodes), last_up_turn: lastUp, updated_turn_id: turnId,
  };
  sql.exec(
    "INSERT INTO relation_history (turn_id, from_key, to_key, old_json, new_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    turnId, fk, tk, prev ? JSON.stringify(prev) : null, JSON.stringify(next), source, now(),
  );
  writeRow(sql, next);
  return { note };
}

function writeRow(sql: SqlStorage, r: RelationRow) {
  sql.exec(
    `INSERT OR REPLACE INTO relations (from_key, to_key, from_name, to_name, livello, impressione, pensa, prova, vuole, diffida, episodi_json, last_up_turn, updated_turn_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    r.from_key, r.to_key, r.from_name, r.to_name, r.livello, r.impressione, r.pensa, r.prova, r.vuole, r.diffida, r.episodi_json, r.last_up_turn, r.updated_turn_id,
  );
}

/** Admin: removes an edge (kept in the history). */
export function deleteRelation(sql: SqlStorage, from: string, to: string) {
  const prev = sql.exec<RelationRow>("SELECT * FROM relations WHERE from_key = ? AND to_key = ?", relKey(from), relKey(to)).toArray()[0];
  if (!prev) return;
  sql.exec(
    "INSERT INTO relation_history (turn_id, from_key, to_key, old_json, new_json, source, created_at) VALUES (NULL, ?, ?, ?, NULL, 'admin', ?)",
    prev.from_key, prev.to_key, JSON.stringify(prev), now(),
  );
  sql.exec("DELETE FROM relations WHERE from_key = ? AND to_key = ?", prev.from_key, prev.to_key);
}

/** Undo (9.3): the turn's relation changes, walked back in reverse order. */
export function undoRelations(sql: SqlStorage, turnId: number) {
  for (const h of sql.exec<{ from_key: string; to_key: string; old_json: string | null }>(
    "SELECT from_key, to_key, old_json FROM relation_history WHERE turn_id = ? ORDER BY id DESC", turnId,
  ).toArray()) {
    if (h.old_json === null) sql.exec("DELETE FROM relations WHERE from_key = ? AND to_key = ?", h.from_key, h.to_key);
    else writeRow(sql, JSON.parse(h.old_json) as RelationRow);
  }
}

/** The edges among the given names (both ends) and, if `touching`, those with at least one end there. */
export function relationsAmong(sql: SqlStorage, names: string[], o: { touching?: string[] } = {}): RelationRow[] {
  const keys = new Set(names.map(relKey).filter(Boolean));
  const touch = new Set((o.touching ?? []).map(relKey).filter(Boolean));
  return sql
    .exec<RelationRow>("SELECT * FROM relations ORDER BY from_name, to_name")
    .toArray()
    .filter((r) => (keys.has(r.from_key) && keys.has(r.to_key)) || touch.has(r.from_key) || touch.has(r.to_key));
}

export function relationLine(r: RelationRow, mode: "full" | "short"): string {
  const head = `${r.from_name} → ${r.to_name} [${r.livello}]: ${r.impressione}`;
  if (mode === "short") return head;
  const eps = JSON.parse(r.episodi_json) as string[];
  return [
    head,
    r.pensa ? `  Pensa: ${r.pensa}` : "",
    r.prova ? `  Prova: ${r.prova}` : "",
    r.vuole ? `  Vuole: ${r.vuole}` : "",
    r.diffida ? `  Diffida di: ${r.diffida}` : "",
    eps.length ? `  Nasce da: ${eps.slice(-3).join("; ")}` : "",
  ].filter(Boolean).join("\n");
}
