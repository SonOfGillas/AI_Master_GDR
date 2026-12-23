import { z } from "zod";

// The well-known people of this world (docs/PIANO_POKEROLE.md, 12) and the sprites of whoever has a face at the
// table. Like the species they are game data, loaded into the game and never kept in the repository. They belong to
// the setting, not to the plot: each turn the Master is told who could be around here, and may well use nobody.

const Line = (n: number) => z.string().trim().max(n);
export const PersonSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,80}$/), name: Line(80).min(1),
  /** Where they come from: G games, S series, F films. */
  from: z.string().regex(/^[GSF]{1,3}$/),
  /** null: they travel, and may be met anywhere. */
  region: Line(40).nullable(),
  places: Line(200), role: Line(200), team: z.array(z.string().max(80)).max(6), nature: Line(240), voice: Line(200), lore: Line(500),
  /** What the players do not know. */
  secret: Line(400).nullable(),
  when: Line(200), sprite: z.string().max(60).nullable(),
}).strict();
export type Person = z.infer<typeof PersonSchema>;

export const SpriteSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,60}$/), label: Line(80).min(1),
  /** Who drew it, to be said wherever it is shown. */
  artist: Line(80).nullable(),
  /** The trades it stands for: whoever has no name of their own gets the one of what they do. */
  words: z.array(Line(60)).max(12), sex: z.enum(["m", "f", "x"]).nullable(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
export type Sprite = z.infer<typeof SpriteSchema>;

/** What the page needs to show one. */
export interface Face { key: string; artist: string | null }

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (t: string) => new Set(fold(t).split(/[^a-z0-9]+/).filter((x) => x.length > 3 && !DULL.has(x)));
const DULL = new Set(["dove", "della", "delle", "degli", "dello", "dalla", "nella", "sulla", "tutti", "pokemon", "allenatore", "allenatrice", "viaggio", "ovunque", "sono", "come", "alla", "loro", "quando", "citta"]);
const ALIAS: Record<string, string> = { unova: "unima", kitakami: "nordivia" };
const regionOf = (t: string) => ALIAS[fold(t).trim()] ?? fold(t).trim();

/** Every way they are called: each of a pair, a professor by the surname, without where they are from. */
const CALLED = new WeakMap<object, string[]>();
export function calledAs(p: Pick<Person, "name">): string[] {
  const done = CALLED.get(p);
  if (done) return done;
  const whole = p.name.replace(/\s*\(.*\)$/, "");
  const short = whole.replace(/^Le [^:]+: /, "").replace(/ (?:di|del|della) .+$/, "");
  const each = short.split(/, | ed? (?!gli |la )/).map((x) => x.trim());
  const titles = each.flatMap((x) => { const m = /^(?:Professor(?:essa)?|Presidente|Barone|Regina|Dottor|Dr\.|Sig\.|Mr\.|Lt\.) (.+)$/.exec(x); return m ? [m[1]!] : []; });
  const out = [...new Set([p.name, whole, short, ...each, ...titles])];
  CALLED.set(p, out);
  return out;
}

const escaped = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Names that are everyday words too: they count only where a capital letter is not there for another reason. */
const COMMON = /^(rosso|blu|verde|vera|bianca|chiara|viola|rosa|luna|sole|perla|gemma|alba|nero|iris|max|spada|scudo)$/i;
/** Named in a text, with its capital letter; a name of one or two letters is too easily something else. */
const namedIn = (text: string, name: string) =>
  name.length > 2 && text.includes(name) && new RegExp(`${COMMON.test(name) ? "(?<=\\p{L},? )(?<!(?<!\\p{L})(?:il|la|lo|un|una|di) )" : ""}(?<![\\p{L}])${escaped(name)}(?![\\p{L}])`, "u").test(text);
/** By the name itself, or as a name inside a longer one: "la ragazza in maglia blu" is not somebody called Blu. */
export const isPerson = (p: Person, name: string) => { const n = name.split(/[,(]/)[0]!.trim(); return calledAs(p).some((x) => fold(x) === fold(n) || namedIn(n, x)); };

/** Only in old papers, or of another age: never in flesh and blood in a story of today. */
const GONE = /^solo |epoca antica|mai di persona/;

/** Somebody who in this story has a name already, and what is known of them. */
export interface Known { name: string; about: string; /** The face the players have already seen: it settles who they are. */ face?: string }
export interface Around {
  region: string; place: string; present: string[]; text: string; taken: Known[]; seed: number;
  /** How many of those who could turn up; 0 = only who is there. */
  most: number;
  /** Whose sheets the Master had in front: a new name is one of the others only if what is said of them recalls it. */
  shown?: string[];
}

/** The same name, but in this story it is somebody else: nothing said of them recalls the well-known one. */
function another(p: Person, k: Known): boolean {
  const first = (t: string) => fold(t).split(/[\s,]+/)[0];
  if (!calledAs(p).some((x) => first(x) === first(k.name))) return false;
  if (!isPerson(p, k.name)) return true;
  if (k.face) return !!p.sprite && k.face !== p.sprite;
  const mine = words(`${p.role} ${p.lore} ${p.nature}`);
  return ![...words(k.about)].some((w) => mine.has(w));
}

/** A name the Master made up may be that of someone famous by chance: more than one thing said of them has to fit. */
export function meant(p: Person, k: Known, shown?: string[]): boolean {
  if (!shown || shown.includes(p.id)) return true;
  const mine = words(`${p.role} ${p.lore} ${p.nature}`);
  return [...words(k.about)].filter((w) => mine.has(w)).length >= 2;
}

/**
 * Who of them matters now: `here`, those present or spoken of; `near`, a few that this place and hour could bring.
 */
export function around(all: Person[], q: Around): { here: Person[]; near: Person[] } {
  return choose(eligible(all, q), q);
}

interface Eligible { free: Person[]; region: string; known: boolean; local: (p: Person) => boolean }
function eligible(all: Person[], q: Pick<Around, "region" | "taken">): Eligible {
  const region = regionOf(q.region);
  // A region of one's own has nobody of its own: anyone may be travelling through it.
  const known = !!region && all.some((p) => p.region && regionOf(p.region) === region);
  const local = (p: Person) => !p.region || !known || regionOf(p.region) === region;
  const free = all.filter((p) => !q.taken.some((k) => another(p, k))).sort((a, b) => Number(local(b)) - Number(local(a)));
  return { free, region, known, local };
}

function choose({ free, region, known, local }: Eligible, q: Omit<Around, "region" | "taken">): { here: Person[]; near: Person[] } {
  const here: Person[] = [];
  // Of two with the same name, the one of this region: those come first.
  const add = (n: (p: Person) => string | undefined) => {
    const said = new Set<string>();
    for (const p of free) {
      const name = n(p);
      if (name === undefined || said.has(name) || here.includes(p) || here.length >= 3) continue;
      said.add(name);
      here.push(p);
    }
  };
  add((p) => q.present.find((n) => isPerson(p, n)));
  add((p) => calledAs(p).find((n) => namedIn(q.text, n)));
  if (!q.most) return { here, near: [] };
  const place = words(q.place);
  // The same ones for a few turns, then others.
  let n = Math.abs(q.seed * 7919 + 13) % 2147483647 || 1;
  const chance = () => (n = (n * 48271) % 2147483647) / 2147483647;
  const near = free.map((p) => ({ p, luck: chance() }))
    .filter(({ p }) => local(p) && !here.includes(p) && (region === "hisui" || ![p.places, p.when].some((x) => GONE.test(x))))
    .map(({ p, luck }) => ({ p, score: [...words(`${p.places} ${p.when}`)].filter((w) => place.has(w)).length * 2 + (p.region && known ? 1 : 0) + luck * 2 }));
  return { here, near: near.sort((a, b) => b.score - a.score).slice(0, q.most).map((x) => x.p) };
}

/** The whole sheet, for the Master: secrets included. */
export const fullSheet = (p: Person, teamNames: string[] = []) =>
  `- ${p.name}: ${p.role}. Carattere: ${p.nature}. Voce: ${p.voice}. ${p.lore}${p.secret ? ` SEGRETO, mai da dire né accennare: ${p.secret}` : ""}${teamNames.length ? ` Pokémon: ${teamNames.join(", ")}.` : ""}`;
export const shortSheet = (p: Person) => `- ${p.name}: ${p.role}. Dove: ${p.places}. Quando: ${p.when}. Carattere: ${p.nature}. Voce: ${p.voice}.`;
/** For who tells the turn: only how they are and how they speak. */
export const voiceOf = (p: Person) => `- ${p.name}: ${p.nature}. Parla così: ${p.voice}.`;

const WOMAN = /\b(?:un['’]|(?:una|la|donna|ragazza|signora|bambina|anziana|vecchia|lei|sorella|madre|figlia|nonna|zia|[a-z]+trice)\b)/;
const MAN = /\b(un(?!['’])|il|lo|uomo|ragazzo|signore|bambino|anziano|vecchio|lui|fratello|padre|figlio|nonno|zio)\b/;
/** The face of somebody without one: by what they do, then by a guess that is always the same for the same name. */
export function faceFor(sprites: Pick<Sprite, "key" | "words" | "sex">[], name: string, about: string): string | null {
  const text = fold(`${name}, ${about}`);
  const at = (re: RegExp) => { const m = re.exec(text); return m ? m.index : Infinity; };
  const [f, m] = [at(WOMAN), at(MAN)];
  const sex = f === m ? null : f < m ? "f" : "m";
  const can = sprites.filter((s) => s.words.length && (!sex || !s.sex || s.sex === "x" || s.sex === sex));
  const hits = can.flatMap((s) => s.words.flatMap((w) => { const i = text.search(new RegExp(`(?<![a-z])${escaped(fold(w))}(?![a-z])`)); return i < 0 ? [] : [{ key: s.key, i, n: w.length }]; }));
  // The first thing said of them is who they are; of two said together, the more precise.
  hits.sort((a, b) => a.i - b.i || b.n - a.n);
  if (hits[0]) return hits[0].key;
  const plain = can.filter((s) => s.words.some((w) => /^(allenatore|allenatrice|giovane|turista|viaggiat)/.test(w)));
  let h = 7;
  for (const c of fold(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return plain.length ? plain[h % plain.length]!.key : null;
}

export class PokerolePeople {
  constructor(private sql: SqlStorage, private tx: <T>(f: () => T) => T) {}

  state() {
    const all = (table: "pk_people" | "pk_sprites", id: string) => Object.fromEntries(this.sql.exec<{ id: string; hash: string }>(`SELECT ${id} AS id, hash FROM ${table}`).toArray().map((r) => [r.id, r.hash]));
    return { people: all("pk_people", "id"), sprites: all("pk_sprites", "key") };
  }
  /** Players may take the face of a trade, not of a well-known person. */
  gallery() {
    return this.sprites().filter((s) => s.words.length).map(({ key, label, artist, sex }) => ({ key, label, artist, sex }));
  }
  face(key: string): Face | null {
    const s = this.sprites().find((x) => x.key === key);
    return s ? { key: s.key, artist: s.artist } : null;
  }
  /** Who each of these is, if well known, and the face they have. */
  cast(names: Known[], q: Around): { name: string; person: Person | null; face: Face | null }[] {
    const all = eligible(this.all(), q);
    const sprites = this.sprites();
    return names.map((k) => {
      const found = choose(all, { ...q, present: [k.name], text: "", most: 0 }).here[0];
      const person = found && meant(found, k, q.shown) ? found : null;
      const key = (person?.sprite && sprites.some((s) => s.key === person.sprite) ? person.sprite : null) ?? faceFor(sprites, k.name, person?.role ?? k.about);
      const s = sprites.find((x) => x.key === key);
      return { name: k.name, person, face: s ? { key: s.key, artist: s.artist } : null };
    });
  }
  put(people: { hash: string; data: Person }[], sprites: { hash: string; data: Sprite }[]) {
    this.read = null;
    this.tx(() => {
      for (const { hash, data } of people) this.sql.exec("INSERT INTO pk_people (id, hash, data_json) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET hash = excluded.hash, data_json = excluded.data_json", data.id, hash, JSON.stringify(data));
      for (const { hash, data } of sprites) this.sql.exec("INSERT INTO pk_sprites (key, hash, sha256, data_json) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET hash = excluded.hash, sha256 = excluded.sha256, data_json = excluded.data_json", data.key, hash, data.sha256, JSON.stringify(data));
    });
    return { people: people.length, sprites: sprites.length };
  }
  /** What the new lists no longer have goes away. */
  keep(people: string[], sprites: string[]) {
    const drop = (table: "pk_people" | "pk_sprites", id: "id" | "key", keep: Set<string>) => {
      const gone = this.sql.exec<{ id: string }>(`SELECT ${id} AS id FROM ${table}`).toArray().map((r) => r.id).filter((x) => !keep.has(x));
      for (const x of gone) this.sql.exec(`DELETE FROM ${table} WHERE ${id} = ?`, x);
      return gone.length;
    };
    this.read = null;
    return this.tx(() => ({ removed: { people: drop("pk_people", "id", new Set(people)), sprites: drop("pk_sprites", "key", new Set(sprites)) } }));
  }
  /** Read once: a turn asks for them more than once. */
  private read: Person[] | null = null;
  all(): Person[] {
    return this.read ??= this.sql.exec<{ data_json: string }>("SELECT data_json FROM pk_people ORDER BY id").toArray().map((r) => JSON.parse(r.data_json) as Person);
  }
  sprites(): Sprite[] {
    return this.sql.exec<{ data_json: string }>("SELECT data_json FROM pk_sprites ORDER BY key").toArray().map((r) => JSON.parse(r.data_json) as Sprite);
  }
  sprite(key: string): { mime: string; data: ArrayBuffer } | null {
    return this.sql.exec<{ mime: string; data: ArrayBuffer }>("SELECT i.mime, i.data FROM pk_sprites s JOIN pk_images i ON i.sha256 = s.sha256 WHERE s.key = ?", key).toArray()[0] ?? null;
  }
}
