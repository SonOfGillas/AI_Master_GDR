import type { Habitat } from "./encounters";
import { newRoad, roadHabitat, type Road } from "./roads";

// The map (docs/PIANO_POKEROLE.md, 15): it draws itself while the story goes on. The Master says in which area one is
// and which others have been named; where each one stands is decided here, once, and never changes. Pure code.

export interface Area {
  id: number; name: string; habitat: Habitat;
  /** On a grid: one step is one area. North is up, so y goes down. */
  x: number; y: number;
  /** false: only heard of. */
  seen: boolean;
  /** What was found there. */
  center?: boolean; shop?: boolean; gym?: boolean;
  /** The day of the first visit. */
  day?: number;
  /** The places inside it, the people and the wild ones met there. */
  spots: string[]; people: string[]; wild: string[];
  /** A road between two areas, with what lives there and what it hides (roads.ts). */
  road?: Road;
}
export interface WorldMap { areas: Area[]; links: [number, number][]; here: number | null }
export const NO_MAP: WorldMap = { areas: [], links: [], here: null };
const MOST = 80;

export const WAYS = ["nord", "nordest", "est", "sudest", "sud", "sudovest", "ovest", "nordovest"] as const;
export type Way = (typeof WAYS)[number];
const STEP: Record<Way, [number, number]> = { nord: [0, -1], nordest: [1, -1], est: [1, 0], sudest: [1, 1], sud: [0, 1], sudovest: [-1, 1], ovest: [-1, 0], nordovest: [-1, -1] };
/** "Nord-Est", "a nord": the way it means, if any. */
export function wayIn(text: string): Way | null {
  const t = plain(text).replace(/[^a-z]/g, "");
  return [...WAYS].sort((a, b) => b.length - a.length).find((w) => t.endsWith(w)) ?? null;
}

const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Words that do not tell one area from another: a gym or a Center is inside its town.
const EMPTY = new Set("il lo la i gli le l un uno una di del dello della dei degli delle d da a al alla in nel nella sul sulla e citta cittadina paese villaggio centro pokemon palestra negozio market pokemarket".split(" "));
const words = (name: string) => {
  const all = plain(name).split(/[^a-z0-9]+/).filter(Boolean);
  const own = all.filter((w) => !EMPTY.has(w));
  return own.length ? own : all;
};
const key = (name: string) => words(name).join(" ");
const holds = (text: string, name: string) => ` ${words(text).join(" ")} `.includes(` ${key(name)} `);

