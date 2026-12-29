// Who is who, in both games (Riccardo, 29/12/2026: "usare ID unici anche per i PNG"). The server keeps a person by id;
// the model reads and writes names, and never sees an id: it copies random codes wrong. This is the one place where a
// name becomes an id and an id becomes a name. In doubt two people stay two: joining them later is easier than parting them.

import { getMeta, setMeta } from "../db/migrate";

/** character: a player's character, a party NPC or a trainer, with the id it has already. npc: anybody else. */
export type PersonKind = "character" | "npc";
/** `aliases`: every other name they have had. For the server alone: an alias may give away who somebody really is. */
export interface Person { id: string; kind: PersonKind; name: string; aliases: string[] }

/**
 * ambiguous: it may be any of these, and nobody guesses. bad_id: written like an id, but it is nobody's: never a new person.
 */
export type Match = { is: "known"; id: string } | { is: "ambiguous"; ids: string[] } | { is: "unknown" } | { is: "bad_id" };

// ======================= names =======================

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const QUOTED = /[“"«]([^”"»]+)[”"»]/gu;

const ARTICLES = new Set(["il", "lo", "la", "l", "i", "gli", "le", "un", "uno", "una"]);
const LINKS = new Set(["di", "del", "dello", "della", "dell", "dei", "degli", "delle", "da", "dal", "dalla", "con", "in", "e"]);
const TITLES = new Set(["dott", "dottor", "dottore", "dottoressa", "dr", "doctor", "prof", "professor", "professore", "professoressa", "signor", "signore", "signora", "signorina", "sig", "mister", "mr", "mrs", "miss", "padre", "suor", "don", "capitano", "ispettore", "sergente"]);
/** What anybody may be called: it says nothing of who they are. */
const ANYONE = new Set(["uomo", "donna", "ragazzo", "ragazza", "bambino", "bambina", "vecchio", "vecchia", "anziano", "anziana", "giovane", "tizio", "tizia", "persona", "figura", "sconosciuto", "sconosciuta", "cultista", "guardia", "agente", "poliziotto", "cameriere", "cameriera", "barista", "marinaio", "medico", "infermiera", "allenatore", "allenatrice", "avversario", "nemico", "png"]);
/** What somebody does: with a "di" or a "del" after it, it is not a name ("Tassista di Borgo Nero"). */
const TRADES = new Set(["autista", "tassista", "bibliotecario", "bibliotecaria", "bigliettaio", "bottegaio", "bottegaia", "custode", "direttore", "direttrice", "fabbro", "fattorino", "giornalista", "guardiano", "guardiana", "impiegato", "impiegata", "infermiere", "inserviente", "negoziante", "oste", "ostessa", "paziente", "pescatore", "portiere", "postino", "postina", "redattore", "segretario", "segretaria", "sorvegliante", "testimone", "venditore", "venditrice", "visitatore", "visitatrice"]);
/** Small words that are part of a surname. */
const PARTICLES = new Set(["de", "du", "van", "von", "der", "den", "la", "y"]);
const isNumber = (w: string) => /^\p{N}+$/u.test(w);

/** As written, capitals and all, without what is in quotes or brackets or after a comma. */
const plainWords = (name: string) => name.replace(QUOTED, " ").replace(/\([^)]*\)?/g, " ").split(",")[0]!.match(/[\p{L}\p{N}]+/gu) ?? [];

