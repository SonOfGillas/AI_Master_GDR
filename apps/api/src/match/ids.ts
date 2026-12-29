// The state of a Call of Cthulhu match, kept by the id of each person (docs/AVANZAMENTO.md, "ID stabili per le
// persone", phase 4). Names become ids where a row is written (memory.ts setWorld, relations.ts) and names again where
// it is read: everybody else goes on reading and writing names, always the same one for the same person.
// Who cannot be told stays written by name, as before: nothing is lost, and nobody is taken for somebody else.

import { getMeta, setMeta } from "../db/migrate";
import { addCharacter, addNpc, currentId, howNamed, learnName, loadPeople, mergePeople, undoPeople, whoIs, type Person } from "./registry";

const ON = "people_ids";
/** Matches kept by id: the Call of Cthulhu ones. */
export const keptById = (sql: SqlStorage) => getMeta(sql, ON) !== null;
export const keepById = (sql: SqlStorage) => setMeta(sql, ON, new Date().toISOString());
export const keptSince = (sql: SqlStorage) => getMeta(sql, ON);

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
/** As every key of the world writes a name: "Ada “La Volpe” Ferri" is ada_la_volpe_ferri. */
const slugOf = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const spaced = (s: string) => s.replace(/_/g, " ");

/** Groups with one key for each person; the field of the value that says the name. */
const KEYED: Record<string, string | null> = { posizione: "chi", piani_png: "nome", oggetti: null, munizioni: null };
const isRef = (id: string) => /^npc_\d+$/.test(id);

// ======================= one row, from names to ids and back =======================

/** Who is meant; undefined = nobody can tell. `create`: somebody not known yet is a new person. */
export type Find = (said: string, create: boolean) => string | undefined;
/** `key`: of whom this key of the world is; `name`: what the value says, if it does. */
export interface Finder { name: Find; key: (group: string, slug: string, name: string | undefined, create: boolean) => string | undefined }

const later = (a: unknown, b: unknown) => (String(a) > String(b) ? a : b);

export function toIds(key: string, value: unknown, f: Finder): { key: string; value: unknown } {
  const at = key.indexOf(".");
  const [group, rest] = at < 0 ? [key, ""] : [key.slice(0, at), key.slice(at + 1)];
  if (rest && group in KEYED) {
    const field = KEYED[group];
    const said = field && isObject(value) && typeof value[field] === "string" ? (value[field] as string) : undefined;
    const id = f.key(group, rest, said, !!field && value !== null && value !== undefined);
    if (!id) return { key, value };
    return { key: `${group}.${id}`, value: said === undefined ? value : { ...(value as Obj), [field!]: id } };
  }
  const named = (field: string, create: (x: Obj) => boolean | null) => (x: unknown) => {
    if (!isObject(x) || typeof x[field] !== "string") return x;
    const c = create(x);
    return c === null ? x : { ...x, [field]: f.name(x[field] as string, c) ?? x[field] };
  };
  if (group === "intorno" && Array.isArray(value)) return { key, value: value.map(named("nome", () => true)) };
  if (key === "scena.presenti" && Array.isArray(value)) return { key, value: [...new Set(value.map((x) => (typeof x === "string" ? f.name(x, true) ?? x : x)))] };
  if (key === "orologio" && isObject(value) && isObject(value.chi)) {
    const chi: Obj = {};
    for (const [who, time] of Object.entries(value.chi)) {
      const id = f.name(who, false) ?? who;
      chi[id] = id in chi ? later(chi[id], time) : time;
    }
    return { key, value: { ...value, chi } };
  }
  // Before `kind` was there nobody knows whether it is a person: only if it is one already known.
  if ((key === "scopi" || key === "usciti_di_scena") && Array.isArray(value)) return { key, value: value.map(named("name", (x) => (x.kind === "persona" ? true : x.kind === undefined ? false : null))) };
  return { key, value };
}

/** How people are called now, and how each one is written in a key. Two of the same name are told apart by a number. */
export interface Names { name: Map<string, string>; slug: Map<string, string> }

