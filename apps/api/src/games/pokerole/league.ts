import type { Gear } from "./battle";
import type { Foe } from "./arena";
import type { MoveEntry, SpeciesEntry } from "./data";
import { related } from "./growth";
import { MEGA_STONE, TERA_CRYSTAL, type Way } from "./powers";
import { rankIndex } from "./rules";
import type { Rank } from "./settings";
import { TYPES } from "./data";
import type { PkType } from "./types";

// The road to the top (rulebook pp. 629–636; docs/PIANO_POKEROLE.md, chapter 14): gyms and their medals, the
// tournament, the last ones to beat; and those met more than once, who remember. The server counts, the Master tells.

export const CUPS = ["palestra", "torneo", "superquattro", "campione"] as const;
export type Cup = (typeof CUPS)[number];
/** An official challenge: what kind, the medal of a gym, the type its leader is known for. */
export interface Official { cup: Cup; medal?: string; type?: PkType; double?: boolean }
/** How far each trainer has come, after the gyms: rounds won, how many of the four are beaten. */
export interface Climb { torneo: number; superquattro: number; campione: boolean }
export const START: Climb = { torneo: 0, superquattro: 0, campione: false };
/** Someone who has already fought against the players. */
export interface Faced { team: string[]; names: string[]; fights: number; lost: number; cup?: Cup }

export const MEDALS = 8;
const ROUNDS = ["primo turno", "secondo turno", "quarti di finale", "semifinale", "finale"];
const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const typeIn = (t: string): PkType | undefined => TYPES.find((x) => fold(t).includes(x)) as PkType | undefined;