/** One way of being called, taken apart. */
interface Called { whole: string; bare: string; nicknames: string[]; words: string[]; numbers: string; /** Says who they are, not only what. */ own: boolean; linked: boolean; /** Not a name but how they look or what they do: "Pescatore con la barba rossa". */ described: boolean }
function takeApart(name: string): Called {
  const whole = words(name).filter((w) => !ARTICLES.has(w));
  // "Orsola, la guardiana", "Bruno Neri (il fabbro)": what comes after is about them, it is not their name.
  const short = words(name.replace(QUOTED, " ").replace(/\([^)]*\)?/g, " ").split(",")[0]!);
  const kept = short.filter((w) => !ARTICLES.has(w) && !TITLES.has(w));
  const main = kept.filter((w) => !LINKS.has(w));
  return {
    whole: whole.join(" "), bare: kept.join(" "),
    nicknames: [...name.matchAll(QUOTED)].map((m) => words(m[1]!).filter((w) => !ARTICLES.has(w)).join(" ")).filter(Boolean),
    words: main, numbers: main.filter(isNumber).join(" "),
    own: (main.length ? main : whole).some((w) => !ANYONE.has(w) && !TITLES.has(w) && !LINKS.has(w) && !isNumber(w)),
    linked: short.some((w) => LINKS.has(w)),
    described: plainWords(name).some((w) => /^\p{Ll}/u.test(w) && ![LINKS, ARTICLES, TITLES, PARTICLES].some((s) => s.has(fold(w))))
      || (short.some((w) => LINKS.has(w)) && (ANYONE.has(main[0] ?? "") || TRADES.has(main[0] ?? ""))),
  };
}

/** For who has to put many names in order (conversion.ts): the fuller first, and those that anybody may have apart. */
export const howNamed = (name: string): { whole: string; words: number; own: boolean; described: boolean } => {
  const c = takeApart(name);
  return { whole: c.whole, words: c.words.length, own: c.own, described: c.described };
};

/** Every word of `a` in `b`. "Moglie di Bruno Neri" is not Bruno Neri: with a "di" the first word counts too. */
const inside = (a: Called, b: Called) => a.words.length > 0 && a.words.every((w) => b.words.includes(w)) && (!b.linked || a.words.includes(b.words[0]!));

type Test = (said: Called, known: Called) => boolean;
const SURE: Test[] = [
  (s, k) => !!s.whole && s.whole === k.whole,
  (s, k) => (!!s.bare && s.bare === k.bare) || (!!s.whole && k.nicknames.includes(s.whole)) || s.nicknames.some((n) => n === k.whole),
  // First name and surname: a second name is not always written.
  (s, k) => !s.linked && !k.linked && s.words.length > 1 && k.words.length > 1 && s.words[0] === k.words[0] && s.words.at(-1) === k.words.at(-1),
];

/** Two full names that cannot be of the same one: "Elio Conti" and "Carla Conti" share a surname, not a person. */
export function apart(a: string, b: string): boolean {
  const [x, y] = [takeApart(a), takeApart(b)];
  const full = (c: Called) => c.own && !c.described && !c.linked && c.words.length > 1;
  return full(x) && full(y) && !SURE.some((test) => test(x, y) || test(y, x)) && !inside(x, y) && !inside(y, x);
}

/** newId() of auth.ts, or one of ours. "Massimiliano" has twelve letters too: a capital or a digit inside tells them apart. */
const looksLikeId = (s: string) => /^npc_\d+$/i.test(s) || (/^[A-Za-z0-9_-]{12}$/.test(s) && /[A-Z0-9_]/.test(s.slice(1)) && !/^\p{Lu}[\p{Ll}]+(?:-\p{Lu}\p{Ll}+)+$/u.test(s) && !/^\p{Lu}+$/u.test(s));

/** Who is meant. `scene`: the ids of those who are there; it settles a doubt, and lets a generic name be somebody. */
export function whoIs(people: Person[], said: string, scene: string[] = []): Match {
  const text = said.trim();
  const byId = people.find((p) => p.id === text);
  if (byId) return { is: "known", id: byId.id };
  const m = byName(people, text, scene);
  // Only when it is nobody's name: "MacAllistair", once known, is a name.
  return m.is === "unknown" && looksLikeId(text) ? { is: "bad_id" } : m;
}