function toNames(key: string, value: unknown, n: Names): { key: string; value: unknown } {
  const say = (x: unknown) => (typeof x === "string" ? n.name.get(x) ?? (isRef(x) ? "persona sconosciuta" : x) : x);
  const at = key.indexOf(".");
  const [group, rest] = at < 0 ? [key, ""] : [key.slice(0, at), key.slice(at + 1)];
  if (rest && group in KEYED) {
    const field = KEYED[group];
    return { key: `${group}.${n.slug.get(rest) ?? rest}`, value: field && isObject(value) && field in value ? { ...value, [field]: say(value[field]) } : value };
  }
  const named = (field: string) => (x: unknown) => (isObject(x) && field in x ? { ...x, [field]: say(x[field]) } : x);
  if (group === "intorno" && Array.isArray(value)) return { key, value: value.map(named("nome")) };
  if (key === "scena.presenti" && Array.isArray(value)) return { key, value: [...new Set(value.map(say))] };
  if (key === "orologio" && isObject(value) && isObject(value.chi)) {
    const chi: Obj = {};
    for (const [who, time] of Object.entries(value.chi)) {
      const name = String(say(who));
      chi[name] = name in chi ? later(chi[name], time) : time;
    }
    return { key, value: { ...value, chi } };
  }
  if ((key === "scopi" || key === "usciti_di_scena") && Array.isArray(value)) return { key, value: value.map(named("name")) };
  return { key, value };
}

// ======================= who there is =======================

const characterNames = (sql: SqlStorage) => sql.exec<{ id: string; name: string }>("SELECT substr(key, 6) AS id, value AS name FROM meta WHERE key LIKE 'name:%' ORDER BY rowid").toArray();

/** Everybody, the characters first and with the name they have now. */
export function everybody(sql: SqlStorage): Person[] {
  let people = loadPeople(sql);
  const stale = characterNames(sql).filter((c) => c.name.trim() && people.find((p) => p.id === c.id)?.name !== c.name.trim());
  if (stale.length) {
    for (const c of stale) addCharacter(sql, c.id, c.name);
    people = loadPeople(sql);
  }
  return [...people.filter((p) => p.kind === "character"), ...people.filter((p) => p.kind !== "character")];
}

function namesOf(sql: SqlStorage, people: Person[]): Names {
  const name = new Map<string, string>();
  const slug = new Map<string, string>();
  const taken = new Set<string>();
  for (const p of people) {
    name.set(p.id, p.name);
    const base = slugOf(p.name) || "persona";
    let s = base;
    for (let i = 2; taken.has(s); i++) s = `${base}_${i}`;
    taken.add(s);
    slug.set(p.id, s);
  }
  // Somebody found to be somebody else: what was written under the old id is of the other one.
  for (const r of sql.exec<{ id: string }>("SELECT from_id AS id FROM people_merges")) {
    const to = currentId(sql, r.id);
    if (name.has(to)) name.set(r.id, name.get(to)!), slug.set(r.id, slug.get(to)!);
  }
  return { name, slug };
}

/** The ids of those on stage, for whoever is named in few words. */
function onScene(sql: SqlStorage): string[] {
  return sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM world_state WHERE key = 'scena.presenti' OR key LIKE 'intorno.%'").toArray()
    .flatMap((r) => { const v: unknown = JSON.parse(r.value_json); return Array.isArray(v) ? v.map((x) => (isObject(x) ? x.nome : x)) : []; })
    .filter((x): x is string => typeof x === "string");
}

const whole = (s: string) => howNamed(s).whole;
const described = (s: string) => howNamed(s).described;

