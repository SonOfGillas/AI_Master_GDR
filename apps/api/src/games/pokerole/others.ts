import type { MoveEntry, SpeciesEntry } from "./data";
import { outsideOf } from "./outside";
import { buildPokemon } from "./rules";
import type { Rank } from "./settings";

// The Pokémon of everybody else in the scene, and the wild ones (docs/PIANO_POKEROLE.md, chapter 23): the Master has
// to know what they can do, or nobody but the players would ever use a move. Nobody writes down their moves: they
// are worked out, always the same for the same Pokémon, and those it has been seen using stay with it, in a battle too.

/** `owner`: null = a wild one, or nobody knows whose. */
export interface Other { id: string; owner: string | null; species: string; name: string; who: string; moves: string[] }
/** Somebody there, and the Pokémon said to be with them. */
export interface Company { owner: string | null; species: string[] }

const ARTICLE = /^(?:un['’]\s*|l['’]\s*|(?:uno|una|un|il|lo|la|i|gli|le)\s+)/i;
/** "Il ragazzo" and "un ragazzo" are the same one. */
export const ownerKey = (t: string) => t.replace(ARTICLE, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
const PREFIX = "altri:";
export const isOther = (id: string) => id.startsWith(PREFIX);
export const otherId = (owner: string | null, species: string) => `${PREFIX}${owner ? ownerKey(owner) : ""}/${species}`;
export const otherOwner = (id: string) => id.slice(PREFIX.length).split("/")[0]!;
export const ownedBy = (id: string, owner: string | null) => isOther(id) && otherOwner(id) === (owner ? ownerKey(owner) : "");

/** The same numbers for the same name. */
function chance(seed: string): () => number {
  let n = 7;
  for (const c of seed) n = (n * 31 + c.charCodeAt(0)) % 2147483647;
  return () => (n = ((n || 1) * 48271) % 2147483647) / 2147483647;
}

const MOST = 8;
/** One for each Pokémon: with its trainer rather than alone, when it is said both ways. */
export function company(all: Company[]): { owner: string | null; species: string }[] {
  const out: { owner: string | null; species: string }[] = [];
  for (const c of [...all.filter((x) => x.owner), ...all.filter((x) => !x.owner)]) for (const species of c.species) {
    if (out.some((o) => o.species === species && (!c.owner || otherId(o.owner, species) === otherId(c.owner, species)))) continue;
    out.push({ owner: c.owner, species });
  }
  return out.slice(0, MOST);
}

const OF: Record<string, string> = { il: "del ", lo: "dello ", la: "della ", "l'": "dell'", i: "dei ", gli: "degli ", le: "delle " };
/** "Nebulone di Mirta", "Nebulone del ragazzo". */
export function called(species: string, owner: string | null): string {
  if (!owner) return species;
  const m = /^(il|lo|la|l['’]|i|gli|le)\s*(?=\p{L})/iu.exec(owner);
  const art = m && (/['’]$/.test(m[1]!) || /\s$/.test(m[0])) ? OF[m[1]!.toLowerCase().replace("’", "'")] : undefined;
  return `${species} ${art ? `${art}${owner.slice(m![0].length)}` : `di ${ARTICLE.test(owner) ? owner.charAt(0).toLowerCase() + owner.slice(1) : owner}`}`;
}
export function otherOf(owner: string | null, s: SpeciesEntry, rank: Rank, moves: Record<string, MoveEntry>, seen: string[] = []): Other {
  const id = otherId(owner, s.id);
  return { id, owner, species: s.id, name: s.full_name, who: called(s.full_name, owner), moves: withSeen(buildPokemon(s, moves, rank, chance(id)).moves, seen.filter((m) => moves[m])) };
}
/** The moves it has been seen using come first; it does not know more of them for that. */
export const withSeen = (moves: string[], seen: string[]) => [...new Set([...seen, ...moves])].slice(0, Math.max(moves.length, seen.length));

/** For the planner. What is not a blow says what it does: its name alone may not. */
export function othersText(list: Other[], moves: Record<string, MoveEntry>): string[] {
  return list.map((o) => `- ${o.name}, ${o.owner ? `di ${o.owner}` : "selvatico o senza allenatore"}: ${o.moves.flatMap((id) => {
    const m = moves[id];
    return m ? [m.category === "supporto" ? `${m.name} (${outsideOf(m).text.replace(/\.$/, "")})` : m.name] : [];
  }).join(", ")}`);
}
