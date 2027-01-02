// Live memory of a match (plan 9, 8.4): facts, entities, world state, and the undo of a turn.
// Functions take the MatchDO's SqlStorage; the caller wraps writes in transactionSync.

import { z } from "zod";

import { cosineInt8, quantize, toBlob } from "../retrieval/vectors";
import { rrf } from "../retrieval/search";
import { slug } from "../sheets/template";
import { keptById, keptRow, learnCard, oldRows, readRows, saysWho } from "./ids";
import { estimateTokens, ftsQuery, indexText, type Lang } from "../text/normalize";

const now = () => new Date().toISOString();

// ======================= archivist output (11.4) =======================

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const StateKey = z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+){0,3}$/, "chiave di stato: minuscole con punti, per esempio scena.luogo").max(80);
const Scalar = z.union([z.number(), z.string().max(300), z.boolean()]);
// Who is where (Riccardo, 20/12/2026): a party member's place and time, and who is around a place.
const Position = z.object({ chi: z.string().trim().min(1).max(80), luogo: z.string().trim().min(1).max(160), momento: z.string().trim().max(120).default("") });
const Around = z.union([
  z.object({ nome: z.string().trim().min(1).max(80), note: z.string().trim().max(120).optional() }),
  z.object({ gruppo: z.string().trim().min(1).max(80), quanti: z.union([z.string().trim().max(40), z.number()]).default(""), note: z.string().trim().max(120).optional() }),
]);

