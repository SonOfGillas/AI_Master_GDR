import { GEAR, MEGA_STONE, TERA_CRYSTAL } from "./powers";
import { z } from "zod";

import { sha256Hex } from "../../auth";
import { RANKS } from "./settings";

// The rulebook's data of a Pokérole campaign (docs/PIANO_POKEROLE.md, 6 and 8): species, moves, abilities,
// items and their pictures. They arrive from tools/ingest/pokerole, never from this repository.

export const KINDS = ["species", "moves", "abilities", "items"] as const;
export type Kind = (typeof KINDS)[number];

export const TYPES = [
  "normale", "fuoco", "acqua", "erba", "elettro", "ghiaccio", "lotta", "veleno", "terra",
  "volante", "psico", "coleottero", "roccia", "spettro", "drago", "buio", "acciaio", "folletto",
] as const;

const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const Name = z.string().trim().min(1).max(120);
const Text = z.string().max(4_000);
const Page = z.number().int().min(0).max(5_000);
const Sha = z.string().regex(/^[0-9a-f]{64}$/);
const Rank = z.enum(RANKS);
/** Starting value and limit: the first never above the second. */
const Attribute = z.tuple([z.number().int().min(1).max(12), z.number().int().min(1).max(12)]).refine(([a, b]) => a <= b, "il valore di partenza supera il limite");

const Species = z.object({
  id: Slug,
  num: z.number().int().min(1).max(9_999).nullable(),
  name: Name,
  form: Name.nullable(),
  full_name: Name,
  region: z.string().max(40),
  types: z.array(z.enum(TYPES)).min(1).max(2),
  attributes: z.object({ forza: Attribute, destrezza: Attribute, vitalita: Attribute, speciale: Attribute, percezione: Attribute }),
  hp: z.number().int().min(1).max(99),
  rank: Rank,
  stage: z.enum(["base", "intermedio", "finale", "mega", "sconosciuto"]),
  evolution_time: z.enum(["rapido", "medio", "lento"]).nullable(),
  evolution_how: z.string().max(200).nullable(),
  height_m: z.number().positive().nullable(),
  weight_kg: z.number().positive().nullable(),
  category: z.string().max(120),
  description: Text,
  family: z.array(z.number().int().min(1).max(9_999)).max(20),
  abilities: z.array(Slug).max(8),
  moves: z.array(z.tuple([Slug, Rank])).max(80),
  // Marked by the rulebook as fit for a new trainer: the ones a player may look through when creating.
  starter: z.boolean().optional(),
  // It may learn any move there is.
  any_move: z.boolean().optional(),
  portrait: Sha.nullable(),
  sprite: Sha.nullable(),
  page: Page,
});

const Move = z.object({
  id: Slug,
  name: Name,
  type: z.enum([...TYPES, "neutrale"]),
  category: z.string().regex(/^(fisica|speciale|supporto)(\/(fisica|speciale|supporto))?$/),
  power: z.string().regex(/^(-|\d{1,2}\*?|\*)$/),
  // `traits` and `skills` when the pool is a plain "trait + skill"; the printed text always.
  accuracy: z.object({ text: z.string().max(200), traits: z.array(z.string().max(20)).max(4).optional(), skills: z.array(z.string().max(20)).max(4).optional() }),
  damage: z.string().max(200),
  effect: Text,
  flavour: Text,
  maneuver: z.boolean(),
  // The drawings beside it in the rulebook, in order (icons.ts).
  icons: z.array(z.string().regex(/^[a-z0-9_]{1,40}$/)).max(8).optional(),
  page: Page,
});

const Ability = z.object({ id: Slug, name: Name, description: Text, effect: Text, exclusive: z.boolean(), page: Page });

const Item = z.object({
  id: Slug, name: Name, description: Text, effect: z.string().max(400).nullable(), price: z.number().int().min(0).nullable(),
  rarity: z.string().max(60).nullable(), held: z.boolean(), page: Page,
});

export type SpeciesEntry = z.infer<typeof Species>;
export type MoveEntry = z.infer<typeof Move>;
export type AbilityEntry = z.infer<typeof Ability>;
export type ItemEntry = z.infer<typeof Item>;

export const ENTRY: Record<Kind, z.ZodObject> = { species: Species, moves: Move, abilities: Ability, items: Item };

export interface PkImage {
  mime: string;
  width: number;
  height: number;
  data: Uint8Array;
  /** The keyword it stands for. */
  icon?: string;
}

export interface Doubt {
  kind: string;
  who: string;
  page: number;
  text: string;
}