/** One write: who there is is read once. */
class Desk implements Finder {
  people: Person[];
  private scene: string[];
  constructor(private sql: SqlStorage, private turnId: number | null) {
    this.people = everybody(sql);
    this.scene = onScene(sql);
  }
  /** Null: it may be more than one. */
  look(said: string): Person | null | undefined {
    const m = whoIs(this.people, currentId(this.sql, said.trim()), this.scene);
    if (m.is === "known") return this.people.find((p) => p.id === m.id);
    if (m.is !== "ambiguous") return m.is === "bad_id" ? null : undefined;
    // The whole name of a character is theirs, whoever else has it.
    const own = this.people.filter((p) => m.ids.includes(p.id) && p.kind === "character" && whole(p.name) === whole(said));
    return own.length === 1 ? own[0]! : null;
  }
  name = (said: string, create: boolean): string | undefined => {
    if (!said.trim()) return undefined;
    const p = this.look(said);
    if (p) return this.better(p, said.trim()), p.id;
    if (p === null || !create || !howNamed(said).own) return undefined;
    const id = addNpc(this.sql, said, this.turnId);
    this.people.push({ id, kind: "npc", name: said.trim(), aliases: [] });
    return id;
  };
  key = (group: string, slug: string, said: string | undefined, create: boolean): string | undefined => {
    if (this.people.some((p) => p.id === slug)) return slug;
    const byKey = [...namesOf(this.sql, this.people).slug].find(([, s]) => s === slug)?.[0];
    const mine = byKey === undefined ? undefined : this.people.find((p) => p.id === currentId(this.sql, byKey));
    if (mine && (said === undefined || whole(said) === whole(mine.name))) return mine.id;
    // Items and rounds are looked for by the whole name: under any other they would not be found again.
    if (KEYED[group] === null) return undefined;
    return (said !== undefined ? this.look(said)?.id : undefined) ?? mine?.id ?? this.name(said ?? spaced(slug), create);
  };
  /** "Neri" is Bruno Neri, and the man in the grey coat has a name: from now on they are called so. */
  private better(p: Person, said: string) {
    if (p.kind === "character" || said === p.id || described(said) || p.name === said) return;
    const [a, b] = [howNamed(p.name), howNamed(said)];
    if (!b.own || !(described(p.name) || (b.words > a.words && a.whole.split(" ").every((w) => b.whole.split(" ").includes(w))))) return;
    learnName(this.sql, p.id, said, this.turnId, { main: true });
    p.aliases.push(p.name);
    p.name = said;
  }
}

/** A row of the world as it is kept. */
export const keptRow = (sql: SqlStorage, key: string, value: unknown, turnId: number | null) => toIds(key, value, new Desk(sql, turnId));
/** The same row under the ids of those found to be this one: an undo may have brought it back. */
export function oldRows(sql: SqlStorage, key: string): string[] {
  const [group, id] = key.split(".") as [string, string | undefined];
  if (!id || !(group in KEYED)) return [];
  return sql.exec<{ id: string }>("SELECT from_id AS id FROM people_merges").toArray().filter((r) => currentId(sql, r.id) === id).map((r) => `${group}.${r.id}`);
}
/** Whether a key may say who: the others are written as they are, without looking anybody up. */
export const saysWho = (key: string) => key.split(".")[0]! in KEYED || key.startsWith("intorno.") || ["scena.presenti", "orologio", "scopi", "usciti_di_scena"].includes(key);

