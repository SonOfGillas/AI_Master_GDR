// What moving a match from names to ids would do (docs/AVANZAMENTO.md, "ID stabili per le persone", phase 3). It only
// reads: who would be whom, which names nobody can tell, what would end up twice under one person. The conversion
// itself will start from the same list, so that what the admin has read is what happens.

import { setMeta } from "../db/migrate";
import { headOf, onePerson, ownerIn, storyToIds } from "../games/pokerole/ids";
import { keepById, saysWho, together, toIds, type Finder } from "./ids";
import { loadWorld } from "./memory";
import { howNamed, isIdGroup, peopleChanged, whoIs, type Person } from "./registry";

/** Where a person is written. `slot`: the very key, when two of them for one person would have to become one. */
interface Mention {
  group: string; said: string; past: boolean; slot?: string;
  /** Somebody for sure; perhaps a thing or a place (it counts only if it is somebody known); an id. */
  as: "person" | "perhaps" | "id";
  /** An opponent: never the player's character of the same name. */
  enemy?: boolean;
}
type Add = (group: string, said: unknown, o?: Partial<Omit<Mention, "group" | "said">>) => void;

export interface ReportPerson { id: string; kind: Person["kind"]; name: string; aliases: string[]; /** How many times, for each place; "annulla": in what the undo needs. */ where: Record<string, number>; /** Left only in what the undo needs. */ past_only: boolean; /** It could have been one of these: kept apart. */ may_be: string[] }
export interface ConversionReport {
  game: "coc7" | "pokerole3";
  people: ReportPerson[];
  /** Said of anybody ("l'uomo"): they get no id. */
  generic: { name: string; where: Record<string, number> }[];
  /** Two entries of the same kind for one person: they would become one. */
  clashes: { person: string; group: string; slots: string[] }[];
  /** Ids of nobody. */
  lost_ids: { id: string; where: Record<string, number> }[];
  /** Names that may be of a thing, a place or a Pokémon: they stay as they are. */
  left_alone: string[];
  /** Copies for the undo that cannot be read. */
  unreadable: string[];
  read: { mentions: number; history_rows: number; snapshots: number };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const object = (v: unknown): Record<string, unknown> => (isObject(v) ? v : {});
const spaced = (slug: string) => slug.replace(/[_-]+/g, " ").trim();

// ======================= Call of Cthulhu =======================

/** Fields of a value that name somebody. */
const NAMES = ["chi", "bersaglio", "attaccante", "paziente"];
/** On the stage: a person, or something else; before `kind` was there nobody knows. */
const onStage = (add: Add, group: string, v: unknown) => {
  for (const p of list(v).map(object)) if (p.kind === "persona" || p.kind === undefined) add(group, p.name, { as: p.kind ? "person" : "perhaps" });
};

function worldMentions(key: string, value: unknown, add: Add) {
  const [group, ...rest] = key.split(".") as [string, ...string[]];
  const slug = spaced(rest.join("."));
  const v = object(value);
  if (isIdGroup(group) && rest.length) {
    add(group, rest.join("."), { as: "id" });
    // What is hit may be a thing, and the target of a spell anything.
    for (const f of NAMES) add(group, v[f], f === "bersaglio" ? { as: "perhaps" } : {});
    for (const x of list(v.raffiche)) add(group, object(x).bersaglio, { as: "perhaps" });
  } else if (group === "oggetti" || group === "munizioni") add(group, slug, { slot: key });
  else if (group === "posizione") add(group, v.chi || slug, { slot: key });
  else if (group === "piani_png") add(group, v.nome || slug, { slot: key });
  else if (group === "nemici") add(group, v.nome || slug, { slot: key, enemy: true });
  else if (group === "in_fiamme") add(group, v.chi || slug, { slot: key });
  else if (group === "intorno") for (const x of list(value)) add(group, object(x).nome);
  else if (key === "scena.presenti" || key === "scena.ordine_iniziativa") for (const x of list(value)) add(key, x);
  else if (key === "orologio") for (const who of Object.keys(object(v.chi))) add(group, who);
  else if (key === "combattimento.stato" || key === "inseguimento.stato") {
    for (const c of list(v.ordine).map(object)) {
      add(group, c.nome, { enemy: c.tipo === "nemico" });
      if (c.id !== undefined) add(group, c.id, { as: "id" });
    }
    for (const x of [v.attesa, ...list(v.agito), ...Object.keys(object(v.difese))]) add(group, x);
  } else if (key === "impegni") for (const id of Object.keys(v)) add(group, id, { as: "id" });
  else if (key === "attivita_in_sospeso") for (const id of list(value).flatMap((a) => [...list(object(a).asks).map((x) => object(x).id), ...list(object(a).others), ...list(object(a).kept).map((x) => object(x).id)])) add(group, id, { as: "id" });
  else if (key === "scopi" || key === "usciti_di_scena") onStage(add, group, value);
}

// ======================= Pokérole =======================

/** Kept by the trainer's id. */
const BY_TRAINER = ["trained", "climb", "strain", "busy", "apart", "out"];
/** Kept by the name of whoever it is. */
const BY_NAME = ["faces", "faced", "steadfast"];

/** The trials of a gym are under its leader as the scenario writes them, and stay so; "altri:" says whose a Pokémon is by a slug. */
function storyMentions(key: string, value: unknown, put: Add) {
  const add: Add = (group, said, o) => put(group, typeof said === "string" && o?.as !== "id" ? onePerson(said) : said, o);
  const v = object(value);
  const stage = (s: Record<string, unknown>) => {
    // Among those present there may be a Pokémon, or a crowd.
    for (const x of list(object(s.scene).presenti)) add("scene.presenti", x, { as: "perhaps" });
    onStage(add, "purposes", s.purposes);
    for (const a of list(s.active).map(object)) add("active", a.trainer, { as: "id" });
  };
  if (BY_TRAINER.includes(key)) for (const id of Object.keys(v)) add(key, id, { as: "id" });
  else if (BY_NAME.includes(key)) for (const who of Object.keys(v)) add(key, who, { slot: who });
  else if (key === "memory") for (const who of Object.keys(object(v.people))) add("memory.people", who, { slot: who });
  else if (key === "map") for (const a of list(v.areas)) for (const x of list(object(a).people)) add(key, x, { as: "perhaps" });
  else if (key === "scene") stage({ scene: value });
  else if (key === "purposes") stage({ purposes: value });
  else if (key === "active") stage({ active: value });
  else if (key === "staged") onStage(add, key, value);
  else if (key === "sides") for (const s of list(value).map(object)) {
    for (const id of list(s.who)) add(key, id, { as: "id" });
    stage(s);
  } else if (key === "encounters") for (const e of list(value).map(object)) {
    for (const id of [e.trainer, ...list(e.party), ...Object.keys(object(e.going))]) add(key, id, { as: "id" });
    add(key, e.opponent);
  } else if (key === "checks" || key === "fought") for (const c of list(value).map(object)) for (const id of [c.trainer, ...list(c.trainers)]) add(key, id, { as: "id" });
  else if (key === "contest") for (const id of list(v.party)) add(key, id, { as: "id" });
  else if (key === "long") for (const id of [...list(v.asks).map((x) => object(x).id), ...list(v.others)]) add(key, id, { as: "id" });
}

// ======================= everything a match holds =======================

interface Cards { id: string; name: string; aliases: string[] }

function readMatch(sql: SqlStorage, pokerole: boolean) {
  const found: Mention[] = [];
  const cards: Cards[] = [];
  /** The people's cards by their own id: the archivist wrote those too, in place of a name. */
  const byCard = new Map<string, string>();
  /** Places, things and factions with a card. */
  const things = new Set<string>();
  const unreadable: string[] = [];
  const read = { mentions: 0, history_rows: 0, snapshots: 0 };
  const adder = (past: boolean): Add => (group, said, o = {}) => {
    if (typeof said === "string" && said.trim()) found.push({ group, said: said.trim(), past, as: "person", ...o, ...(past ? { slot: undefined } : {}) });
  };
  const add = adder(false);
  const old = adder(true);
  const parse = (at: string, text: string | null): unknown => {
    if (text === null) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      unreadable.push(at);
      return undefined;
    }
  };

