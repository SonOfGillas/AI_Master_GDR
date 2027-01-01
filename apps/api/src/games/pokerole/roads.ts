import { z } from "zod";

import { samePerson } from "../../match/repeats";
import type { Habitat } from "./encounters";
import type { Area, WorldMap } from "./map";
import { List, S, Text } from "./plan";

// The roads between one area and another (docs/PIANO_POKEROLE.md, 16): each has its own wild Pokémon, chosen once by
// the server, and people, a secret and a mission, written once by a small call. What is not found yet stays hidden.

export interface Wild { id: string; name: string; rare?: boolean }
export interface Passer { name: string; about: string; wants: string; team: string[] }
export interface Mission {
  title: string; who: string; ask: string; done: string;
  /** A thing of the shops, besides the money. */
  item: { id: string; name: string } | null;
  state: "nascosta" | "presa" | "compiuta" | "fallita";
  /** The thread of the story it grows from (match/threads.ts). */
  thread?: string;
}
export interface Road {
  wild: Wild[]; people: Passer[];
  secret: { title: string; what: string; how: string; found?: boolean } | null;
  mission: Mission | null;
  /** The call has been made. */
  written?: boolean;
}
export const newRoad = (): Road => ({ wild: [], people: [], secret: null, mission: null });

export const RoadSchema = z.object({
  persone: List(z.object({ nome: Text(60), chi_e: S(220).default(""), vuole: S(160).default(""), pokemon: List(Text(60), 2) }), 2),
  segreto: z.object({ titolo: Text(70), cosa: Text(320), come: S(220).default("") }),
  missione: z.object({ titolo: Text(70), chi: S(60).default(""), richiesta: Text(260), compiuta_quando: Text(220), premio: S(80).default(""), filone: S(12).default("") }),
});
export type RoadPlan = z.infer<typeof RoadSchema>;

const name = (map: WorldMap, id: number) => map.areas.find((a) => a.id === id)?.name ?? "";
export const ends = (map: WorldMap, a: Area) => map.links.flatMap(([x, y]) => (x === a.id ? [name(map, y)] : y === a.id ? [name(map, x)] : []));

const serves = (m: Mission) => (m.thread ? ` Serve il filone [${m.thread}]: compierla o fallirla lo muove.` : "");
/** For who plans ahead: what the players have promised on the roads, and what waits for them on the one they are on. */
export const errandsText = (map: WorldMap): string[] => map.areas.flatMap((a) => (a.road?.mission && (a.road.mission.state !== "nascosta" || a.id === map.here) ? [`- «${a.road.mission.title}» (${a.name}), ${a.road.mission.state === "nascosta" ? "da proporre" : a.road.mission.state}: ${a.road.mission.who} chiede: ${a.road.mission.ask}${serves(a.road.mission)}`] : []));

/** The roads that matter now: the one we are on, or those that leave from here. */
export function roadsHere(map: WorldMap): Area[] {
  const here = map.areas.find((a) => a.id === map.here);
  if (!here) return [];
  if (here.road) return [here];
  const near = map.links.flatMap(([x, y]) => (x === here.id ? [y] : y === here.id ? [x] : []));
  return map.areas.filter((a) => a.road && near.includes(a.id)).sort((a, b) => Number(a.seen) - Number(b.seen));
}
/** The next one to be written: where one is comes first. */
export const unwritten = (map: WorldMap): Area | undefined => roadsHere(map).find((a) => !a.road!.written);

