// The story of a Pokérole match, kept by the id of each person (docs/AVANZAMENTO.md, "ID stabili per le persone", phase 6).
// story.ts writes and reads everything through one door: names become ids there, and names again. A trainer is never
// written here by id: who plays has one already, everywhere it matters. The trials of a gym stay under its leader as the
// scenario writes them: they are of the gym, not of somebody met.

import { Desk, keptById } from "../../match/ids";
import { currentId, howNamed, learnName, loadPeople, peopleVersion, whoIs, type Person } from "../../match/registry";
import { mainName } from "../../match/stakes";
import { voicesOf } from "./banter";
import { isOther, otherId, otherOwner, ownerKey } from "./others";

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** "Orsola, la guardiana": who it is, and what is said of them beside the name, which stays as it is. */
export const headOf = (said: string) => said.split(/[,(]/)[0]!.trim();
/** The one person a name is of; undefined for more than one ("Orsola e Mirta"). */
export function onePerson(said: string): string | undefined {
  const head = headOf(said);
  const all = voicesOf(head);
  return head && !(all.length > 1 && all.every((x) => /^\p{Lu}/u.test(x))) ? head : undefined;
}

/** Kept by the name of whoever it is. */
const BY_NAME = ["faces", "faced", "steadfast"];
const WHO = [...BY_NAME, "memory", "shown", "scene", "purposes", "stances", "active", "staged", "sides", "encounters", "map", "agendas"];

/** `create`: somebody not known yet is a new person. `owner`: whose Pokémon an "altri:" is, by the slug in it. */
export interface StoryFinder { name: (said: string, create: boolean) => string | undefined; owner: (slug: string) => string | undefined }

/** Whose slug it is, if only one can have it: "ragazzo" is of nobody in particular. */
export function ownerIn(people: { id: string; kind: string; name: string; aliases: string[] }[], slug: string): string | undefined {
  const has = (n: string) => ownerKey(mainName(n)) === slug && howNamed(mainName(n)).own;
  const npcs = people.filter((p) => p.kind === "npc");
  for (const some of [npcs.filter((p) => has(p.name)), npcs.filter((p) => p.aliases.some(has))]) if (some.length) return some.length === 1 ? some[0]!.id : undefined;
  return undefined;
}

/** Two entries of one person. `join`: the admin has said that two are one, and `b` is what the other had. */
function together(key: string, a: unknown, b: unknown, join: boolean): unknown {
  if (key === "faced" && isObject(a) && isObject(b)) return { ...(join ? a : b), fights: Number(a.fights ?? 0) + Number(b.fights ?? 0), lost: Number(a.lost ?? 0) + Number(b.lost ?? 0) };
  // The face the players have already seen stays.
  if (key === "faces") return a;
  if (!join) return b;
  return key === "memory" && typeof a === "string" && typeof b === "string" && !a.includes(b) ? `${a} ${b}` : a;
}

/** The name inside each agenda; its key stays. */
const eachName = (v: Obj, name: (said: string) => string): Obj => Object.fromEntries(Object.entries(v).map(([k, p]) => [k, isObject(p) && typeof p.nome === "string" ? { ...p, nome: name(p.nome) } : p]));

const REF = /^npc_\d+(?![A-Za-z0-9_])/;

// ======================= writing =======================

export function storyToIds(key: string, value: unknown, f: StoryFinder): unknown {
  const to = (said: string, create: boolean) => {
    const head = onePerson(said);
    const id = head === undefined ? undefined : f.name(head, create);
    return id === undefined ? said : id + said.trimStart().slice(head!.length);
  };
  const keyed = (v: Obj): Obj => {
    const out = new Map<string, { key: string; value: unknown }>();
    for (const [said, x] of Object.entries(v)) {
      const k = to(said, true);
      const who = REF.exec(k)?.[0] ?? k;
      const there = out.get(who);
      out.set(who, there ? { key: there.key === who ? k : there.key, value: together(key, there.value, x, false) } : { key: k, value: x });
    }
    return Object.fromEntries([...out.values()].map((x) => [x.key, x.value]));
  };
  // Among those present there may be a Pokémon, or a crowd: only who is somebody already.
  const scene = (v: unknown) => (isObject(v) && Array.isArray(v.presenti) ? { ...v, presenti: [...new Set(v.presenti.map((x: unknown) => (typeof x === "string" ? to(x, false) : x)))] } : v);
  const stage = (v: unknown) => list(v).map((p) => (isObject(p) && typeof p.name === "string" && (p.kind === "persona" || p.kind === undefined) ? { ...p, name: to(p.name, p.kind === "persona") } : p));
  const other = (id: string) => {
    const owner = isOther(id) && otherOwner(id) ? f.owner(otherOwner(id)) : undefined;
    return owner ? id.replace(otherOwner(id), () => owner) : id;
  };
  const active = (v: unknown) => list(v).map((a) => (isObject(a) && typeof a.pokemon === "string" ? { ...a, pokemon: other(a.pokemon) } : a));

  if (BY_NAME.includes(key) && isObject(value)) return keyed(value);
  if (key === "memory" && isObject(value) && isObject(value.people)) return { ...value, people: keyed(value.people) };
  if (key === "scene") return scene(value);
  // A creature may have a way of its own too: only who is somebody already.
  if (key === "stances") return list(value).map((p) => (isObject(p) && typeof p.name === "string" ? { ...p, name: to(p.name, false) } : p));
  if (key === "purposes" || key === "staged") return stage(value);
  if (key === "active") return active(value);
  if (key === "shown" && isObject(value)) return Object.fromEntries(Object.entries(value).map(([id, x]) => [other(id), x]));
  if (key === "sides") return list(value).map((s) => (isObject(s) ? { ...s, scene: scene(s.scene), purposes: stage(s.purposes), active: active(s.active) } : s));
  if (key === "encounters") return list(value).map((e) => (isObject(e) && typeof e.opponent === "string" ? { ...e, opponent: to(e.opponent, true) } : e));
  if (key === "map" && isObject(value)) return { ...value, areas: list(value.areas).map((a) => (isObject(a) && Array.isArray(a.people) ? { ...a, people: [...new Set(a.people.map((x: unknown) => (typeof x === "string" ? to(x, false) : x)))] } : a)) };
  // A group or a creature may have a plan too: only who is somebody already.
  if (key === "agendas" && isObject(value)) return eachName(value, (n) => to(n, false));
  return value;
}

// ======================= reading =======================

/** How somebody is called now; `now`: under which id, when they were found to be somebody else. */
type Names = Map<string, { name: string; now: string }>;

function storyToNames(key: string, value: unknown, names: Names): unknown {
  const back = (said: string) => said.replace(REF, (id) => names.get(id)?.name ?? "persona sconosciuta");
  const keyed = (v: Obj): Obj => {
    const out = new Map<string, { who: string; value: unknown }>();
    const now = (k: string) => { const id = REF.exec(k)?.[0]; return id === undefined ? k : names.get(id)?.now ?? id; };
    // What is under the id they have now comes first, but each one keeps its place.
    const first = new Set(Object.keys(v).filter((k) => REF.exec(k)?.[0] === now(k)).map(now));
    const old = (k: string) => first.has(now(k)) && REF.exec(k)?.[0] !== now(k);
    for (const [k, x] of [...Object.entries(v).filter(([k]) => !old(k)), ...Object.entries(v).filter(([k]) => old(k))]) {
      const there = [...out].find(([, o]) => o.who === now(k) && REF.test(k));
      if (there) {
        there[1].value = together(key, there[1].value, x, true);
        continue;
      }
      let name = back(k);
      for (let i = 2; out.has(name); i++) name = `${back(k)} (${i})`;
      out.set(name, { who: now(k), value: x });
    }
    return Object.fromEntries([...out].map(([k, o]) => [k, o.value]));
  };
  const all = (v: unknown) => [...new Set(list(v).map((x) => (typeof x === "string" ? back(x) : x)))];
  const scene = (v: unknown) => (isObject(v) && Array.isArray(v.presenti) ? { ...v, presenti: all(v.presenti) } : v);
  const stage = (v: unknown) => list(v).map((p) => (isObject(p) && typeof p.name === "string" ? { ...p, name: back(p.name) } : p));
  const other = (id: string) => {
    const who = isOther(id) ? names.get(otherOwner(id)) : undefined;
    return who ? otherId(mainName(who.name), id.slice(id.indexOf("/") + 1)) : id;
  };
  const active = (v: unknown) => list(v).map((a) => (isObject(a) && typeof a.pokemon === "string" ? { ...a, pokemon: other(a.pokemon) } : a));

  if (BY_NAME.includes(key) && isObject(value)) return keyed(value);
  if (key === "memory" && isObject(value) && isObject(value.people)) return { ...value, people: keyed(value.people) };
  if (key === "scene") return scene(value);
  if (key === "purposes" || key === "staged" || key === "stances") return stage(value);
  if (key === "active") return active(value);
  if (key === "shown" && isObject(value)) {
    const out: Obj = {};
    for (const [id, x] of Object.entries(value)) { const k = other(id); out[k] = k in out ? [...new Set([...list(out[k]), ...list(x)])] : x; }
    return out;
  }
  if (key === "sides") return list(value).map((s) => (isObject(s) ? { ...s, scene: scene(s.scene), purposes: stage(s.purposes), active: active(s.active) } : s));
  if (key === "encounters") return list(value).map((e) => (isObject(e) && typeof e.opponent === "string" ? { ...e, opponent: back(e.opponent) } : e));
  if (key === "map" && isObject(value)) return { ...value, areas: list(value.areas).map((a) => (isObject(a) && Array.isArray(a.people) ? { ...a, people: all(a.people) } : a)) };
  if (key === "agendas" && isObject(value)) return eachName(value, back);
  return value;
}

/** The page asks every few seconds: who there is, is read again only when it has changed. */
const cache = new WeakMap<SqlStorage, { version: string; people: Person[]; names: Names }>();
function now(sql: SqlStorage): { people: Person[]; names: Names } {
  const version = peopleVersion(sql);
  const has = cache.get(sql);
  if (version !== null && has?.version === version) return has;
  const names: Names = new Map();
  const people = loadPeople(sql);
  for (const p of people) if (p.kind === "npc") names.set(p.id, { name: p.name, now: p.id });
  for (const { id } of sql.exec<{ id: string }>("SELECT from_id AS id FROM people_merges").toArray()) {
    const into = currentId(sql, id);
    const name = names.get(into)?.name;
    if (name !== undefined) names.set(id, { name, now: into });
  }
  if (version !== null) cache.set(sql, { version, people, names });
  return { people, names };
}

// ======================= the door =======================

/** A value of the story as everybody reads it. */
export function readStory(sql: SqlStorage, key: string, text: string): unknown {
  const value: unknown = JSON.parse(text);
  return WHO.includes(key) && text.includes("npc_") && keptById(sql) ? storyToNames(key, value, now(sql).names) : value;
}

/** A value of the story as it is kept. */
export function keptStory(sql: SqlStorage, key: string, value: unknown, turnId: number | null): unknown {
  if (!WHO.includes(key) || !keptById(sql)) return value;
  const desk = new Desk(sql, turnId);
  const team = new Set(sql.exec<{ name: string | null; species: string | null }>("SELECT json_extract(data_json, '$.nickname') AS name, json_extract(data_json, '$.species') AS species FROM pk_pokemon").toArray().flatMap((r) => [r.name, r.species]).filter(Boolean).map((x) => x!.toLowerCase()));
  return storyToIds(key, value, {
    name: (said, create) => {
      if (team.has(said.toLowerCase())) return undefined;
      const id = desk.name(said, create);
      return desk.people.find((p) => p.id === id)?.kind === "npc" ? id : undefined;
    },
    owner: (slug) => ownerIn(desk.people, slug),
  });
}

/** The name somebody goes by, for who looks for them with the name a plan has written. */
export function storyName(sql: SqlStorage, said: string): string {
  if (onePerson(said) !== said.trim() || !keptById(sql)) return said;
  const { people } = now(sql);
  const m = whoIs(people, said);
  return m.is === "known" ? people.find((p) => p.id === m.id)!.name : said;
}

const whole = (s: string) => howNamed(headOf(s)).whole;
/**
 * The players have learned the name of somebody who was called `was`: from now on everything says `name`. Returns the name
 * they go by after this turn, null when nothing is known of the two being one. `told`: the telling, which must have said the new name: before that nobody may read it.
 * Two who are both known already stay two: only the admin joins people.
 */
export function revealName(sql: SqlStorage, was: string, name: string, told: string, turnId: number | null, story: { here: string[]; rename: (to: (said: string) => string | undefined) => void }): string | null {
  const [from, to] = [onePerson(was), onePerson(name)];
  if (!keptById(sql) || !from || !to || whole(from) === whole(to)) return null;
  const desk = new Desk(sql, turnId);
  const who = desk.look(from);
  const other = desk.look(to);
  // Said of anybody ("la guardia") they have no id yet: it is the one who is here.
  const nameless = !howNamed(from).own && who === undefined && story.here.some((n) => whole(n) === whole(from));
  if (!nameless && who?.kind !== "npc") return null;
  if (other === null || (other && other.id !== who?.id)) return null;
  const last = to.toLowerCase().split(/\s+/).at(-1)!;
  const said = (told.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ([] as string[])).includes(last.match(/[\p{L}\p{N}]+$/u)?.[0] ?? last);
  if (!said || howNamed(to).described || !howNamed(to).own) return who?.name ?? from;
  if (who) learnName(sql, who.id, to, turnId, { main: true });
  else {
    desk.name(to, true);
    story.rename((x) => (whole(x) === whole(from) ? to : undefined));
  }
  return name;
}
/** The keys of the story where somebody may be written. */
export const WHERE = WHO;
