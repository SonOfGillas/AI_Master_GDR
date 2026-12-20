// Chases kept by the server (Riccardo, 20/12/2026: "Call Of Cthulhu è un gioco di fatto diviso in 3 fasi:
// narrativa, combattimento e inseguimento"). Rulebook chapter 7 (pp. 130-151), in short:
// - a speed roll (CON on foot, Drive Auto for a driver) adjusts each MOV for the chase: extreme +1,
//   success 0, failure -1;
// - if every fleeing character is then faster than every pursuer, they escape and no chase is played;
// - otherwise the chase "cuts" to the pursuers two locations behind;
// - rounds in DEX order, like combat; each participant has 1 movement action, plus the difference
//   between their MOV and the slowest participant's;
// - between locations there may be a hazard (a skill roll; 1-2 movement actions buy 1-2 bonus dice; a
//   failure costs 1D3 movement actions and maybe damage) or a barrier (it blocks until passed or broken);
// - attacks only on the same location (firearms excepted), 1 movement action each, as in combat.
// The state lives in the world ("inseguimento.stato"), so undo takes it back. Its order is shaped like a
// fight's (combat.ts), so who acts and who is waited for are the same code.

import { sameName, type Combatant, type CombatState } from "./combat";

export const CHASE_KEY = "inseguimento.stato";

export interface ChaseParticipant extends Combatant {
  ruolo: "fugge" | "insegue";
  /** MOV before the speed roll, and for this chase. */
  mov_base: number;
  mov: number;
  /** The location index (0 = the first location of the line). */
  posizione: number;
  /** Movement actions lost to a hazard or a maneuver, taken from their next turn. */
  debito?: number;
  /** Escaped, caught, or out of the chase. */
  fuori?: "scappato" | "preso" | "fuori";
  /** Driving a vehicle (the speed roll is Drive Auto). */
  veicolo?: string;
  /** The speed roll result (extreme, success, failure), once rolled. */
  velocita?: "estremo" | "successo" | "fallimento";
}

export interface ChaseObstacle {
  tipo: "pericolo" | "barriera";
  descrizione: string;
  /** The skill or characteristic to pass it ("Dodge", "Climb", "STR"), with "difficile"/"estrema" if so. */
  prova: string;
  /** A barrier's hit points, if it can be broken. */
  pf?: number;
}

export interface ChaseLocation {
  nome: string;
  /** The obstacle on the way from this location to the next. */
  ostacolo?: ChaseObstacle;
}