/** For the Master: what lives on these roads, whom one meets, what they hide. All secret but what is marked. */
export function roadsText(map: WorldMap): string[] {
  const out: string[] = [];
  const shown = roadsHere(map).slice(0, 2);
  for (const a of shown) {
    const r = a.road!;
    const [common, rare] = [r.wild.filter((w) => !w.rare), r.wild.filter((w) => w.rare)];
    out.push(`${a.name} (${a.habitat}), tra ${ends(map, a).join(" e ") || "due posti"}${a.id === map.here ? ": si è qui" : a.seen ? ", già percorsa" : ", mai percorsa"}.`);
    if (r.wild.length) out.push(`  Selvatici, solo questi: ${common.map((w) => w.name).join(", ")}${rare.length ? `; raro: ${rare.map((w) => w.name).join(", ")}` : ""}.`);
    for (const p of r.people) out.push(`  ${p.name}: ${p.about}${p.wants ? ` Vuole: ${p.wants}` : ""}${p.team.length ? ` Pokémon: ${p.team.join(", ")}.` : ""}${a.people.some((n) => samePerson(n, p.name)) ? " (già incontrato)" : ""}`);
    if (r.secret) out.push(r.secret.found ? `  Segreto già scoperto: ${r.secret.title}.` : `  SEGRETO «${r.secret.title}»: ${r.secret.what} Si scopre: ${r.secret.how}`);
    if (r.mission && r.mission.state === "nascosta") out.push(`  MISSIONE da proporre «${r.mission.title}»: ${r.mission.who} chiede: ${r.mission.ask} Compiuta quando: ${r.mission.done}${serves(r.mission)}`);
  }
  const taken = missions(map).filter((m) => m.state === "presa");
  if (taken.length) out.push("Missioni prese:", ...taken.map((m) => `- «${m.title}» (${m.road}, da ${m.who}): ${m.ask} Compiuta quando: ${m.done}`));
  return out;
}

export const missions = (map: WorldMap) => map.areas.flatMap((a) => (a.road?.mission && a.road.mission.state !== "nascosta" ? [{ ...a.road.mission, road: a.name }] : []));

/** What must not be told before it is found. */
export const roadSecrets = (map: WorldMap): string[] => map.areas.flatMap((a) => (a.road?.secret && !a.road.secret.found ? [a.road.secret.what] : []));

const alike = (a: string, b: string) => {
  const w = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2);
  const [x, y] = [w(a), w(b)];
  return x.length > 0 && y.length > 0 && Math.min(x.filter((t) => y.includes(t)).length / x.length, 1) >= 0.6;
};

export interface Change { road: string; kind: "secret" | "taken" | "done" | "failed"; text: string; mission?: Mission }
/** What the plan says has happened to secrets and missions. Changes the map given. */
export function settle(map: WorldMap, plan: { segreto_trovato: boolean; missioni: { titolo: string; stato: "presa" | "compiuta" | "fallita" }[] }): Change[] {
  const out: Change[] = [];
  const here = map.areas.find((a) => a.id === map.here);
  const secret = here?.road?.secret;
  if (plan.segreto_trovato && secret && !secret.found) {
    secret.found = true;
    out.push({ road: here.name, kind: "secret", text: `Segreto scoperto, ${here.name}: ${secret.title}.` });
  }
  const near = new Set(roadsHere(map).map((a) => a.id));
  for (const x of plan.missioni) {
    const a = map.areas.find((r) => r.road?.mission && alike(r.road.mission.title, x.titolo) && (r.road.mission.state === "presa" || (r.road.mission.state === "nascosta" && near.has(r.id))));
    const m = a?.road?.mission;
    // Only one that was taken can end; and it ends once.
    if (!a || !m || (x.stato === "presa") !== (m.state === "nascosta")) continue;
    m.state = x.stato;
    out.push({ road: a.name, kind: x.stato === "presa" ? "taken" : x.stato === "compiuta" ? "done" : "failed", mission: m, text: `Missione ${x.stato}: ${m.title}.${x.stato === "presa" ? ` ${m.ask}` : ""}` });
  }
  return out;
}

/** What the players may see of a road. */
export function roadView(a: Area) {
  const r = a.road!;
  const m = r.mission;
  return {
    /** Kinds that live here and have not been met yet. */
    unknown: a.seen ? r.wild.filter((w) => !a.wild.includes(w.name)).length : 0,
    secret: r.secret?.found ? { title: r.secret.title, what: r.secret.what } : null,
    mission: m && m.state !== "nascosta" ? { title: m.title, who: m.who, ask: m.ask, state: m.state } : null,
  };
}

const KINDS: Habitat[] = ["pianura", "foresta", "pianura", "montagna"];
/** What a road goes through: the sea when it leads to an island, else what is on the other side. */
export function roadHabitat(from: Area, to: { name: string; habitat: Habitat }, seed: number): Habitat {
  const wet = (a: { name: string; habitat: Habitat }) => a.habitat === "acqua" || /\bisol[ae]\b/i.test(a.name);
  if (wet(from) || wet(to)) return "acqua";
  const wild = [to.habitat, from.habitat].find((h) => ["foresta", "montagna", "deserto", "ghiaccio"].includes(h));
  return wild && seed % 3 ? wild : KINDS[seed % KINDS.length]!;
}