function byName(people: Person[], text: string, scene: string[]): Match {
  const s = takeApart(text);
  if (!s.whole) return { is: "unknown" };
  const known = people.map((p) => ({ id: p.id, here: scene.includes(p.id), names: [p.name, ...p.aliases].map(takeApart)
    // A player may write their own name all in small letters: a character always has a name.
    .map((n) => (p.kind === "character" ? { ...n, described: false } : n)) }));
  const settle = (hits: typeof known): Match | null => {
    if (!hits.length) return null;
    const near = hits.filter((h) => h.here);
    const one = hits.length === 1 ? hits[0] : near.length === 1 ? near[0] : undefined;
    return one ? { is: "known", id: one.id } : { is: "ambiguous", ids: (near.length ? near : hits).map((h) => h.id) };
  };
  // "Un uomo" of ten turns ago is not this one: a name that anybody has counts only for who is here.
  const among = s.own ? known : known.filter((k) => k.here);
  for (const [i, test] of SURE.entries()) {
    // A description holds only whole: "Pescatore con la barba rossa (il fratello)" is not the one on the pier.
    const m = settle(among.filter((k) => k.names.some((n) => (i === 0 || !n.described) && test(s, n))));
    if (m) return m;
  }
  const part = among.filter((k) => k.names.some((n) => inside(s, n)));
  // "Il cultista", with "Cultista 1" here: it may be them, or another one.
  if (!s.own) return part.length ? { is: "ambiguous", ids: part.map((k) => k.id) } : { is: "unknown" };
  const m = settle(part.filter((k) => k.names.some((n) => !n.described && inside(s, n))));
  if (m) return m;
  // Said in more words than they are known by: "Bruno Neri" may be the "Neri" who is here, not one met long ago.
  return settle(among.filter((k) => k.here && k.names.some((n) => n.own && !n.described && n.numbers === s.numbers && inside(n, s))))
    // "La donna con lo scialle", with "Donna con lo scialle verde" here: it may be them, or another one.
    ?? (part.some((k) => k.here) ? { is: "ambiguous", ids: part.filter((k) => k.here).map((k) => k.id) } : { is: "unknown" });
}

// ======================= what goes to the model =======================

const TOKEN = /[A-Za-z0-9_-]+/g;
/** The ids of people left in a text for the model: there must be none. */
export function idsIn(text: string, people: { id: string }[]): string[] {
  const ids = new Set(people.map((p) => p.id));
  return [...new Set((text.match(TOKEN) ?? []).filter((t) => ids.has(t)))];
}
/** The last barrier: an id that has got through becomes the name. */
export function withoutIds(text: string, people: { id: string; name: string }[]): string {
  const names = new Map(people.map((p) => [p.id, p.name]));
  return text.replace(TOKEN, (t) => names.get(t) ?? t);
}

/** World keys kept by character id: `condizioni.<id>`. The model reads and writes `condizioni.ada_ferri`. */
const BY_ID = new Set(["attacchi", "colpi_subiti", "condizioni", "contrattacco", "cura", "ferita_grave", "incantesimi_noti", "incantesimo", "prova_cos", "punti_magia", "rinuncia_attacco"]);
/** World values with ids inside: the fight, the chase, who is at something long and who has been asked about it. */
const WITH_IDS = new Set(["combattimento.stato", "inseguimento.stato", "attivita_in_sospeso"]);
const BUSY = "impegni";

export const isIdGroup = (group: string) => BY_ID.has(group);

type Named = { id: string; name: string };
/** How each one is written in a key; two with the same name are told apart by a number. */
function keysOf(cast: Named[]): Map<string, string> {
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const c of cast) {
    const base = words(c.name).join("_").replace(/[^a-z0-9_]/g, "") || "personaggio";
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
    taken.add(key);
    out.set(c.id, key);
  }
  return out;
}
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const nameIn = (o: Record<string, unknown>) => (typeof o.nome === "string" ? o.nome : typeof o.name === "string" ? o.name : undefined);

/** The world as a model may read it: the same, with names where there were ids. */
export function worldForModel(world: Record<string, unknown>, cast: Named[]): Record<string, unknown> {
  const names = new Map(cast.map((c) => [c.id, c.name]));
  const keys = keysOf(cast);
  const plain = (v: unknown): unknown => {
    if (typeof v === "string") return names.get(v) ?? v;
    if (Array.isArray(v)) return v.map(plain);
    if (!isObject(v)) return v;
    // Beside a name the id says nothing more.
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => !(k === "id" && typeof x === "string" && names.has(x) && nameIn(v))).map(([k, x]) => [names.get(k) ?? k, plain(x)]));
  };
  return Object.fromEntries(Object.entries(world).map(([k, v]) => {
    const [group, ...rest] = k.split(".");
    const key = BY_ID.has(group!) ? keys.get(rest.join(".")) : undefined;
    return [key ? `${group}.${key}` : k, plain(v)];
  }));
}