/** The rows of the world as everybody reads them. */
export function readRows(sql: SqlStorage, rows: { key: string; value: unknown }[]): Record<string, unknown> {
  const names = namesOf(sql, everybody(sql));
  const out: Record<string, unknown> = {};
  // Under the id they have now last: it counts more than what an undo has left under one from before a merge.
  const old = (key: string) => { const id = key.slice(key.indexOf(".") + 1); return currentId(sql, id) !== id; };
  const merged = sql.exec("SELECT 1 FROM people_merges LIMIT 1").toArray().length > 0;
  const order = merged ? [...rows].sort((a, b) => Number(old(b.key)) - Number(old(a.key))) : rows;
  for (const r of order) {
    const x = saysWho(r.key) ? toNames(r.key, r.value, names) : r;
    out[x.key] = x.value;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** The name a person goes by, for whoever compares names; the same words when nobody is meant, or it could be two. */
export function calledNow(sql: SqlStorage, turnId: number | null = null): (said: string) => string {
  if (!keptById(sql)) return (said) => said;
  const desk = new Desk(sql, turnId);
  return (said) => desk.look(said)?.name ?? said;
}

/** For a relation. `doubt`: it may be of two people. */
export function personFor(sql: SqlStorage, said: string, turnId: number | null, create: boolean): { id?: string; doubt?: boolean } {
  const desk = new Desk(sql, turnId);
  if (desk.look(said) === null) return { doubt: true };
  return { id: desk.name(said, create) };
}
export const nameNow = (sql: SqlStorage) => {
  const names = namesOf(sql, everybody(sql)).name;
  return (id: string, otherwise: string) => names.get(id) ?? otherwise;
};

/**
 * A card says who somebody is: its name is theirs, and so are the other names on it that are nobody else's. `before`: the
 * name the card had. A secret card teaches only an alias: the name everybody reads must not give it away.
 */
export function learnCard(sql: SqlStorage, before: string | undefined, card: { nome: string; alias: string[]; visibilita: "party" | "gm" }, turnId: number | null) {
  if (!keptById(sql)) return;
  const desk = new Desk(sql, turnId);
  const was = before === undefined ? undefined : desk.look(before);
  const is = desk.look(card.nome);
  if (was && is === undefined && was.kind === "npc" && howNamed(card.nome).own) {
    learnName(sql, was.id, card.nome, turnId, { main: card.visibilita === "party" && !described(card.nome) });
  } else if (is === undefined || card.visibilita === "party") desk.name(card.nome, true);
  const again = new Desk(sql, turnId);
  const id = (again.look(card.nome) ?? was)?.id;
  if (!id) return;
  for (const a of card.alias) if (howNamed(a).own && again.look(a) === undefined) learnName(sql, id, a, turnId);
}

// ======================= undo, and two who are one =======================

/** After the rows have gone back: who was born in this turn goes, unless something written later still speaks of them. */
export function undoTurnPeople(sql: SqlStorage, turnId: number) {
  const born = sql.exec<{ id: string }>("SELECT id FROM people WHERE turn_id = ?", turnId).toArray();
  if (born.length) {
    const kept = JSON.stringify([
      sql.exec("SELECT key, value_json FROM world_state").toArray().map((r) => [r.key, JSON.parse(String(r.value_json))]),
      sql.exec("SELECT from_key, to_key FROM relations").toArray(),
    ]);
    for (const { id } of born) {
      if (!new RegExp(`(?<![A-Za-z0-9_])${id}(?![A-Za-z0-9_])`).test(kept)) continue;
      sql.exec("UPDATE people SET turn_id = NULL WHERE id = ?", id);
      sql.exec("UPDATE people_names SET turn_id = NULL WHERE person_id = ? AND turn_id = ?", id, turnId);
    }
  }
  undoPeople(sql, turnId);
}

/** Two entries that become one: the items of both, the agenda that has one, otherwise what is there already. */
export function together(group: string, kept: unknown, other: unknown): unknown {
  if (kept === undefined || kept === null) return other;
  if (group === "oggetti" && Array.isArray(kept) && Array.isArray(other)) {
    const has = new Set(kept.map((x) => (isObject(x) ? slugOf(String(x.nome)) : "")));
    return [...kept, ...other.filter((x) => isObject(x) && !has.has(slugOf(String(x.nome))))];
  }
  if (group === "piani_png" && isObject(kept) && isObject(other) && !kept.agenda && other.agenda) return { ...other, nome: kept.nome };
  return kept;
}

/** The admin says that two are one (`from` is `into`). `put` writes a row as it is, with its history. */
export function joinPeople(sql: SqlStorage, from: string, into: string, put: (key: string, value: unknown) => void) {
  const [a, b] = [currentId(sql, from), currentId(sql, into)];
  if (a === b) throw new Error("bad_request: sono già la stessa persona");
  mergePeople(sql, a, b, null);
  const rows = new Map(sql.exec<{ key: string; value_json: string }>("SELECT key, value_json FROM world_state").toArray().map((r) => [r.key, JSON.parse(r.value_json) as unknown]));
  for (const group of Object.keys(KEYED)) {
    const mine = rows.get(`${group}.${a}`);
    if (mine === undefined) continue;
    const field = KEYED[group];
    const next = together(group, rows.get(`${group}.${b}`), mine);
    put(`${group}.${b}`, field && isObject(next) && field in next ? { ...next, [field]: b } : next);
    put(`${group}.${a}`, null);
  }
}