  for (const t of ["seats", "party_pcs", "party_npcs", "fallen", "character_state"]) {
    for (const r of sql.exec<{ id: string }>(`SELECT DISTINCT character_id AS id FROM ${t}`)) add(t, r.id, { as: "id" });
  }
  for (const [key, value] of Object.entries(loadWorld(sql))) worldMentions(key, value, add);
  for (const h of sql.exec<{ id: number; key: string; old_json: string | null; new_json: string | null }>("SELECT id, key, old_json, new_json FROM world_state_history")) {
    read.history_rows++;
    for (const text of [h.old_json, h.new_json]) if (text !== null) worldMentions(h.key, parse(`world_state_history ${h.id}`, text), old);
  }

  const edge = (r: Record<string, unknown>, to: Add) => {
    const slot = `${String(r.from_name)} → ${String(r.to_name)}`;
    to("relazioni", r.from_name, { slot });
    to("relazioni", r.to_name);
  };
  for (const r of sql.exec("SELECT from_name, to_name FROM relations")) edge(r, add);
  for (const h of sql.exec<{ id: number; old_json: string | null; new_json: string | null }>("SELECT id, old_json, new_json FROM relation_history")) {
    read.history_rows++;
    for (const text of [h.old_json, h.new_json]) if (text !== null) edge(object(parse(`relation_history ${h.id}`, text)), old);
  }