export interface ChaseState extends CombatState {
  ordine: ChaseParticipant[];
  luoghi: ChaseLocation[];
  /** "velocita": waiting for the speed rolls; "in_corso": the rounds. */
  fase: "velocita" | "in_corso";
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Humans on foot MOV 7-9 by age and build (p. 33); a default when the planner gives none. */
export const DEFAULT_MOV = 8;

export function startChase(list: Omit<ChaseParticipant, "posizione" | "mov">[], luoghi: ChaseLocation[]): ChaseState {
  const seen = new Set<string>();
  const ordine = list
    .filter((c) => (seen.has(norm(c.nome)) ? false : (seen.add(norm(c.nome)), true)))
    .map((c) => ({ ...c, mov_base: c.mov_base || DEFAULT_MOV, mov: c.mov_base || DEFAULT_MOV, posizione: 0 }))
    .sort((a, b) => b.des - a.des || (a.tipo === "pg" ? -1 : 0) - (b.tipo === "pg" ? -1 : 0));
  return { round: 1, indice: 0, ordine, luoghi: luoghi.length >= 2 ? luoghi : defaultLocations(luoghi), fase: "velocita" };
}

function defaultLocations(given: ChaseLocation[]): ChaseLocation[] {
  const out = [...given];
  while (out.length < 6) out.push({ nome: `tratto ${out.length + 1}` });
  return out;
}

/** The speed roll: extreme +1, success 0, failure -1 MOV for this chase (p. 132). */
export function applySpeed(s: ChaseState, name: string, level: "critical" | "extreme" | "hard" | "regular" | "failure" | "fumble"): ChaseState {
  const delta = level === "critical" || level === "extreme" ? 1 : level === "failure" || level === "fumble" ? -1 : 0;
  const velocita = delta > 0 ? "estremo" : delta < 0 ? "fallimento" : "successo";
  return { ...s, ordine: s.ordine.map((p) => (sameName(p.nome, name) ? { ...p, mov: p.mov_base + delta, velocita } : p)) };
}

/** Who still has to make the speed roll. */
export const speedPending = (s: ChaseState) => s.ordine.filter((p) => !p.velocita && !p.fuori);

/**
 * After the speed rolls: the fleeing escape if each of them is faster than every pursuer (p. 132);
 * otherwise the chase starts with the pursuers two locations behind (p. 133).
 */
export function establish(s: ChaseState): { state: ChaseState; escaped: boolean } {
  const active = s.ordine.filter((p) => !p.fuori);
  const fleeing = active.filter((p) => p.ruolo === "fugge");
  const pursuing = active.filter((p) => p.ruolo === "insegue");
  const fastestPursuer = Math.max(...pursuing.map((p) => p.mov), -Infinity);
  if (!pursuing.length || fleeing.every((p) => p.mov > fastestPursuer)) {
    return { state: { ...s, ordine: s.ordine.map((p) => (p.ruolo === "fugge" ? { ...p, fuori: "scappato" as const } : p)), fase: "in_corso" }, escaped: true };
  }
  return { state: { ...s, fase: "in_corso", ordine: s.ordine.map((p) => ({ ...p, posizione: p.ruolo === "fugge" ? 2 : 0 })) }, escaped: false };
}

/** Movement actions this round: 1, plus the MOV above the slowest participant's, less any debt (p. 134). */
export function movementActions(s: ChaseState, name: string): number {
  const active = s.ordine.filter((p) => !p.fuori);
  const p = active.find((x) => sameName(x.nome, name));
  if (!p) return 0;
  const slowest = Math.min(...active.map((x) => x.mov));
  return Math.max(0, 1 + p.mov - slowest - (p.debito ?? 0));
}

/**
 * A participant's move in their turn: `steps` locations forward (each costs 1 movement action; the
 * obstacles on the way are the planner's, with a roll), `lost` actions to pay next round. Past the last
 * location a fleeing character escapes. Whoever is on the same location as a fleeing one may attack them.
 */
export function moveParticipant(s: ChaseState, name: string, steps: number, lost = 0): ChaseState {
  const last = s.luoghi.length - 1;
  return {
    ...s,
    ordine: s.ordine.map((p) => {
      if (!sameName(p.nome, name) || p.fuori) return p;
      const posizione = Math.max(0, p.posizione + steps);
      const escaped = p.ruolo === "fugge" && posizione > last;
      return { ...p, posizione: Math.min(posizione, last), debito: lost > 0 ? lost : undefined, ...(escaped ? { fuori: "scappato" as const } : {}) };
    }),
  };
}

/** The chase is over when no one flees any more or no one pursues any more. */
export function chaseOver(s: ChaseState): "scappati" | "presi" | null {
  const active = s.ordine.filter((p) => !p.fuori);
  if (!active.some((p) => p.ruolo === "fugge")) return s.ordine.some((p) => p.ruolo === "fugge" && p.fuori === "preso") ? "presi" : "scappati";
  if (!active.some((p) => p.ruolo === "insegue")) return "scappati";
  return null;
}

const TIPO_IT = { pg: "PG", png: "PNG del party", nemico: "PNG" };

/** The line of locations, with who is where and the obstacles between them. */
export function renderTrack(s: ChaseState): string {
  return s.luoghi.map((l, i) => {
    const here = s.ordine.filter((p) => !p.fuori && p.posizione === i).map((p) => p.nome);
    const ob = l.ostacolo && i < s.luoghi.length - 1 ? ` —[${l.ostacolo.tipo}: ${l.ostacolo.descrizione}, prova ${l.ostacolo.prova}${l.ostacolo.pf ? `, ${l.ostacolo.pf} PF` : ""}]→` : i < s.luoghi.length - 1 ? " →" : "";
    return `${i}. ${l.nome}${here.length ? ` [${here.join(", ")}]` : ""}${ob}`;
  }).join(" ");
}

/** The <fase> block in a chase. */
export function renderChase(s: ChaseState, resolve: { nome: string }[], waitingFor: { nome: string } | null): string {
  const who = (p: ChaseParticipant) => `${p.nome} (${TIPO_IT[p.tipo]}, ${p.ruolo === "fugge" ? "fugge" : "insegue"}, DES ${p.des}, MOV ${p.mov}${p.fuori ? `, ${p.fuori}` : `, ${movementActions(s, p.nome)} azioni di movimento`})`;
  if (s.fase === "velocita") {
    const pending = speedPending(s);
    return [
      "Inseguimento: tiro di velocità. Chi è a piedi tira COS (Costituzione), chi guida tira Drive Auto: estremo +1 MOV, fallimento -1 MOV per tutto l'inseguimento.",
      `Partecipanti: ${s.ordine.map(who).join("; ")}.`,
      pending.length ? `Aspettano ancora il tiro: ${pending.map((p) => p.nome).join(", ")}. Chiedi il tiro ai PG; i PNG e i nemici li tira il sistema.` : "",
      "Se chi fugge risulta più veloce di tutti gli inseguitori, scappa e l'inseguimento non si gioca; altrimenti si parte con gli inseguitori a due luoghi di distanza.",
    ].filter(Boolean).join("\n");
  }
  return [
    `Inseguimento in corso, round ${s.round}. Ordine per DES (lo tiene il sistema): ${s.ordine.map((p, i) => `${i === s.indice ? "▶ " : ""}${who(p)}`).join(" → ")}.`,
    `Luoghi: ${renderTrack(s)}`,
    "Nel suo turno ognuno spende le sue azioni di movimento: 1 azione per luogo; davanti a un pericolo può spendere 1 o 2 azioni per avere 1 o 2 dadi bonus sulla prova; se fallisce perde 1D3 azioni (ed eventuali danni). Una barriera blocca finché non la supera o la rompe. Attaccare costa 1 azione e si può solo nello stesso luogo (le armi da fuoco anche a distanza). In un inseguimento i tiri non si forzano.",
    resolve.length ? `In questo turno risolvi, in quest'ordine: ${resolve.map((x) => x.nome).join(", ")}: per ognuno "movimenti" con quanti luoghi avanza.` : "",
    waitingFor ? `Poi tocca a ${waitingFor.nome}: fermati lì, descrivi cosa ha davanti e chiedigli cosa fa. Non decidere la sua azione.` : "",
    "L'inseguimento finisce quando chi fugge esce dall'ultimo luogo, viene preso o si arrende, o gli inseguitori rinunciano: allora metti inseguimento.azione = \"finisce\".",
  ].filter(Boolean).join("\n");
}