/** One with a name of their own; "un pescatore" is somebody else every time. */
export const named = (n: string) => !/^(un|uno|una|il|lo|la|l'|due|tre)\b/i.test(n.trim()) && /^\p{Lu}/u.test(n.trim());
export const facedAs = (all: Record<string, Faced>, name: string) => (named(name) ? Object.keys(all).find((n) => fold(n) === fold(name)) : undefined);

/** The advanced way of each land; elsewhere the oldest. */
export function wayOf(region: string): Way {
  const r = fold(region);
  return /alola/.test(r) ? "zeta" : /galar/.test(r) ? "max" : /paldea/.test(r) ? "tera" : "mega";
}

/** A species as it would be now that who leads it is stronger: the next of its line, as far as the rank goes. */
export function grownUp(id: string, line: SpeciesEntry[], rank: Rank): string {
  let at = line.find((s) => s.id === id);
  for (let i = 0; at && i < 3; i++) {
    const here = at;
    const next = line.find((s) => s.stage !== "mega" && s.id !== here.id && AGE[s.stage] > AGE[here.stage] && related(here, s) && rankIndex(s.rank as Rank) <= rankIndex(rank));
    if (!next) break;
    at = next;
  }
  return at?.id ?? id;
}
const AGE: Record<SpeciesEntry["stage"], number> = { base: 0, intermedio: 1, finale: 2, sconosciuto: -1, mega: -1 };

/** What an official opponent of some rank brings along: one stone, for the one they send last. */
export function armed(foes: Foe[], way: Way, know: { megas: Set<number>; species: Record<string, SpeciesEntry>; moves: Record<string, MoveEntry> }): { foes: Foe[]; gear: Gear } {
  const give = (i: number, held: string) => foes.map((f, k) => (k === i ? { ...f, held } : f));
  const last = foes.length - 1;
  if (way === "max") return { foes, gear: { max: {} } };
  if (way === "zeta") {
    const f = foes[last]!;
    const own = know.species[f.species]?.types ?? [];
    const blows = f.draft.moves.flatMap((id) => (know.moves[id] && know.moves[id].category !== "supporto" ? [know.moves[id].type] : []));
    const type = blows.find((t) => (own as string[]).includes(t)) ?? blows[0];
    if (type) return { foes: give(last, `cristallo-z-${type}`), gear: { zeta: { free: true, will: 3 } } };
  }
  if (way === "mega") for (let i = last; i >= 0; i--) {
    const s = know.species[foes[i]!.species];
    if (s?.stage === "finale" && s.num !== null && know.megas.has(s.num)) {
      // It goes in last, where it matters.
      const [ace] = foes.splice(i, 1);
      foes = [...foes, ace!];
      return { foes: foes.map((f, k) => (k === last ? { ...f, held: MEGA_STONE } : f)), gear: { mega: { left: 10, spent: 0 } } };
    }
  }
  return { foes: give(last, TERA_CRYSTAL), gear: { tera: {} } };
}

/** What a won challenge gives, in words and in the books. */
export function reward(o: Official, opponent: string, badges: string[], c: Climb): { medal?: string; climb: Climb; text: string } {
  if (o.cup === "palestra") {
    const medal = o.medal || `Medaglia di ${opponent}`;
    const has = badges.some((b) => fold(b) === fold(medal));
    return { climb: c, ...(has ? { text: `ha già ${medal}.` } : { medal, text: `riceve ${medal}: ${badges.length + 1} ${badges.length ? "medaglie" : "medaglia"} su ${MEDALS}.` }) };
  }
  if (o.cup === "torneo") {
    const climb = { ...c, torneo: Math.min(ROUNDS.length, c.torneo + 1) };
    return { climb, text: climb.torneo === ROUNDS.length ? "vince il Torneo della Lega!" : `passa il ${ROUNDS[c.torneo]!.replace(/^quarti/, "turno dei quarti").replace(/^semifinale/, "turno di semifinale")} del Torneo: il prossimo è ${ROUNDS[climb.torneo]}.` };
  }
  if (o.cup === "superquattro") {
    const climb = { ...c, superquattro: Math.min(4, c.superquattro + 1) };
    return { climb, text: climb.superquattro === 4 ? "ha battuto tutti i Superquattro: manca solo il Campione." : `ha battuto ${climb.superquattro} dei Superquattro.` };
  }
  return { climb: { ...c, campione: true }, text: "è Campione della Lega!" };
}

/** For the page: what is at stake. */
export const officialText = (o: Official) => ({ palestra: `Sfida in palestra${o.medal ? `: in palio ${o.medal}` : ""}`, torneo: "Torneo della Lega", superquattro: "Superquattro", campione: "Sfida al Campione" })[o.cup];
export const climbText = (c?: Climb): string | null => (!c ? null : c.campione ? "Campione della Lega" : c.superquattro ? `Superquattro battuti: ${c.superquattro} su 4` : c.torneo === ROUNDS.length ? "Torneo della Lega vinto" : c.torneo ? `Torneo della Lega: turni vinti ${c.torneo} su ${ROUNDS.length}` : null);

/**
 * The trial of a gym, by its leader (rulebook p. 630): a roll that succeeds, or a student beaten, before the leader
 * accepts. After two attempts the leader accepts all the same: nobody is stuck at the door.
 */
export type Trials = Record<string, { tries: number; ok: boolean }>;
interface Gym { luogo: string; capo: string; medaglia: string }
export const gymKey = (leader: string | undefined) => (leader ? fold(leader) : "?");
export const passed = (t: Trials, key: string) => !!t[key] && (t[key].ok || t[key].tries >= 2);
export const tried = (t: Trials, key: string, ok: boolean): Trials => ({ ...t, [key]: { tries: (t[key]?.tries ?? 0) + 1, ok: ok || !!t[key]?.ok } });
/** The gym this text is about: one of the scenario, or "?" for one it did not foresee; null = none. */
export function gymOf(text: string, gyms: Gym[]): string | null {
  const t = fold(text);
  const hit = gyms.find((g) => [g.capo, g.capo.split(" ")[0]!, g.luogo, g.medaglia].some((n) => n && n.length > 3 && t.includes(fold(n))));
  return hit ? gymKey(hit.capo) : /palestr/.test(t) ? "?" : null;
}

interface Road { trials?: Trials; gyms: { luogo: string; capo: string; tipo: string; medaglia: string; prova: string }[]; trainers: { name: string; badges: string[]; climb: Climb }[]; faced: Record<string, Faced>; gifts: string[]; /** A gym or the League is being talked about, whatever the scenario says. */ near?: boolean }
/** What the Master needs of all this, only when there is any of it; null = nothing. */
export function roadText(r: Road): string[] {
  const out: string[] = [];
  const on = r.near || r.gyms.length > 0 || r.trainers.some((t) => t.badges.length || t.climb.torneo || t.climb.superquattro);
  if (on) {
    out.push(...r.trainers.map((t) => `${t.name}: ${t.badges.length} medaglie su ${MEDALS}${t.badges.length ? ` (${t.badges.join(", ")})` : ""}${t.climb.torneo ? `, ${t.climb.torneo} turni di Torneo vinti su 5` : ""}${t.climb.superquattro ? `, ${t.climb.superquattro} Superquattro battuti` : ""}${t.climb.campione ? ", Campione" : ""}.`));
    const all = new Set(r.trainers.flatMap((t) => t.badges.map(fold)));
    const left = r.gyms.filter((g) => !g.medaglia || !all.has(fold(g.medaglia)));
    // Two at a time: the others are far away.
    out.push(...left.slice(0, 2).map((g) => `Palestra: ${g.luogo}, ${g.capo}, tipo ${g.tipo}${g.medaglia ? `, ${g.medaglia}` : ""}. ${g.prova}${/[.!?]$/.test(g.prova) || !g.prova ? "" : "."} ${passed(r.trials ?? {}, gymKey(g.capo)) ? "Prova superata: il capo accetta la sfida." : "Prova non ancora superata: il capo non accetta ancora."}`));
    out.push("In palestra: prima la prova del posto (in \"tiri\") o un allievo da battere (in \"lotta\", facile, senza \"gara\"), subito, nel turno in cui chiedono la sfida; poi il capo, con \"gara\":\"palestra\", \"medaglia\" e \"tipo\". Il capo ha una strategia che si può capire guardando e chiedendo; se vince non chiede niente e dà un consiglio. La medaglia la dà il server a chi vince: non darla tu.");
    if (r.trainers.some((t) => t.badges.length >= MEDALS)) out.push("Con 8 medaglie: Torneo della Lega (\"gara\":\"torneo\", 5 turni: 3 Pokémon, poi 4 in doppio, 3, 6 in doppio, 6), poi la Via Vittoria (giorni di grotte, niente Centri né negozi, selvatici fortissimi), i Superquattro uno per volta (\"gara\":\"superquattro\") e il Campione (\"gara\":\"campione\").");
  }
  const met = Object.entries(r.faced).slice(-5);
  if (met.length) out.push("Già affrontati (se tornano hanno gli stessi Pokémon, cresciuti, e si ricordano com'è andata):", ...met.map(([n, f]) => `- ${n}: ${f.fights} ${f.fights === 1 ? "lotta" : "lotte"}, ${f.lost ? `ne ha perse ${f.lost}` : "mai battuto"}; ha ${f.names.join(", ")}.`));
  if (r.gifts.length) out.push(`Doni rari, che un capopalestra o un maestro può fare a chi se l'è meritato, uno solo e di rado ("premi"): ${r.gifts.join(", ")}.`);
  return out;
}