  const now = new Set<string>();
  const card = (e: Record<string, unknown>, id: string, aliases: unknown, to: Add) => {
    if (typeof e.name !== "string") return;
    if (e.kind !== "npc") return void [id, e.name].forEach((x) => things.add(howNamed(x).whole));
    // The card of now comes first; of those gone, the last one.
    if (to === add || !now.has(id)) byCard.set(id, e.name);
    if (to === add) now.add(id);
    to("schede", e.name, { slot: id });
    cards.push({ id, name: e.name, aliases: list(aliases).filter((x): x is string => typeof x === "string" && !!x.trim()) });
  };
  for (const e of sql.exec<{ id: string; kind: string; name: string; aliases_json: string }>("SELECT id, kind, name, aliases_json FROM entities")) card(e, e.id, parse(`entities ${e.id}`, e.aliases_json), add);
  for (const h of sql.exec<{ id: number; entity_id: string; old_json: string | null; new_json: string | null }>("SELECT id, entity_id, old_json, new_json FROM entity_history")) {
    read.history_rows++;
    for (const text of [h.old_json, h.new_json]) {
      const e = object(parse(`entity_history ${h.id}`, text));
      card(e, h.entity_id, typeof e.aliases_json === "string" ? parse(`entity_history ${h.id}`, e.aliases_json) : e.aliases, old);
    }
  }
  for (const f of sql.exec<{ id: number; entities_json: string }>("SELECT id, entities_json FROM facts WHERE retracted = 0")) for (const x of list(parse(`facts ${f.id}`, f.entities_json))) add("fatti", x, { as: "perhaps" });