/** What a model wrote of the world, back to ids. An id is taken too (turns of before). Throws when nobody is meant. */
export function worldFromModel(key: string, value: unknown, cast: Named[]): { key: string; value: unknown } {
  const find = (said: string): string | undefined => {
    const m = whoIs(cast.map((c) => ({ ...c, kind: "character" as const, aliases: [] })), said);
    return m.is === "known" ? m.id : undefined;
  };
  const [group, ...rest] = key.split(".");
  if (BY_ID.has(group!) && rest.length) {
    const said = rest.join(".");
    const id = cast.find((c) => c.id === said)?.id ?? [...keysOf(cast)].find(([, k]) => k === fold(said))?.[0] ?? find(said.replace(/_/g, " "));
    if (!id) throw new Error(`personaggio non trovato: ${said.replace(/_/g, " ")}`);
    return { key: `${group}.${id}`, value };
  }
  if (key === BUSY && isObject(value)) return { key, value: Object.fromEntries(Object.entries(value).map(([k, v]) => [find(k) ?? k, v])) };
  if (!WITH_IDS.has(key)) return { key, value };
  const back = (v: unknown, field = ""): unknown => {
    if (typeof v === "string") return field === "id" || field === "others" ? find(v) ?? v : v;
    if (Array.isArray(v)) return v.map((x) => back(x, field));
    if (!isObject(v)) return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x, k)]));
    const name = nameIn(out);
    const id = name && out.id === undefined && out.tipo !== "nemico" ? find(name) : undefined;
    return id ? { ...out, id } : out;
  };
  return { key, value: back(value) };
}

// ======================= kept in the match =======================

const now = () => new Date().toISOString();

const mergesOf = (sql: SqlStorage) => new Map(sql.exec<{ from_id: string; into_id: string }>("SELECT from_id, into_id FROM people_merges").toArray().map((r) => [r.from_id, r.into_id]));
/** Where an id leads now: somebody found to be somebody else goes under one id. */
function follow(merges: Map<string, string>, id: string): string {
  let at = id;
  // A ring cannot be made (mergePeople); the count is there so that nothing ever hangs on it.
  for (let n = 0; n <= merges.size && merges.has(at); n++) at = merges.get(at)!;
  return at;
}
export const currentId = (sql: SqlStorage, id: string): string => follow(mergesOf(sql), id);

export function loadPeople(sql: SqlStorage): Person[] {
  const merges = mergesOf(sql);
  const rows = sql.exec<{ id: string; kind: PersonKind }>("SELECT id, kind FROM people ORDER BY rowid").toArray();
  const names = sql.exec<{ person_id: string; name: string; main: number }>("SELECT person_id, name, main FROM people_names ORDER BY id").toArray();
  return rows.filter((r) => !merges.has(r.id)).flatMap((r): Person[] => {
    const own = names.filter((n) => n.person_id === r.id);
    const name = (own.filter((n) => n.main).at(-1) ?? own.at(-1))?.name;
    if (!name) return [];
    const all = [...own, ...names.filter((n) => n.person_id !== r.id && follow(merges, n.person_id) === r.id)];
    return [{ id: r.id, kind: r.kind, name, aliases: [...new Set(all.map((n) => n.name))].filter((n) => n !== name) }];
  });
}

const VERSION = "people_version";
/** Another one at every change: who keeps names in memory knows when to read them again, also after a write that was called off. */
export const peopleVersion = (sql: SqlStorage) => getMeta(sql, VERSION);
export const peopleChanged = (sql: SqlStorage) => setMeta(sql, VERSION, crypto.randomUUID());

const write = (sql: SqlStorage, id: string, name: string, main: boolean, turnId: number | null) => {
  peopleChanged(sql);
  sql.exec("INSERT INTO people_names (person_id, name, main, turn_id, created_at) VALUES (?, ?, ?, ?, ?)", id, name, main ? 1 : 0, turnId, now());
};