type Entry = Record<string, unknown>;

/** What a list needs of an entry: kept ready, so that a list of a thousand rows is only joined text. */
function card(kind: Kind, e: Entry, edited: boolean): string {
  const pick: Record<Kind, string[]> = {
    species: ["id", "num", "region", "types", "rank", "stage", "portrait", "sprite"],
    moves: ["id", "name", "type", "category", "power", "maneuver"],
    abilities: ["id", "name", "exclusive"],
    items: ["id", "name", "price", "rarity", "held"],
  };
  const out: Entry = Object.fromEntries(pick[kind].map((k) => [k, e[k]]));
  if (kind === "species") {
    out.name = e.full_name;
    if (e.starter) out.starter = true;
  }
  if (edited) out.edited = true;
  return JSON.stringify(out);
}

export class PokeroleData {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T) {}

  /** What is already here, so that an interrupted import sends only the rest. */
  state(): { entries: Record<string, Record<string, string>>; images: string[] } {
    const entries: Record<string, Record<string, string>> = Object.fromEntries(KINDS.map((k) => [k, {}]));
    for (const r of this.sql.exec<{ kind: string; id: string; hash: string }>("SELECT kind, id, hash FROM pk_entries")) entries[r.kind]![r.id] = r.hash;
    return { entries, images: this.sql.exec<{ sha256: string }>("SELECT sha256 FROM pk_images").toArray().map((r) => r.sha256) };
  }

  /** Imported entries replace the old ones; the admin's corrections stay on top of them. */
  putEntries(kind: Kind, rows: { hash: string; data: Entry }[]): { written: number } {
    this.tx(() => {
      for (const { hash, data } of rows) {
        const old = this.sql.exec<{ edit_json: string | null }>("SELECT edit_json FROM pk_entries WHERE kind = ? AND id = ?", kind, String(data.id)).toArray()[0];
        const edit = old?.edit_json ? (JSON.parse(old.edit_json) as Entry) : null;
        this.sql.exec(
          `INSERT INTO pk_entries (kind, id, ord, hash, data_json, card_json) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (kind, id) DO UPDATE SET ord = excluded.ord, hash = excluded.hash, data_json = excluded.data_json, card_json = excluded.card_json`,
          kind, String(data.id), Number(data.num ?? data.page) || 0, hash, JSON.stringify(data), card(kind, { ...data, ...edit }, !!edit),
        );
      }
    });
    return { written: rows.length };
  }

  async putImages(images: PkImage[]): Promise<{ written: number }> {
    const hashed = await Promise.all(images.map(async (i) => ({ ...i, sha: await sha256Hex(i.data) })));
    this.tx(() => {
      for (const i of hashed) {
        this.sql.exec("INSERT OR IGNORE INTO pk_images (sha256, mime, width, height, bytes, data) VALUES (?, ?, ?, ?, ?, ?)", i.sha, i.mime, i.width, i.height, i.data.byteLength, i.data);
        if (!i.icon) continue;
        this.sql.exec("UPDATE pk_images SET icon = NULL WHERE icon = ?", i.icon);
        this.sql.exec("UPDATE pk_images SET icon = ? WHERE sha256 = ?", i.icon, i.sha);
      }
    });
    return { written: hashed.length };
  }

  /**
   * End of an import: what the new reading no longer has goes away, and the list of doubts is the new one
   * (those already settled stay settled).
   */
  finish(ids: Record<Kind, string[]>, doubts: Doubt[]) {
    const removed: Record<string, string[]> = {};
    this.tx(() => {
      for (const kind of KINDS) {
        const keep = new Set(ids[kind]);
        removed[kind] = this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = ?", kind).toArray().map((r) => r.id).filter((id) => !keep.has(id));
        for (const id of removed[kind]) this.sql.exec("DELETE FROM pk_entries WHERE kind = ? AND id = ?", kind, id);
      }
      const settled = new Map(this.sql.exec<{ key: string; settled_at: string }>("SELECT key, settled_at FROM pk_doubts WHERE settled_at IS NOT NULL").toArray().map((r) => [r.key, r.settled_at]));
      this.sql.exec("DELETE FROM pk_doubts");
      for (const d of doubts) {
        const key = `${d.kind}|${d.who}|${d.text}`;
        this.sql.exec("INSERT OR IGNORE INTO pk_doubts (key, kind, who, page, text, settled_at) VALUES (?, ?, ?, ?, ?, ?)", key, d.kind, d.who, d.page, d.text, settled.get(key) ?? null);
      }
    });
    const missing = this.missing();
    return { removed, missing_images: missing.images, broken_links: missing.links, ...this.overview() };
  }

  /** Links that lead nowhere: a picture not uploaded, a move or an ability that is not there. */
  private missing(): { images: number; links: string[] } {
    const have = new Set(this.sql.exec<{ sha256: string }>("SELECT sha256 FROM pk_images").toArray().map((r) => r.sha256));
    const known = { moves: new Set<string>(), abilities: new Set<string>() };
    for (const r of this.sql.exec<{ kind: "moves" | "abilities"; id: string }>("SELECT kind, id FROM pk_entries WHERE kind IN ('moves', 'abilities')")) known[r.kind].add(r.id);
    let images = 0;
    const links = new Set<string>();
    for (const r of this.sql.exec<{ data_json: string }>("SELECT data_json FROM pk_entries WHERE kind = 'species'")) {
      const s = JSON.parse(r.data_json) as z.infer<typeof Species>;
      for (const x of [s.portrait, s.sprite]) if (x && !have.has(x)) images++;
      for (const [m] of s.moves) if (!known.moves.has(m)) links.add(`${s.id} → ${m}`);
      for (const a of s.abilities) if (!known.abilities.has(a)) links.add(`${s.id} → ${a}`);
    }
    return { images, links: [...links].slice(0, 50) };
  }

  overview() {
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
    for (const r of this.sql.exec<{ kind: Kind; n: number }>("SELECT kind, count(*) AS n FROM pk_entries GROUP BY kind")) counts[r.kind] = r.n;
    const images = this.sql.exec<{ n: number; bytes: number }>("SELECT count(*) AS n, coalesce(sum(bytes), 0) AS bytes FROM pk_images").one();
    const edited = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM pk_entries WHERE edit_json IS NOT NULL").one().n;
    return { counts, images, edited, doubts: this.doubts() };
  }

  doubts() {
    return this.sql.exec<{ id: number; kind: string; who: string; page: number; text: string; settled_at: string | null }>(
      "SELECT id, kind, who, page, text, settled_at FROM pk_doubts ORDER BY settled_at IS NOT NULL, kind, page, id",
    ).toArray();
  }

  settle(id: number, settled: boolean): boolean {
    return this.sql.exec("UPDATE pk_doubts SET settled_at = ? WHERE id = ? RETURNING id", settled ? new Date().toISOString() : null, id).toArray().length > 0;
  }

  /** The whole list of a kind, as JSON text. */
  list(kind: Kind): string {
    const rows = this.sql.exec<{ card_json: string }>("SELECT card_json FROM pk_entries WHERE kind = ? ORDER BY ord, rowid", kind).toArray();
    const ours = kind === "items" && rows.length ? Object.values(GEAR).map((i) => card("items", i, false)) : [];
    return `{"entries":[${[...rows.map((r) => r.card_json), ...ours].join(",")}]}`;
  }

  /** The species a new trainer may choose from, as list rows. */
  starters(): string {
    const rows = this.sql.exec<{ card_json: string }>("SELECT card_json FROM pk_entries WHERE kind = 'species' AND json_extract(card_json, '$.starter') = 1 ORDER BY ord, rowid").toArray();
    return `{"entries":[${rows.map((r) => r.card_json).join(",")}]}`;
  }

  /** Some species at random, among those usually met at one of these ranks. */
  someSpecies(ranks: string[], n: number): string[] {
    return this.sql.exec<{ id: string }>(
      `SELECT id FROM pk_entries WHERE kind = 'species' AND json_extract(card_json, '$.rank') IN (${ranks.map(() => "?").join(",")}) ORDER BY random() LIMIT ?`, ...ranks, n,
    ).toArray().map((r) => r.id);
  }

  /**
   * Species for a scene of the story: the ones the Master thought of, if they are fit; otherwise others of the
   * right types, better from this region. Never a Mega. `named`: the ranks the Master's own choices may be of, when
   * they are more than those of the others: who has already been seen in the story is not swapped for somebody else.
   */
  meet(q: { names: string[]; named?: string[]; types: string[]; ranks: string[]; region: string; n: number; legends: boolean; not?: string[] }): string[] {
    const marks = (xs: string[]) => xs.map(() => "?").join(",");
    // Legendary and mythical ones, and forms that exist only in battle: where the others have "Pokémon this or that"
    // the book says something else (that nothing is known of them, a file number).
    const known = q.legends ? "" : "AND json_extract(data_json, '$.category') LIKE '%Pokémon%'";
    const base = `SELECT id FROM pk_entries WHERE kind = 'species' ${known} AND json_extract(card_json, '$.stage') <> 'mega' AND json_extract(card_json, '$.rank') IN (${marks(q.ranks)})`;
    const run = (more: string, ...args: string[]) => this.sql.exec<{ id: string }>(`${base} ${more} ORDER BY random() LIMIT ?`, ...q.ranks, ...args, q.n + (q.not?.length ?? 0)).toArray().map((r) => r.id).filter((id) => !q.not?.includes(id));
    const wide = q.named ?? q.ranks;
    const spare = (ids: string[]) => ids.filter((id) => !q.not?.includes(id));
    const out = spare(q.names.flatMap((n) => this.sql.exec<{ id: string }>(
      `SELECT id FROM pk_entries WHERE kind = 'species' ${known} AND json_extract(card_json, '$.stage') <> 'mega' AND json_extract(card_json, '$.rank') IN (${marks(wide)}) AND json_extract(card_json, '$.name') = ? COLLATE NOCASE ORDER BY random() LIMIT 1`, ...wide, n,
    ).toArray().map((r) => r.id)));
    const types = `AND EXISTS (SELECT 1 FROM json_each(card_json, '$.types') WHERE value IN (${marks(q.types)}))`;
    const region = "AND json_extract(card_json, '$.region') = ? COLLATE NOCASE";
    if (out.length < q.n && q.types.length && q.region) out.push(...run(`${types} ${region}`, ...q.types, q.region));
    if (out.length < q.n && q.types.length) out.push(...run(types, ...q.types));
    if (out.length < q.n) out.push(...run(""));
    return out.slice(0, q.n);
  }

  /** An entry by its name, as someone writes it. */
  named(kind: Kind, name: string): string | null {
    const ours = kind === "items" ? Object.values(GEAR).find((i) => i.id === name || i.name.toLowerCase() === name.trim().toLowerCase()) : null;
    if (ours) return ours.id;
    return this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = ? AND (json_extract(card_json, '$.name') = ? COLLATE NOCASE OR id = ?) LIMIT 1", kind, name.trim(), name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")).toArray()[0]?.id ?? null;
  }

  /** The species named in a text, as names: with a capital letter, whole. */
  speciesIn(text: string): string[] {
    if (!text) return [];
    return this.sql.exec<{ id: string; name: string }>("SELECT id, json_extract(card_json, '$.name') AS name FROM pk_entries WHERE kind = 'species' AND instr(?, json_extract(card_json, '$.name')) > 0", text).toArray()
      .filter((r) => r.name && new RegExp(`(?<![\\p{L}])${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u").test(text)).map((r) => r.id);
  }

  /** The names of some species, in the same order; the unknown ones are left out. */
  titles(ids: string[]): string[] {
    return ids.flatMap((id) => this.sql.exec<{ name: string }>("SELECT json_extract(card_json, '$.name') AS name FROM pk_entries WHERE kind = 'species' AND id = ?", id).toArray().map((r) => r.name));
  }

  /** Some whole entries at once, corrections applied, as JSON text by kind and id; the unknown ones are left out. */
  pick({ fight, ...asked }: Partial<Record<Kind, string[]>> & { fight?: boolean }): string {
    const ids = fight ? this.called(asked) : asked;
    const kinds = KINDS.map((kind) => {
      const rows = [...new Set(ids[kind] ?? [])].flatMap((id) => {
        const e = this.entry(kind, id);
        return e ? [`${JSON.stringify(id)}:${JSON.stringify(e.entry)}`] : [];
      });
      return `"${kind}":{${rows.join(",")}}`;
    });
    return `{${kinds.join(",")}}`;
  }

  /** What the moves of a battle call for by themselves: an ability they give, or any move at all. */
  private called(ids: Partial<Record<Kind, string[]>>): Partial<Record<Kind, string[]>> {
    const moves = new Set(ids.moves ?? []);
    const abilities = new Set(ids.abilities ?? []);
    const items = new Set(ids.items ?? []);
    const species = new Set(ids.species ?? []);
    const text = (kind: Kind, id: string) => String((this.entry(kind, id)?.entry as Entry | undefined)?.effect ?? "");
    // Those that change shape bring the others of their number along, with what those can do.
    const sings = [...moves].some((id) => /cambiare la propria forma/i.test(text("moves", id)));
    for (const id of [...species]) {
      const s = this.entry("species", id)?.entry as SpeciesEntry | undefined;
      if (!s || s.num === null || !(sings || s.abilities.some((a) => /forma\b|sostituisci \S+ con/i.test(text("abilities", a))))) continue;
      for (const r of this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = 'species' AND json_extract(card_json, '$.num') = ? AND json_extract(card_json, '$.stage') <> 'mega'", s.num)) {
        species.add(r.id);
        for (const a of (this.entry("species", r.id)?.entry as SpeciesEntry | undefined)?.abilities ?? []) abilities.add(a);
      }
    }
    // Who holds a stone may become something else, or blow in another way.
    if (items.has(MEGA_STONE)) for (const id of ids.species ?? []) {
      const num = (this.entry("species", id)?.entry as SpeciesEntry | undefined)?.num;
      if (num == null) continue;
      for (const r of this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = 'species' AND json_extract(card_json, '$.num') = ? AND json_extract(card_json, '$.stage') = 'mega'", num)) {
        species.add(r.id);
        for (const a of (this.entry("species", r.id)?.entry as SpeciesEntry | undefined)?.abilities ?? []) abilities.add(a);
      }
    }
    if (items.has(TERA_CRYSTAL)) moves.add("terascoppio");
    if ([...abilities].some((a) => /la poké ball non si rompe/i.test(text("abilities", a)))) {
      for (const r of this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = 'items' AND json_extract(data_json, '$.effect') IN ('4 dadi', '6 dadi', '8 dadi')")) items.add(r.id);
    }
    for (const id of [...moves]) {
      const text = String((this.entry("moves", id)?.entry as Entry | undefined)?.effect ?? "");
      for (const m of text.matchAll(/(?:sostituisci|cambia) l.abilità del bersaglio (?:con|in) ["“«](.+?)["”»]/gi)) {
        const a = this.named("abilities", m[1]!);
        if (a) abilities.add(a);
      }
      if (!/tira un dado e determina se sarà/i.test(text)) continue;
      // A few for each kind and power: the dice of the battle choose among these.
      const seen: Record<string, number> = {};
      for (const r of this.sql.exec<{ id: string; k: string }>(
        `SELECT id, json_extract(card_json, '$.category') || json_extract(card_json, '$.power') AS k FROM pk_entries
           WHERE kind = 'moves' AND json_extract(card_json, '$.category') IN ('fisica', 'speciale') AND json_extract(card_json, '$.power') BETWEEN '1' AND '6'
             AND json_extract(card_json, '$.maneuver') = 0 AND data_json NOT LIKE '%sclusiva%' ORDER BY random()`,
      )) if ((seen[r.k] = (seen[r.k] ?? 0) + 1) <= 2) moves.add(r.id);
    }
    return { ...ids, moves: [...moves], abilities: [...abilities], ...(items.size ? { items: [...items] } : {}), ...(species.size ? { species: [...species] } : {}) };
  }

  /** A species with all the others of its line, as JSON text: what growing asks for. */
  line(id: string): string {
    const one = this.entry("species", id)?.entry as SpeciesEntry | undefined;
    if (!one) return "[]";
    const nums = one.num === null ? [] : [...new Set([one.num, ...one.family])];
    // Some are printed by themselves, though others come from them: those say so.
    const alone = nums.length < 2 && one.num !== null && (one.stage === "base" || one.stage === "intermedio");
    const others = alone
      ? this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = 'species' AND EXISTS (SELECT 1 FROM json_each(data_json, '$.family') WHERE value = ?) ORDER BY ord, rowid", one.num!)
      : this.sql.exec<{ id: string }>(`SELECT id FROM pk_entries WHERE kind = 'species' AND ord IN (${nums.map(() => "?").join(",") || "NULL"}) ORDER BY ord, rowid`, ...nums);
    const ids = others.toArray().map((r) => r.id);
    return `[${(ids.includes(id) ? ids : [id, ...ids]).map((x) => JSON.stringify(this.entry("species", x)!.entry)).join(",")}]`;
  }

  /**
   * What a machine can teach: moves of these types and of its power, among those that many species know (ours: at
   * least 5; the book leaves the choice to the Narrator). Nobody's own secret, no maneuver.
   */
  teachable(types: string[], power: "supporto" | "base" | "potente"): string[] {
    const n = "cast(json_extract(data_json, '$.power') AS INTEGER)";
    const fits = { supporto: "json_extract(data_json, '$.category') = 'supporto'", base: `${n} BETWEEN 1 AND 3`, potente: `${n} >= 4` }[power];
    return this.sql.exec<{ id: string }>(
      `SELECT id FROM pk_entries WHERE kind = 'moves' AND ${fits} AND coalesce(json_extract(data_json, '$.maneuver'), 0) = 0 AND json_extract(data_json, '$.type') IN (${types.map(() => "?").join(",")})
         AND id IN (SELECT json_extract(m.value, '$[0]') FROM pk_entries s, json_each(s.data_json, '$.moves') m WHERE s.kind = 'species' GROUP BY 1 HAVING count(DISTINCT s.id) >= 5) ORDER BY id`, ...types,
    ).toArray().map((r) => r.id);
  }

  /** What a shop sells: whatever has a price. */
  shop(): string {
    const ids = this.sql.exec<{ id: string }>("SELECT id FROM pk_entries WHERE kind = 'items' AND json_extract(card_json, '$.price') IS NOT NULL ORDER BY ord, rowid").toArray();
    return `{"entries":[${ids.map((r) => JSON.stringify(this.entry("items", r.id)!.entry)).join(",")}]}`;
  }

  /** An entry with the admin's corrections applied; `original` is what the import said about the corrected fields. */
  entry(kind: Kind, id: string): { entry: Entry; original: Entry | null } | null {
    const r = this.sql.exec<{ data_json: string; edit_json: string | null }>("SELECT data_json, edit_json FROM pk_entries WHERE kind = ? AND id = ?", kind, id).toArray()[0];
    if (!r) return kind === "items" && Object.hasOwn(GEAR, id) ? { entry: { ...GEAR[id]! }, original: null } : null;
    const data = JSON.parse(r.data_json) as Entry;
    const edit = r.edit_json ? (JSON.parse(r.edit_json) as Entry) : null;
    return { entry: { ...data, ...edit }, original: edit && Object.fromEntries(Object.keys(edit).map((k) => [k, data[k] ?? null])) };
  }

  /**
   * The admin corrects some fields, without a new import; null goes back to the imported entry.
   * The id never changes: everything else points to it.
   */
  edit(kind: Kind, id: string, patch: Entry | null): { entry: Entry; original: Entry | null } | null | { error: string } {
    const r = this.sql.exec<{ data_json: string; edit_json: string | null }>("SELECT data_json, edit_json FROM pk_entries WHERE kind = ? AND id = ?", kind, id).toArray()[0];
    if (!r) return null;
    const data = JSON.parse(r.data_json) as Entry;
    let edit: Entry | null = null;
    if (patch) {
      const shape = ENTRY[kind].shape as Record<string, unknown>;
      const unknown = Object.keys(patch).filter((k) => !(k in shape) || k === "id");
      if (unknown.length) return { error: `campi non modificabili: ${unknown.join(", ")}` };
      const merged = { ...(r.edit_json ? (JSON.parse(r.edit_json) as Entry) : {}), ...patch };
      // A field put back to its imported value is no longer a correction.
      edit = Object.fromEntries(Object.entries(merged).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k])));
      const parsed = ENTRY[kind].safeParse({ ...data, ...edit });
      if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
      const lost = kind === "species" ? this.lostLinks({ ...data, ...edit } as z.infer<typeof Species>) : [];
      if (lost.length) return { error: `non esiste: ${lost.join(", ")}` };
      if (!Object.keys(edit).length) edit = null;
    }
    this.sql.exec("UPDATE pk_entries SET edit_json = ?, card_json = ? WHERE kind = ? AND id = ?", edit && JSON.stringify(edit), card(kind, { ...data, ...edit }, !!edit), kind, id);
    return this.entry(kind, id);
  }

  private lostLinks(s: z.infer<typeof Species>): string[] {
    const has = (kind: Kind, id: string) => this.sql.exec("SELECT 1 FROM pk_entries WHERE kind = ? AND id = ?", kind, id).toArray().length > 0;
    return [...s.moves.map(([m]) => m).filter((m) => !has("moves", m)), ...s.abilities.filter((a) => !has("abilities", a))];
  }

  icon(key: string): { mime: string; data: ArrayBuffer } | null {
    return this.sql.exec<{ mime: string; data: ArrayBuffer }>("SELECT mime, data FROM pk_images WHERE icon = ?", key).toArray()[0] ?? null;
  }

  image(sha: string): { mime: string; data: ArrayBuffer } | null {
    return this.sql.exec<{ mime: string; data: ArrayBuffer }>("SELECT mime, data FROM pk_images WHERE sha256 = ?", sha).toArray()[0] ?? null;
  }
}