export const ArchiveSchema = z.object({
  fatti: z
    .array(
      z.object({
        testo: z.string().trim().min(3).max(400).refine((s) => wordCount(s) <= 40, "un fatto ha al massimo 35 parole"),
        entita: z.array(z.string().trim().min(1).max(80)).max(8).default([]),
        parole_chiave: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
        importanza: z.coerce.number().int().min(1).max(5),
        visibilita: z.enum(["party", "gm"]).default("party"),
      }),
    )
    .max(3, "al massimo 3 fatti")
    .default([]),
  operazioni_stato: z
    .array(z.object({ op: z.enum(["set", "unset"]), chiave: StateKey, valore: z.union([Scalar, z.array(Scalar).max(12), Position, z.array(Around).max(12)]).optional() }))
    .max(16)
    .default([]),
  schede_entita: z
    .array(
      z.object({
        id: z.string().trim().max(60).optional(),
        tipo: z.enum(["npc", "place", "item", "faction", "other"]),
        nome: z.string().trim().min(1).max(80),
        alias: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
        scheda: z.string().trim().min(1).max(900).refine((s) => wordCount(s) <= 130, "una scheda ha al massimo 120 parole"),
        visibilita: z.enum(["party", "gm"]).default("party"),
      }),
    )
    .max(6)
    .default([]),
  operazioni_personaggio: z
    .array(z.object({ chi: z.string().trim().min(1).max(80), campo: z.string().trim().min(3).max(100), op: z.enum(["delta", "set"]), valore: Scalar, motivo: z.string().trim().min(1).max(200) }))
    .max(6)
    .default([]),
  proposte_scheda: z
    .array(z.object({ chi: z.string().trim().min(1).max(80), campo: z.string().trim().min(3).max(100), valore: Scalar, motivo: z.string().trim().min(1).max(200) }))
    .max(4)
    .default([]),
  // Items found, picked up, bought, received or built, and those lost, used up or given away
  // (Riccardo, 20/12/2026). The match's inventory of a party member, at world key oggetti.<name>.
  oggetti: z
    .array(z.object({
      chi: z.string().trim().min(1).max(80),
      azione: z.enum(["prende", "perde"]),
      oggetto: z.string().trim().min(1).max(80),
      quantita: z.coerce.number().int().min(1).max(999).default(1),
      note: z.string().trim().max(160).default(""),
    }))
    .max(6)
    .default([]),
  // A party member who dies in the narration (Riccardo, 20/12/2026).
  morti: z.array(z.object({ chi: z.string().trim().min(1).max(80), causa: z.string().trim().min(3).max(200) })).max(4).default([]),
  // Relations between characters (Riccardo, 20/12/2026): each item is checked on its own (relations.ts).
  relazioni: z.array(z.unknown()).max(3).default([]),
  // Facts of before that are over after this turn, by their number (past.ts).
  conclusi: z.array(z.preprocess((v) => (typeof v === "string" ? v.replace(/^#/, "") : v), z.coerce.number().int())).max(6).default([]),
  // The prepared scene the party is in after this turn (session preparation), or "fuori".
  scena_preparata: z.string().trim().max(20).optional(),
  // The long-term plan's fronts moved on by this turn (Riccardo, 22/12/2026).
  fronti: z.array(z.object({ id: z.string().trim().min(1).max(60), passi: z.coerce.number().int().min(-2).max(2).default(1), motivo: z.string().trim().max(300).default("") })).max(4).default([]),
});
export type Archive = z.infer<typeof ArchiveSchema>;

/** The archivist's JSON, or a short Italian error to send back for the one retry (9.1 point 5). */
export function parseArchive(raw: unknown): { ok: true; value: Archive } | { ok: false; error: string } {
  const r = ArchiveSchema.safeParse(raw);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, error: r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

/**
 * Last resort after the retry: keep the valid items and drop the broken ones (a long narration can cut
 * the JSON at 500 tokens, leaving the last entity card without its text). Dropped items are reported.
 */
export function parseArchiveLenient(raw: unknown): { ok: true; value: Archive; dropped: string[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "non è un oggetto" };
  const obj: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const dropped: string[] = [];
  for (const [key, field] of Object.entries(ArchiveSchema.shape)) {
    const value = obj[key];
    if (!Array.isArray(value)) continue;
    // z.array(...).max(n).default([]): unwrap the default, then the element schema.
    const arr = (field as unknown as { unwrap(): { element: z.ZodTypeAny; def: { checks?: unknown[] } } }).unwrap();
    const kept = value.filter((item, i) => {
      const ok = arr.element.safeParse(item).success;
      if (!ok) dropped.push(`${key}.${i}`);
      return ok;
    });
    obj[key] = kept;
  }
  const r = ArchiveSchema.safeParse(obj);
  if (r.success) return { ok: true, value: r.data, dropped };
  return { ok: false, error: r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

// ======================= facts =======================

export type FactRow = {
  id: number;
  turn_id: number | null;
  text: string;
  entities_json: string;
  keywords: string | null;
  importance: number;
  visibility: "party" | "gm";
  retracted: number;
  source: string;
  created_at: string;
  /** Since 01/01/2027 (past.ts): the turn after which nothing more is expected of it. */
  closed_turn: number | null;
};

export function insertFact(
  sql: SqlStorage,
  f: { turn_id: number | null; text: string; entities: string[]; keywords: string[]; importance: number; visibility: "party" | "gm"; source?: string },
  lang: Lang,
): number {
  const id = sql
    .exec<{ id: number }>(
      "INSERT INTO facts (turn_id, text, entities_json, keywords, importance, visibility, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      f.turn_id, f.text, JSON.stringify(f.entities), f.keywords.join(", "), f.importance, f.visibility, f.source ?? "archivist", now(),
    )
    .one().id;
  sql.exec("INSERT INTO facts_fts (rowid, stems) VALUES (?, ?)", id, indexText(`${f.text} ${f.entities.join(" ")} ${f.keywords.join(" ")}`, lang));
  return id;
}

export function setFactEmbedding(sql: SqlStorage, id: number, vec: number[], model: string) {
  const q = quantize(vec);
  sql.exec("UPDATE facts SET emb = ?, emb_scale = ?, emb_model = ? WHERE id = ?", toBlob(q.q), q.scale, model, id);
}

/** Plan 8.4 point 5: starting weights, to be tuned on the test bench (they live in settings later). */
export const FACT_WEIGHTS = { rrf: 0.55, recency: 0.2, importance: 0.15, entities: 0.1, recencyTurns: 40 };

export type ScoredFact = FactRow & { score: number };

/**
 * Hybrid search over the facts (8.4): FTS5 bm25 and the int8 cosine scan, fused with RRF, then
 * weighted with recency, importance and entity overlap. The last 20 facts are always candidates.
 * Retracted facts never; "gm" facts only when `includeGm` (never for the narrator or the diary).
 */
export function searchFacts(
  sql: SqlStorage,
  opts: { query: string; queryVec: number[] | null; model: string | null; lang: Lang; currentTurn: number; entities: string[]; /** The players' own: they are in nearly every fact, so they say little of the scene. */ party?: string[]; includeGm: boolean; limit?: number },
): ScoredFact[] {
  const vis = opts.includeGm ? "" : "AND f.visibility = 'party'";
  const lexical: number[] = [];
  const match = ftsQuery(opts.query, opts.lang);
  if (match) {
    for (const r of sql.exec<{ id: number }>(
      `SELECT f.id FROM facts_fts JOIN facts f ON f.id = facts_fts.rowid WHERE facts_fts MATCH ? AND f.retracted = 0 ${vis} ORDER BY bm25(facts_fts) LIMIT 50`,
      match,
    )) lexical.push(r.id);
  }
  let vector: { id: number; score: number }[] = [];
  if (opts.queryVec && opts.model) {
    const { q } = quantize(opts.queryVec);
    for (const r of sql.exec<{ id: number; emb: ArrayBuffer }>(
      `SELECT f.id, f.emb FROM facts f WHERE f.retracted = 0 AND f.emb IS NOT NULL AND f.emb_model = ? ${vis}`,
      opts.model,
    )) vector.push({ id: r.id, score: cosineInt8(q, new Int8Array(r.emb)) });
    vector = vector.sort((a, b) => b.score - a.score).slice(0, 50);
  }
  const fused = new Map(rrf(vector, lexical).map((h) => [h.id, h.score]));
  for (const r of sql.exec<{ id: number }>(`SELECT f.id FROM facts f WHERE f.retracted = 0 ${vis} ORDER BY f.id DESC LIMIT 20`)) {
    if (!fused.has(r.id)) fused.set(r.id, 0);
  }
  if (!fused.size) return [];
  const maxRrf = Math.max(...fused.values()) || 1;
  const party = new Set((opts.party ?? []).map(normName));
  const wanted = new Set(opts.entities.map(normName).filter((n) => !party.has(n)));
  const ids = [...fused.keys()];
  // One list, not one variable each: they can be 120, and the database takes 100 (a long match could not go on).
  const rows = sql.exec<FactRow>("SELECT * FROM facts WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).toArray();
  const turnOf = (r: FactRow) => r.turn_id ?? (r.source === "import" ? 0 : opts.currentTurn);
  return rows
    .map((r) => {
      const ents = (JSON.parse(r.entities_json) as string[]).map(normName);
      // Two of those in the scene are enough to make it about the scene, however many there are.
      const overlap = (ents.filter((e) => wanted.has(e)).length + ents.filter((e) => party.has(e)).length / 4) / Math.min(2, Math.max(1, wanted.size));
      const weight = r.closed_turn === null ? r.importance : Math.min(r.importance, 2);
      const score =
        FACT_WEIGHTS.rrf * ((fused.get(r.id) ?? 0) / maxRrf) +
        FACT_WEIGHTS.recency * Math.exp(-Math.max(0, opts.currentTurn - turnOf(r)) / FACT_WEIGHTS.recencyTurns) +
        FACT_WEIGHTS.importance * ((weight - 1) / 4) +
        FACT_WEIGHTS.entities * Math.min(1, overlap);
      return { ...r, score: Math.round(score * 1000) / 1000 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 30);
}

// ======================= entities =======================

export type EntityRow = {
  id: string;
  kind: string;
  name: string;
  aliases_json: string;
  card: string;
  visibility: "party" | "gm";
  updated_turn_id: number | null;
};

export const normName = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The entity an archivist card refers to: by id, else by name or alias. */
export function findEntity(sql: SqlStorage, idOrName: string): EntityRow | undefined {
  const byId = sql.exec<EntityRow>("SELECT * FROM entities WHERE id = ?", idOrName).toArray()[0];
  if (byId) return byId;
  const n = normName(idOrName);
  return sql
    .exec<EntityRow>("SELECT * FROM entities")
    .toArray()
    .find((e) => normName(e.name) === n || (JSON.parse(e.aliases_json) as string[]).some((a) => normName(a) === n));
}

/** Creates or replaces an entity card, recording the old one for undo. */
export function upsertEntity(
  sql: SqlStorage,
  e: { id?: string; tipo: string; nome: string; alias: string[]; scheda: string; visibilita: "party" | "gm" },
  turnId: number | null,
  source: "archivist" | "admin",
): string {
  const existing = (e.id ? findEntity(sql, e.id) : undefined) ?? findEntity(sql, e.nome);
  const id = existing?.id ?? uniqueEntityId(sql, slug(e.id || e.nome) || "entita");
  // A secret card stays secret until the archivist says it is known (a "party" card replaces it).
  const next = { id, kind: e.tipo, name: e.nome, aliases_json: JSON.stringify(e.alias), card: e.scheda, visibility: e.visibilita };
  sql.exec(
    "INSERT INTO entity_history (turn_id, entity_id, old_json, new_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    turnId, id, existing ? JSON.stringify(existing) : null, JSON.stringify(next), source, now(),
  );
  sql.exec(
    `INSERT INTO entities (id, kind, name, aliases_json, card, visibility, updated_turn_id) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, name = excluded.name, aliases_json = excluded.aliases_json,
       card = excluded.card, visibility = excluded.visibility, updated_turn_id = excluded.updated_turn_id`,
    id, next.kind, next.name, next.aliases_json, next.card, next.visibility, turnId,
  );
  if (e.tipo === "npc") learnCard(sql, existing?.kind === "npc" ? existing.name : undefined, e, turnId);
  return id;
}

function uniqueEntityId(sql: SqlStorage, base: string): string {
  let id = base.slice(0, 50);
  for (let i = 2; sql.exec("SELECT 1 FROM entities WHERE id = ?", id).toArray().length; i++) id = `${base.slice(0, 46)}_${i}`;
  return id;
}

/**
 * Entity cards for the prompt (8.4 point 2): exact match of name or alias in `text` (the action and
 * the recent messages), plus the ones listed as present in the scene.
 */
export function entitiesFor(sql: SqlStorage, text: string, present: string[], includeGm: boolean): EntityRow[] {
  const hay = ` ${normName(text)} `;
  const here = new Set(present.map(normName));
  return sql
    .exec<EntityRow>(`SELECT * FROM entities ${includeGm ? "" : "WHERE visibility = 'party'"} ORDER BY updated_turn_id DESC`)
    .toArray()
    .filter((e) => {
      const names = [e.name, ...(JSON.parse(e.aliases_json) as string[])].map(normName).filter((n) => n.length > 1);
      return here.has(e.id) || names.some((n) => here.has(n) || hay.includes(` ${n} `));
    });
}

// ======================= world state =======================

export function loadWorld(sql: SqlStorage): Record<string, unknown> {
  const rows = sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM world_state ORDER BY key").toArray().map((r) => ({ key: r.key, value: JSON.parse(r.value_json) as unknown }));
  return keptById(sql) ? readRows(sql, rows) : Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

type Source = "archivist" | "admin" | "prep" | "plan";
/** Names in, ids kept (ids.ts): the one door to the world. */
export function setWorld(sql: SqlStorage, key: string, value: unknown, turnId: number | null, source: Source) {
  if (!saysWho(key) || !keptById(sql)) return putWorld(sql, key, value, turnId, source);
  const at = keptRow(sql, key, value, turnId);
  // Written by name when nobody could tell who it was: now it is known.
  for (const k of [...(at.key !== key ? [key] : []), ...oldRows(sql, at.key)]) putWorld(sql, k, null, turnId, source);
  putWorld(sql, at.key, at.value, turnId, source);
}

/** A row as it is kept. */
export function putWorld(sql: SqlStorage, key: string, value: unknown, turnId: number | null, source: Source) {
  const old = sql.exec<{ value_json: string }>("SELECT value_json FROM world_state WHERE key = ?", key).toArray()[0]?.value_json ?? null;
  const next = value === undefined || value === null ? null : JSON.stringify(value);
  if (old === next) return;
  sql.exec(
    "INSERT INTO world_state_history (turn_id, key, old_json, new_json, source, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    turnId, key, old, next, source, now(),
  );
  if (next === null) sql.exec("DELETE FROM world_state WHERE key = ?", key);
  else {
    sql.exec(
      "INSERT INTO world_state (key, value_json, updated_turn_id) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_turn_id = excluded.updated_turn_id",
      key, next, turnId,
    );
  }
}

/** "scena.luogo: Biblioteca · scena.presenti: Ada, Bruno": compact and in a stable order. */
/** One item of a match inventory: how many are held (0: lost or used up, kept to say so). */
export type InventoryItem = { nome: string; quantita: number; note?: string };

export const inventoryKey = (name: string) => `oggetti.${name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;

/** "prende" adds to an item of the same name, "perde" takes away (an item of the sheet too). */
export function applyItem(list: InventoryItem[], op: { azione: "prende" | "perde"; oggetto: string; quantita: number; note: string }): InventoryItem[] {
  const norm = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const out = list.map((x) => ({ ...x }));
  // The archivist names the same thing in shorter or longer words ("fascicolo Conti" for "fascicolo
  // Conti (atti, lettera)", live test 21/12/2026): exact first, then one name inside the other, then
  // the same main word (the first one) when only one item has it.
  const want = norm(op.oggetto);
  const head = want.split(" ")[0] ?? "";
  const held = out.filter((x) => x.quantita > 0 || op.azione === "prende");
  const byHead = held.filter((x) => norm(x.nome).split(" ")[0] === head);
  const it =
    out.find((x) => norm(x.nome) === want) ??
    held.find((x) => ` ${norm(x.nome)} `.includes(` ${want} `) || ` ${want} `.includes(` ${norm(x.nome)} `)) ??
    (head.length >= 4 && byHead.length === 1 ? byHead[0] : undefined);
  const delta = op.azione === "prende" ? op.quantita : -op.quantita;
  if (it) {
    it.quantita = Math.max(0, it.quantita + delta);
    if (op.note) it.note = op.note;
  } else if (op.azione === "prende") out.push({ nome: op.oggetto, quantita: delta, ...(op.note ? { note: op.note } : {}) });
  return out;
}

export function renderInventory(list: InventoryItem[]): string {
  const held = list.filter((x) => x.quantita > 0).map((x) => `${x.nome}${x.quantita > 1 ? ` ×${x.quantita}` : ""}${x.note ? ` (${x.note})` : ""}`);
  const gone = list.filter((x) => x.quantita <= 0).map((x) => x.nome);
  return [held.length ? held.join(", ") : "niente", gone.length ? `non ha più: ${gone.join(", ")}` : ""].filter(Boolean).join("; ");
}

/**
 * Director's notes from the god mode (Riccardo, 22/12/2026: "i due comandi di god mode sono stati ignorati"):
 * world keys "regia.<n>", shown to the planner and the narrator at every turn until removed. Being world
 * keys, an undo of their god turn or a rewind takes them away like any other change.
 */
export const DIRECTION_PREFIX = "regia.";
export function renderDirection(world: Record<string, unknown>): string {
  return Object.entries(world)
    .filter(([k]) => k.startsWith(DIRECTION_PREFIX))
    .map(([k, v]) => `- [${k.slice(DIRECTION_PREFIX.length)}] ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");
}

/** God mode directions for the long-term plan (world keys "piano_admin.<id>", undone with the God turn). */
export const LONG_DIRECTION_PREFIX = "piano_admin.";

/** The server's own notes: each call that needs them gets them in a block of its own. */
export const SYSTEM_KEYS = ["scopi", "usciti_di_scena", "atteggiamenti", "impegni", "attivita_in_sospeso", "agganci", "filo", "appuntamenti"];

export function renderWorld(world: Record<string, unknown>, o: { skipPresence?: boolean } = {}): string {
  const one = (v: unknown): string => (v && typeof v === "object" ? Object.values(v as Record<string, unknown>).filter((x) => x !== "" && x != null).join(" ") : String(v));
  return Object.entries(world)
    .filter(([k]) => !k.startsWith(DIRECTION_PREFIX) && !k.startsWith(LONG_DIRECTION_PREFIX) && !k.startsWith("piani_png.") && k !== "orologio" && !SYSTEM_KEYS.includes(k))
    .filter(([k]) => !o.skipPresence || !(k.startsWith("fronte.") || k.startsWith("posizione.") || k.startsWith("intorno.") || k.startsWith("nemici.") || k.startsWith("combattimento.") || /^(attacchi|colpi_subiti|contrattacco|prova_cos|rinuncia_attacco|cura|incantesimo)\./.test(k)))
    .map(([k, v]) => `${k}: ${k.startsWith("oggetti.") && Array.isArray(v) ? renderInventory(v as InventoryItem[]) : Array.isArray(v) ? v.map(one).join(", ") : typeof v === "boolean" ? (v ? "sì" : "no") : one(v)}`)
    .join("\n");
}

// ======================= undo (9.3) =======================

/** Both games: what a turn added goes; what it concluded, withdrew or weighed again is as before. */
export function undoFacts(sql: SqlStorage, turnId: number) {
  sql.exec("UPDATE facts SET closed_turn = NULL WHERE closed_turn = ?", turnId);
  sql.exec("UPDATE facts SET importance = coalesce(old_importance, importance), old_importance = NULL, weighed_turn = NULL WHERE weighed_turn = ?", turnId);
  sql.exec("UPDATE facts SET retracted = 0, retracted_turn = NULL WHERE retracted_turn = ?", turnId);
  sql.exec("UPDATE facts SET retracted = 1 WHERE turn_id = ?", turnId);
}
export function undoSummaries(sql: SqlStorage, turnId: number) {
  for (const r of sql.exec<{ id: number }>("SELECT id FROM summaries WHERE to_turn >= ?", turnId).toArray()) sql.exec("DELETE FROM summaries_fts WHERE rowid = ?", r.id);
  sql.exec("DELETE FROM summaries WHERE to_turn >= ?", turnId);
}

/**
 * Walks back everything a turn wrote, in reverse order: world state, entities, character state.
 * Facts are retracted, its messages hidden, pending sheet proposals rejected; summaries, style memory,
 * profiles and Master plan versions born at or after the turn are deleted. One transaction (caller).
 */
export function undoTurnRows(sql: SqlStorage, turnId: number) {
  sql.exec("UPDATE turns SET status = 'undone', finished_at = coalesce(finished_at, ?) WHERE id = ?", now(), turnId);
  sql.exec("UPDATE messages SET hidden = 1 WHERE turn_id = ?", turnId);
  undoFacts(sql, turnId);
  for (const h of sql.exec<{ key: string; old_json: string | null }>("SELECT key, old_json FROM world_state_history WHERE turn_id = ? ORDER BY id DESC", turnId).toArray()) {
    if (h.old_json === null) sql.exec("DELETE FROM world_state WHERE key = ?", h.key);
    else sql.exec("INSERT INTO world_state (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json", h.key, h.old_json);
  }
  for (const h of sql.exec<{ entity_id: string; old_json: string | null }>("SELECT entity_id, old_json FROM entity_history WHERE turn_id = ? ORDER BY id DESC", turnId).toArray()) {
    if (h.old_json === null) sql.exec("DELETE FROM entities WHERE id = ?", h.entity_id);
    else {
      const e = JSON.parse(h.old_json) as EntityRow;
      sql.exec(
        "INSERT OR REPLACE INTO entities (id, kind, name, aliases_json, card, visibility, updated_turn_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        e.id, e.kind, e.name, e.aliases_json, e.card, e.visibility, e.updated_turn_id ?? null,
      );
    }
  }
  for (const h of sql.exec<{ character_id: string; key: string; old_json: string | null }>(
    "SELECT character_id, key, old_json FROM character_state_history WHERE turn_id = ? ORDER BY id DESC", turnId,
  ).toArray()) {
    if (h.old_json === null) sql.exec("DELETE FROM character_state WHERE character_id = ? AND key = ?", h.character_id, h.key);
    else sql.exec("UPDATE character_state SET value_json = ? WHERE character_id = ? AND key = ?", h.old_json, h.character_id, h.key);
  }
  sql.exec("UPDATE sheet_proposals SET status = 'rejected', decided_at = ? WHERE turn_id = ? AND status = 'pending'", now(), turnId);
  undoSummaries(sql, turnId);
  sql.exec("DELETE FROM style_memory WHERE turn_id >= ?", turnId);
  sql.exec("DELETE FROM character_profiles WHERE based_on_turn >= ? AND source = 'llm'", turnId);
  sql.exec("DELETE FROM master_plans WHERE based_on_turn >= ?", turnId);
}

// ======================= prompt helpers =======================

export const factLine = (f: FactRow, id = false) => `- ${id ? `#${f.id} ` : ""}${f.text}${f.visibility === "gm" ? " [segreto del Master]" : ""}${f.closed_turn ? " (concluso)" : ""}`;

/** Fills up to `budget` tokens in the given order, never cutting a line. */
export function fitLines(lines: string[], budget: number): { text: string; dropped: number } {
  const out: string[] = [];
  let used = 0;
  for (const l of lines) {
    const t = estimateTokens(l) + 1;
    if (used + t > budget) continue;
    used += t;
    out.push(l);
  }
  return { text: out.join("\n"), dropped: lines.length - out.length };
}