/** A character keeps its id, and is written once: again with another name (a corrected sheet), the old one stays as an alias. */
export function addCharacter(sql: SqlStorage, id: string, name: string, turnId: number | null = null) {
  sql.exec("INSERT OR IGNORE INTO people (id, kind, turn_id, created_at) VALUES (?, 'character', ?, ?)", id, turnId, now());
  learnName(sql, id, name, turnId, { main: true });
}

/** Always somebody new. A number is never used twice, not even after an undo: what is left of the old one must not become theirs. */
export function addNpc(sql: SqlStorage, name: string, turnId: number | null): string {
  if (!name.trim()) throw new Error("bad_request: una persona senza nome");
  const n = Number(getMeta(sql, "people_next") ?? "1");
  setMeta(sql, "people_next", String(n + 1));
  const id = `npc_${n}`;
  sql.exec("INSERT INTO people (id, kind, turn_id, created_at) VALUES (?, 'npc', ?, ?)", id, turnId, now());
  write(sql, id, name.trim(), true, turnId);
  return id;
}

/** `main`: what they are called from now on ("Uomo incappucciato" is Bruno Neri); what they were called stays as an alias. */
export function learnName(sql: SqlStorage, id: string, name: string, turnId: number | null, o: { main?: boolean } = {}) {
  const at = currentId(sql, id);
  if (!sql.exec("SELECT 1 FROM people WHERE id = ?", at).toArray().length) throw new Error(`bad_request: persona sconosciuta: ${id}`);
  const text = name.trim();
  const p = loadPeople(sql).find((x) => x.id === at);
  if (!text || p?.name === text || (!o.main && p?.aliases.includes(text))) return;
  write(sql, at, text, !!o.main, turnId);
}

/** Two who turn out to be one. The names go together; what is kept under `from` is for the caller to move, in the same turn. */
export function mergePeople(sql: SqlStorage, from: string, into: string, turnId: number | null) {
  const [a, b] = [currentId(sql, from), currentId(sql, into)];
  if (a === b) return;
  const kind = (id: string) => sql.exec<{ kind: PersonKind }>("SELECT kind FROM people WHERE id = ?", id).toArray()[0]?.kind;
  if (!kind(a) || !kind(b)) throw new Error("bad_request: persona sconosciuta");
  if (kind(a) === "character") throw new Error("bad_request: un personaggio non può diventare un'altra persona");
  sql.exec("INSERT INTO people_merges (from_id, into_id, turn_id, created_at) VALUES (?, ?, ?, ?)", a, b, turnId, now());
  peopleChanged(sql);
}

/**
 * The id of who is named, somebody new included. `doubt`: nothing is written, and it says why, for the planner to
 * correct itself or for the admin to read.
 */
export function identify(sql: SqlStorage, said: string, turnId: number | null, scene: string[] = []): { id: string } | { doubt: string } {
  const people = loadPeople(sql);
  // Who asks may still hold an id from before two were found to be one.
  const m = whoIs(people, currentId(sql, said.trim()), scene.map((id) => currentId(sql, id)));
  if (m.is === "known") return { id: m.id };
  if (m.is === "bad_id") return { doubt: `«${said}» non è il nome di nessuno: scrivi il nome` };
  if (m.is === "ambiguous") return { doubt: `«${said}» può essere ${m.ids.map((id) => people.find((p) => p.id === id)!.name).join(" o ")}: scrivi il nome intero` };
  return said.trim() ? { id: addNpc(sql, said, turnId) } : { doubt: "manca il nome" };
}

/** Undo: what this turn had taught goes. Turns are undone from the last one, so nobody later depends on it. */
export function undoPeople(sql: SqlStorage, turnId: number) {
  sql.exec("DELETE FROM people_merges WHERE turn_id = ?", turnId);
  sql.exec("DELETE FROM people_names WHERE turn_id = ? OR person_id IN (SELECT id FROM people WHERE turn_id = ?)", turnId, turnId);
  sql.exec("DELETE FROM people WHERE turn_id = ?", turnId);
  peopleChanged(sql);
}