export const findArea = (map: WorldMap, name: string): Area | undefined => (name.trim() ? map.areas.find((a) => key(a.name) === key(name)) : undefined);
/** Has this name been told? All its words have, in any order: "le grotte sotto la scogliera" is "Grotta della scogliera". */
export function toldOf(name: string, text: string): boolean {
  const all = plain(text).split(/[^a-z0-9]+/);
  return words(name).every((w) => all.some((t) => t === w || (w.length > 4 && t.length >= w.length - 1 && t.length <= w.length + 1 && t.startsWith(w.slice(0, -1)))));
}
/** The area a place is in, by its name: "Molo, Porto Brezza" is in Porto Brezza. */
const areaOf = (map: WorldMap, place: string) => map.areas.filter((a) => holds(place, a.name)).sort((a, b) => key(b.name).length - key(a.name).length)[0];
/** "Molo di Porto Brezza, vicino al faro": without what comes after. */
const shortPlace = (place: string) => place.split(/\s*[,(;:]|\s[–-]\s/)[0]!.trim();

/** "Sala grande, Porto Brezza": the area, when nobody has said it. */
const guess = (place: string) => {
  const last = place.split(",").at(-1)!.trim();
  return /^\p{Lu}/u.test(last) ? shortPlace(last) : shortPlace(place);
};

/** "Percorso 3", "Sentiero dei Pini": what leads from one area to another. */
export const isRoad = (name: string) => /^\s*(percorso|strada|sentiero|rotta|route|passo|via)\b/i.test(name);
/** A place one goes to on purpose: a town, an island. */
const arrival = (a: { name: string; habitat: Habitat }) => a.habitat === "citta" || /\bisol[ae]\b/i.test(a.name);
/** The next number, as in the games. */
const nextRoad = (map: WorldMap) => `Percorso ${Math.max(0, ...map.areas.map((a) => Number(/^percorso (\d+)$/i.exec(a.name)?.[1] ?? 0))) + 1}`;

/** The free spot nearest to where it should be: straight on first, then around. */
function spot(map: WorldMap, from: Area | undefined, way: Way | null, seed: number): [number, number] {
  const taken = new Set(map.areas.map((a) => `${a.x},${a.y}`));
  if (!from) {
    if (!map.areas.length) return [0, 0];
    from = map.areas.at(-1)!;
  }
  // Nobody said where: one of the four sides, always the same for the same area.
  const [dx, dy] = STEP[way ?? (["est", "nord", "ovest", "sud"] as const)[seed % 4]!];
  const [tx, ty] = [from.x + dx, from.y + dy];
  let best: [number, number] = [tx, ty];
  let cost = Infinity;
  for (let y = ty - 5; y <= ty + 5; y++) for (let x = tx - 5; x <= tx + 5; x++) {
    if (taken.has(`${x},${y}`)) continue;
    const [ax, ay] = [x - from.x, y - from.y];
    // Going the wrong way is worse than going further.
    const c = Math.hypot(x - tx, y - ty) + (ax * dx + ay * dy <= 0 ? 4 : 0) + Math.hypot(ax, ay) * 0.1;
    if (c < cost) [best, cost] = [[x, y], c];
  }
  return best;
}

const joinedBy = (map: WorldMap, a: number, b: number) => map.links.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** Is there already a way from one to the other? */
export function joined(map: WorldMap, a: number, b: number): boolean {
  const seen = new Set([a]);
  for (const at of seen) for (const [x, y] of map.links) {
    if (x === at) seen.add(y);
    if (y === at) seen.add(x);
  }
  return seen.has(b);
}

export interface Named { nome: string; da: string; direzione: string; ambiente: Habitat | null; /** The road that leads there, when it is a journey. */ strada?: string }
export interface Step {
  /** Where one is at the end of the turn: the area, and the exact place. */
  area: string; place: string; habitat: Habitat | null; center: boolean; shop: boolean; gym: boolean; day: number;
  named: Named[];
  /** All that the players have read: an area that is not there stays out of the map. */
  told: string;
  /** Places visited before there was a map. */
  before: string[];
  people: string[]; wild: string[];
}

const more = (old: string[], add: string[], most: number) => [...new Set([...old, ...add])].slice(-most);

/** The map after a turn. */
export function chart(old: WorldMap, s: Step): WorldMap {
  const map = structuredClone(old);
  const link = (a: number, b: number) => {
    if (a !== b && !map.links.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) map.links.push([a, b]);
  };
  const add = (name: string, near: Area | undefined, n: Named | undefined, habitat: Habitat | null): Area | undefined => {
    if (map.areas.length >= MOST) return undefined;
    const kind = n?.ambiente ?? habitat ?? "pianura";
    // To a town or an island, or for a journey, there is a road in between: a place of its own.
    if (near && !near.road && !isRoad(name) && (n?.strada?.trim() || arrival({ name, habitat: kind }))) near = road(near, { name, habitat: kind }, n?.strada ?? "", n?.direzione ?? "");
    const id = Math.max(0, ...map.areas.map((a) => a.id)) + 1;
    const [x, y] = spot(map, near, wayIn(n?.direzione ?? ""), id);
    const area: Area = { id, name: name.trim(), habitat: kind, x, y, seen: false, spots: [], people: [], wild: [], ...(isRoad(name) ? { road: newRoad() } : {}) };
    map.areas.push(area);
    if (near) link(near.id, id);
    return area;
  };
  const road = (from: Area, to: { name: string; habitat: Habitat }, called: string, way: string): Area => {
    const old = findArea(map, called);
    if (old?.road) {
      link(from.id, old.id);
      return old;
    }
    const seed = map.areas.length;
    const name = isRoad(called) && !old ? called : nextRoad(map);
    return add(name, from, { nome: name, da: from.name, direzione: way, ambiente: roadHabitat(from, to, seed) }, null) ?? from;
  };
  const was = map.areas.find((a) => a.id === map.here);
  const about = (name: string) => s.named.find((n) => key(n.nome) === key(name));

  // Where one is. Nothing said: inside the same area, unless the place has the name of another.
  let here = findArea(map, s.area) ?? (s.area.trim() ? undefined : (areaOf(map, s.place) ?? was));
  const name = s.area.trim() || guess(s.place);
  if (!here && name) {
    const n = about(name);
    here = add(name, (n && findArea(map, n.da)) ?? was, n, s.habitat);
  }
  if (here) {
    if (was && !joined(map, was.id, here.id)) {
      const far = arrival(was) && arrival(here);
      link(far ? road(was, here, "", sayWay(was, here)).id : was.id, here.id);
    }
    // Who has gone all the way has also seen the road.
    if (was && was !== here) for (const r of map.areas) if (r.road && !r.seen && joinedBy(map, was.id, r.id) && joinedBy(map, r.id, here.id)) Object.assign(r, { seen: true, day: s.day });
    if (!here.seen) Object.assign(here, { seen: true, day: s.day, ...(s.habitat && !about(here.name)?.ambiente && !here.spots.length ? { habitat: s.habitat } : {}) });
    if (s.center) here.center = true;
    if (s.shop) here.shop = true;
    if (s.gym) here.gym = true;
    const place = shortPlace(s.place);
    if (place && key(place) !== key(here.name)) here.spots = more(here.spots, [place], 12);
    here.people = more(here.people, s.people, 12);
    here.wild = more(here.wild, s.wild, 16);
    map.here = here.id;
  }

  // The others: only those the players have heard of.
  const others = s.named.filter((n) => !findArea(map, n.nome) && (toldOf(n.nome, s.told) || s.before.some((p) => toldOf(n.nome, p))));
  // One may be placed from another of the same turn: those whose neighbour is known go first.
  for (let left = others; left.length;) {
    const n = left.find((x) => !x.da.trim() || findArea(map, x.da)) ?? left[0]!;
    left = left.filter((x) => x !== n);
    if (findArea(map, n.nome)) continue;
    const a = add(n.nome, findArea(map, n.da) ?? here, n, null);
    if (a && s.before.some((p) => toldOf(n.nome, p))) a.seen = true;
  }
  return map;
}

/** For the Master: the areas there are, nearest first, and what was visited before there was a map. */
export function mapText(map: WorldMap, before: string[]): string[] {
  const here = map.areas.find((a) => a.id === map.here);
  const name = (id: number) => map.areas.find((a) => a.id === id)?.name ?? "";
  const far = (a: Area) => (here ? Math.hypot(a.x - here.x, a.y - here.y) : 0);
  return [
    here ? `Adesso si è in: ${here.name}.` : "La mappa è ancora vuota.",
    ...map.areas.filter((a) => a !== here).sort((a, b) => far(a) - far(b)).map((a) => {
      const next = map.links.flatMap(([x, y]) => (x === a.id ? [name(y)] : y === a.id ? [name(x)] : []));
      const dir = here ? sayWay(here, a) : "";
      return `- ${a.name}${dir ? `, a ${dir}` : ""}${next.length ? `, collegata a ${next.join(", ")}` : ""}${a.seen ? "" : " (solo sentita nominare)"}`;
    }),
    // Said here, beside the list, it is remembered.
    "Se in questo turno si arriva in un posto che qui non c'è, o qualcuno dice che esiste (un bosco, le grotte, una spiaggia, un paese), mettilo in \"mappa\".",
    ...(before.length ? [`La storia era già cominciata senza mappa: in questo turno metti in "mappa" anche le aree di questi posti già visti (città, strade, boschi, isole; non edifici e stanze): ${before.join("; ")}.`] : []),
  ];
}
function sayWay(from: Area, to: Area): Way | "" {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (!dx && !dy) return "";
  return WAYS[Math.round(((Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8]!;
}

/** A story of before the map: until the next turn draws it, the page shows where one is. */
export function firstMap(place: string, habitat: Habitat | null, day: number): WorldMap {
  if (!place.trim()) return NO_MAP;
  return chart(NO_MAP, { area: "", place, habitat, center: false, shop: false, gym: false, day, named: [], told: "", before: [], people: [], wild: [] });
}