  const own = new Set<string>();
  if (pokerole) {
    const mons = (rows: { data_json: string }[], at: string) => {
      for (const r of rows) for (const n of [object(parse(at, r.data_json)).nickname, object(parse(at, r.data_json)).species]) if (typeof n === "string" && n) own.add(n.toLowerCase());
    };
    mons(sql.exec<{ data_json: string }>("SELECT data_json FROM pk_pokemon").toArray(), "pk_pokemon");
    for (const r of sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM pk_story")) storyMentions(r.key, parse(`pk_story ${r.key}`, r.value_json), add);
    // One at a time: each is a whole table.
    for (const { turn_id } of sql.exec<{ turn_id: number }>("SELECT turn_id FROM pk_snapshots ORDER BY turn_id").toArray()) {
      const s = sql.exec<{ data_json: string; after_json: string | null }>("SELECT data_json, after_json FROM pk_snapshots WHERE turn_id = ?", turn_id).one();
      for (const text of [s.data_json, s.after_json]) {
        if (text === null) continue;
        read.snapshots++;
        const at = `pk_snapshots ${turn_id}`;
        const all = object(parse(at, text));
        mons(list(all.pk_pokemon) as { data_json: string }[], at);
        for (const r of list(all.pk_story) as { key: string; value_json: string }[]) storyMentions(r.key, parse(at, r.value_json), old);
      }
    }
  }
  read.mentions = found.length;
  for (const m of found) if (m.as !== "id" && m.said.includes("_")) m.said = byCard.get(m.said) ?? m.said;
  return { things, found, cards, unreadable: [...new Set(unreadable)], read, own };
}

// ======================= who is whom =======================

const better = (a: string, b: string) => (/\p{Lu}/u.test(a) || !/\p{Lu}/u.test(b) ? a : b);
/** What is only there for the undo is counted apart. */
const count = (where: Record<string, number>, m: Mention) => {
  const at = m.past ? "annulla" : m.group;
  where[at] = (where[at] ?? 0) + 1;
};

/**
 * `cast`: the characters, with the ids they have. `notPeople`: which of these names are of a Pokémon species.
 * The fuller name comes first: "Bruno Neri" is somebody, and then "Neri" is him; the other way round they would be two.
 */
export async function conversionReport(sql: SqlStorage, cast: { id: string; name: string }[], game: ConversionReport["game"], notPeople: (names: string[]) => Promise<boolean[]> = async (n) => n.map(() => false)): Promise<ConversionReport> {
  const all = readMatch(sql, game === "pokerole3");
  return sortOut(all, cast, game, game === "pokerole3" ? await beastsIn(all, notPeople) : new Set()).report;
}
async function beastsIn(all: ReturnType<typeof readMatch>, notPeople: (names: string[]) => Promise<boolean[]>): Promise<Set<string>> {
  const names = [...new Set(all.found.filter((m) => m.as !== "id").map((m) => m.said))];
  const species = await notPeople(names);
  return new Set(names.filter((n, i) => species[i] || all.own.has(n.toLowerCase())));
}

/** `of`: who each name turned out to be; an opponent's is asked apart. */
function sortOut({ things, found, cards, unreadable, read }: ReturnType<typeof readMatch>, cast: { id: string; name: string }[], game: ConversionReport["game"], beasts: Set<string>): { report: ConversionReport; of: (said: string, enemy?: boolean) => string | undefined } {
  const known = new Map<string, string>();
  const people: Person[] = cast.map((c) => ({ id: c.id, kind: "character", name: c.name, aliases: [] }));
  const info = new Map(people.map((p) => [p.id, { where: {} as Record<string, number>, now: true, may_be: [] as string[] }]));
  const generic = new Map<string, { name: string; where: Record<string, number> }>();
  const lost = new Map<string, Record<string, number>>();
  const alone = new Set<string>();
  /** Opponents with the name of a character: whoever says that name means the character. */
  const doubles = new Set<string>();
  const met = () => people.filter((p) => !doubles.has(p.id));
  const slots = new Map<string, Set<string>>();
  let next = 1;

  const nameOf = (id: string) => people.find((p) => p.id === id)!.name;
  const born = (name: string, may_be: string[] = []) => {
    const id = `npc_${next++}`;
    people.push({ id, kind: "npc", name, aliases: [] });
    info.set(id, { where: {}, now: false, may_be });
    return id;
  };
  /** A description that looks like another one: worth a look, never joined. */
  const mayBe = (is: ReturnType<typeof whoIs>, said: string, among: Person[]) => {
    const m = is.is === "unknown" && howNamed(said).own ? whoIs(among, said, among.map((p) => p.id)) : is;
    return m.is === "ambiguous" ? m.ids.map(nameOf) : m.is === "known" ? [nameOf(m.id)] : [];
  };
  const lose = (m: Mention) => count(lost.get(m.said) ?? lost.set(m.said, {}).get(m.said)!, m);
  const seen = (id: string, m: Mention) => {
    known.set(`${m.enemy ? "!" : ""}${m.said}`, id);
    const i = info.get(id)!;
    count(i.where, m);
    i.now ||= !m.past;
    const p = people.find((x) => x.id === id)!;
    if (m.as !== "id") {
      const same = (n: string) => howNamed(n).whole === howNamed(m.said).whole;
      const at = p.aliases.findIndex(same);
      // "ada ferri" out of a key says nothing more, and a name as it is written is better.
      if (same(p.name)) p.name = p.kind === "npc" ? better(p.name, m.said) : p.name;
      else if (at < 0) p.aliases.push(m.said);
      else p.aliases[at] = better(p.aliases[at]!, m.said);
    }
    if (m.slot === undefined) return;
    const k = JSON.stringify([id, m.group]);
    (slots.get(k) ?? slots.set(k, new Set()).get(k)!).add(m.slot);
  };

  for (const m of found.filter((x) => x.as === "id")) {
    if (cast.some((c) => c.id === m.said)) seen(m.said, m);
    else lose(m);
  }
  // An opponent in a fight is somebody, even "Cultista 1": they come first, so that the others who say it mean them.
  const rank = (m: Mention) => (m.as === "perhaps" ? 2 : m.enemy || howNamed(m.said).own ? 0 : 1);
  const order = found.filter((x) => x.as !== "id").map((m, i) => ({ m, i, how: howNamed(m.said) })).sort((a, b) => rank(a.m) - rank(b.m) || b.how.words - a.how.words || a.i - b.i);
  for (const { m, how } of order) {
    if (m.as === "perhaps" && things.has(how.whole)) {
      alone.add(m.said);
      continue;
    }
    if (beasts.has(m.said) && !cast.some((c) => c.name === m.said)) {
      alone.add(m.said);
      continue;
    }
    const among = m.enemy ? people.filter((p) => p.kind === "npc") : met();
    // A name anybody may have is only who has exactly that one.
    const same = how.own ? undefined : among.filter((p) => howNamed(p.name).whole === how.whole);
    const is = same ? (same.length === 1 ? { is: "known" as const, id: same[0]!.id } : { is: "unknown" as const }) : whoIs(among, m.said);
    if (is.is === "known") seen(is.id, m);
    else if (is.is === "bad_id") lose(m);
    else if (m.as === "perhaps") alone.add(m.said);
    else if (!how.own && !m.enemy) count((generic.get(how.whole) ?? generic.set(how.whole, { name: m.said, where: {} }).get(how.whole)!).where, m);
    else {
      const double = m.enemy ? cast.find((c) => howNamed(c.name).whole === how.whole) : undefined;
      const id = born(m.said, double ? [double.name] : mayBe(is, m.said, among));
      if (double) doubles.add(id);
      seen(id, m);
    }
  }
  // The other names on a card, once everybody is there: one that is already somebody else's is not taken.
  for (const c of cards) {
    const who = whoIs(met(), c.name);
    if (who.is !== "known") continue;
    const p = people.find((x) => x.id === who.id)!;
    for (const a of c.aliases) {
      if (p.aliases.includes(a) || a === p.name) continue;
      const taken = whoIs(met(), a);
      if (taken.is === "unknown" && howNamed(a).own) p.aliases.push(a);
      else if (taken.is === "known" && taken.id !== p.id) {
        const other = info.get(taken.id)!;
        if (!other.may_be.includes(p.name)) other.may_be.push(p.name);
      }
    }
  }

  return { of: (said, enemy) => known.get(`${enemy ? "!" : ""}${said.trim()}`), report: {
    game,
    people: people.map((p) => ({ ...p, where: info.get(p.id)!.where, past_only: !info.get(p.id)!.now, may_be: info.get(p.id)!.may_be })),
    generic: [...generic.values()],
    clashes: clashesOf(slots, people, met()),
    lost_ids: [...lost].map(([id, where]) => ({ id, where })),
    left_alone: [...alone], unreadable, read,
  } };
}

// ======================= the conversion =======================

/**
 * A Call of Cthulhu match goes from names to ids, once: the people of the report become the registry's, and every row
 * that says who is written again, what the undo needs included. The rows of before stay in `before_ids`.
 * In one transaction (the caller's): it is all done, or nothing is.
 */
export function moveToIds(sql: SqlStorage, cast: { id: string; name: string }[]): ConversionReport {
  const { report, of } = sortOut(readMatch(sql, false), cast, "coc7", new Set());
  const keep = keeper(sql);
  enter(sql, report);

  const isCharacter = (id: string | undefined) => cast.some((c) => c.id === id);
  const find: Finder = {
    name: (said) => of(said),
    key: (group, slug, said) => {
      if (group === "nemici") return of(said ?? spaced(slug), true);
      const id = (said === undefined ? undefined : of(said)) ?? of(spaced(slug));
      // Items are looked for by the whole name of who has them: a character's is known, the others stay.
      return group === "oggetti" && !isCharacter(id) ? undefined : id;
    },
    foe: (said) => of(said, true),
    exact: (said) => of(said),
  };

  // The last touched first: of two entries for one person it is the one that counts.
  const rows = sql.exec<{ key: string; value_json: string; updated_turn_id: number | null }>("SELECT key, value_json, updated_turn_id FROM world_state ORDER BY coalesce(updated_turn_id, 0) DESC, key").toArray().filter((r) => saysWho(r.key));
  const next = new Map<string, { value: unknown; turn: number | null }>();
  for (const r of rows) {
    keep("world_state", r);
    sql.exec("DELETE FROM world_state WHERE key = ?", r.key);
    const x = toIds(r.key, JSON.parse(r.value_json), find);
    const there = next.get(x.key);
    next.set(x.key, there ? { ...there, value: together(x.key.split(".")[0]!, there.value, x.value) } : { value: x.value, turn: r.updated_turn_id });
  }
  for (const [key, x] of next) sql.exec("INSERT INTO world_state (key, value_json, updated_turn_id) VALUES (?, ?, ?)", key, JSON.stringify(x.value), x.turn);

  for (const h of sql.exec<{ id: number; key: string; old_json: string | null; new_json: string | null }>("SELECT id, key, old_json, new_json FROM world_state_history").toArray().filter((x) => saysWho(x.key))) {
    let to: { key: string; value: unknown }[];
    try {
      to = [h.old_json, h.new_json].map((t) => (t === null ? { key: "", value: null } : toIds(h.key, JSON.parse(t), find)));
    } catch {
      continue; // it could not be read before either: it is in the report
    }
    const [a, b] = to as [{ key: string; value: unknown }, { key: string; value: unknown }];
    const old = h.old_json === null ? null : JSON.stringify(a.value);
    const new_ = h.new_json === null ? null : JSON.stringify(b.value);
    const key = b.key || a.key || h.key;
    if (key === h.key && old === h.old_json && new_ === h.new_json) continue;
    keep("world_state_history", h);
    sql.exec("UPDATE world_state_history SET key = ?, old_json = ?, new_json = ? WHERE id = ?", key, old, new_, h.id);
  }

  const edge = <R extends Record<string, unknown>>(r: R): R => {
    const [a, b] = [of(String(r.from_name)), of(String(r.to_name))];
    return { ...r, from_key: a ?? r.from_key, to_key: b ?? r.to_key };
  };
  const edges = sql.exec("SELECT * FROM relations ORDER BY coalesce(updated_turn_id, 0) DESC").toArray();
  for (const r of edges) {
    keep("relations", r);
    sql.exec("DELETE FROM relations WHERE from_key = ? AND to_key = ?", r.from_key, r.to_key);
  }
  for (const r of edges.map(edge)) {
    // With themselves under two names: nothing. Twice to the same person: the last one, with the episodes of both.
    if (r.from_key === r.to_key) continue;
    const there = sql.exec<{ episodi_json: string }>("SELECT episodi_json FROM relations WHERE from_key = ? AND to_key = ?", r.from_key, r.to_key).toArray()[0];
    if (there) sql.exec("UPDATE relations SET episodi_json = ? WHERE from_key = ? AND to_key = ?", JSON.stringify([...list(JSON.parse(String(r.episodi_json))), ...list(JSON.parse(there.episodi_json))].slice(-6)), r.from_key, r.to_key);
    else sql.exec(`INSERT INTO relations (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`, ...Object.values(r));
  }
  for (const h of sql.exec<{ id: number; from_key: string; to_key: string; old_json: string | null; new_json: string | null }>("SELECT id, from_key, to_key, old_json, new_json FROM relation_history").toArray()) {
    let sides: (Record<string, unknown> | null)[];
    try {
      sides = [h.old_json, h.new_json].map((t) => (t === null ? null : edge(object(JSON.parse(t)))));
    } catch {
      continue;
    }
    const one = sides[1] ?? sides[0];
    if (!one) continue;
    keep("relation_history", h);
    sql.exec("UPDATE relation_history SET from_key = ?, to_key = ?, old_json = ?, new_json = ? WHERE id = ?", String(one.from_key), String(one.to_key), sides[0] && JSON.stringify(sides[0]), sides[1] && JSON.stringify(sides[1]), h.id);
  }
  // A god turn keeps the relations it took away, to give them back.
  for (const m of sql.exec<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'god_undo:%'").toArray()) {
    const u = object(JSON.parse(m.value));
    if (!list(u.relations).length) continue;
    keep("meta", m);
    setMeta(sql, m.key, JSON.stringify({ ...u, relations: list(u.relations).map((r) => edge(object(r))) }));
  }
  setMeta(sql, "people_report", JSON.stringify(report));
  keepById(sql);
  return report;
}

/** The rows as they were. */
const keeper = (sql: SqlStorage) => (source: string, row: unknown) => sql.exec("INSERT INTO before_ids (source, row_json) VALUES (?, ?)", source, JSON.stringify(row));

/** The people of the report become the registry's. */
function enter(sql: SqlStorage, report: ConversionReport) {
  const now = new Date().toISOString();
  for (const p of report.people) {
    sql.exec("INSERT OR IGNORE INTO people (id, kind, turn_id, created_at) VALUES (?, ?, NULL, ?)", p.id, p.kind, now);
    for (const n of [...p.aliases, p.name]) sql.exec("INSERT INTO people_names (person_id, name, main, turn_id, created_at) VALUES (?, ?, ?, NULL, ?)", p.id, n, n === p.name ? 1 : 0, now);
  }
  setMeta(sql, "people_next", String(report.people.filter((p) => p.kind === "npc").length + 1));
  peopleChanged(sql);
}

/**
 * The same for a Pokérole match: its story, and the story in every copy the undo needs. Which names are of a species only
 * the campaign knows, so it is asked first; then all is done in one transaction (`tx`), or nothing is.
 */
export async function moveStoryToIds(sql: SqlStorage, cast: { id: string; name: string }[], notPeople: (names: string[]) => Promise<boolean[]>, tx: (f: () => void) => void) {
  const all = readMatch(sql, true);
  const beasts = await beastsIn(all, notPeople);
  tx(() => {
    const { report, of } = sortOut(all, cast, "pokerole3", beasts);
    const keep = keeper(sql);
    enter(sql, report);
    const isNpc = new Set(report.people.filter((p) => p.kind === "npc").map((p) => p.id));
    const npc = (id: string | undefined) => (id !== undefined && isNpc.has(id) ? id : undefined);
    const moved = (r: { key: string; value_json: string }) => JSON.stringify(storyToIds(r.key, JSON.parse(r.value_json), { name: (said) => npc(of(headOf(said))), owner: (slug) => ownerIn(report.people, slug) }));
    for (const r of sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM pk_story").toArray()) {
      const next = moved(r);
      if (next === r.value_json) continue;
      keep("pk_story", r);
      sql.exec("UPDATE pk_story SET value_json = ? WHERE key = ?", next, r.key);
    }
    for (const { turn_id } of sql.exec<{ turn_id: number }>("SELECT turn_id FROM pk_snapshots ORDER BY turn_id").toArray()) {
      const s = sql.exec<{ data_json: string; after_json: string | null }>("SELECT data_json, after_json FROM pk_snapshots WHERE turn_id = ?", turn_id).one();
      for (const field of ["data_json", "after_json"] as const) {
        let next: string;
        const was: unknown[] = [];
        try {
          const photo = object(JSON.parse(s[field] ?? "null"));
          if (!Array.isArray(photo.pk_story)) continue;
          next = JSON.stringify({ ...photo, pk_story: (photo.pk_story as { key: string; value_json: string }[]).map((r) => {
            const value_json = moved(r);
            if (value_json !== r.value_json) was.push(r);
            return { ...r, value_json };
          }) });
        } catch {
          continue; // it could not be read before either: it is in the report
        }
        if (!was.length) continue;
        // Only what changes: the rest of the copy is there already.
        keep("pk_snapshots", { turn_id, field, pk_story: was });
        sql.exec(`UPDATE pk_snapshots SET ${field} = ? WHERE turn_id = ?`, next, turn_id);
      }
    }
    setMeta(sql, "people_report", JSON.stringify(report));
    keepById(sql);
  });
}

/** For a relation the slot is the edge: two are the same one only when they also go to the same person. */
function clashesOf(slots: Map<string, Set<string>>, people: Person[], met: Person[]): ConversionReport["clashes"] {
  return [...slots].flatMap(([k, set]) => {
    const [id, group] = JSON.parse(k) as [string, string];
    const person = people.find((p) => p.id === id)!.name;
    if (group !== "relazioni") return set.size > 1 ? [{ person, group, slots: [...set] }] : [];
    const by = new Map<string, string[]>();
    for (const edge of set) {
      const m = whoIs(met, edge.slice(edge.indexOf(" → ") + 3));
      const to = m.is === "known" ? m.id : edge;
      by.set(to, [...(by.get(to) ?? []), edge]);
    }
    // With themselves: two names of one person had a relation.
    return [...by].filter(([to, edges]) => edges.length > 1 || to === id).map(([, edges]) => ({ person, group, slots: edges }));
  });
}
