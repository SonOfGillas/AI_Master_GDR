// Phase 5: Plan → Narrate (plan 10.2, 10.5, 11.2, 11.3), with Riccardo's additions of 20/12/2026: the
// planner judges the action (it may refuse it, or make it nearly impossible), decides when to change
// scene, and plays the party's NPCs. PCs' rolls stay buttons for their players (Luck and pushing).

import { CutSchema } from "./alternate";
import { KINDS, kindOf } from "./onstage";
import { ROLES, roleOf } from "./stakes";
import { likeness } from "./whereabouts";
import { InnerSchema, innerLines, settleInner } from "./inner";
import { AttitudesSchema, stanceLines } from "./stance";
import { LongSchema } from "./busy";
import { DatesSchema } from "./dates";
import { PlotSchema } from "./hooks";
import { GuideSchema, proposes, StepSchema, TIE } from "./threads";
import { z } from "zod";
import { SPECIAL_EFFECTS } from "./wounds";
import { CONDITIONS, type Condition } from "./attack";

import type { Rng } from "../dice/rng";
import { initiativeLines } from "./npcs";
import { clip } from "./prep";
import { ladderText } from "./ladder";
import { readClock, sayTime } from "./clock";

export type PlanMode = "always" | "auto" | "off";
export const PLAN_MODES: PlanMode[] = ["always", "auto", "off"];

/** 10.7 and 11.3: planner cold and structured, narrator warm (lowered if it plays the players' PCs). */
// 2000 was reached on 23/12/2026 (the tail of the plan was lost), 2800 too in a trial with three companions acting.
export const PLANNER = { temperature: 0.3, maxTokens: 4_600 } as const;
export const NARRATOR = { temperature: 0.9, maxTokens: 700 } as const;

/** 10.2 point 6: words that make the auto mode plan. */
export const AUTO_WORDS = ["attacco", "attacca", "colpisco", "sparo", "provo a", "cerco di", "convinco", "lancio", "scasso", "mi nascondo", "fuggo", "scappo", "rubo", "minaccio", "mento"];

// Too long is shortened, never rejected (as in prep.ts).
const S = (n = 400) => z.string().trim().transform((x) => clip(x, n));
const List = <T extends z.ZodTypeAny>(t: T, max: number) => z.array(t).transform((xs) => xs.slice(0, max)).default([]);
/** A wrong item disappears without spoiling the plan. */
const Each = <T extends z.ZodTypeAny>(t: T, max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => { const r = t.safeParse(x); return r.success ? [r.data as z.infer<T>] : []; }).slice(0, max));
const Cond = z.string().trim().regex(/^(sempre|successo:n\d|fallimento:n\d)$/, "sempre, successo:n1 o fallimento:n1").default("sempre");

export const TurnPlanSchema = z.object({
  valutazione: z.object({
    esito: z.enum(["procedi", "rifiuta", "difficile"]),
    motivo: S(400).default(""),
    // With "rifiuta": what the Master says to the player, out of the story, kindly.
    messaggio: S(800).default(""),
  }),
  cambio_scena: z.object({ serve: z.boolean().default(false), verso: S(20).default(""), motivo: S(300).default("") }).default({ serve: false, verso: "", motivo: "" }),
  intento_scena: S(300).default(""),
  continuita: List(S(300), 6),
  regole: List(z.object({ tema: S(80), decisione: S(300) }), 4),
  // PCs: the player rolls (a button). "prova" is a skill or characteristic, with difficulty and dice.
  // "chi": "tutti" asks the same roll of every PC with the actor (a corpse: Sanity; a noise: Listen).
  // "scopo": what the roll decides (Riccardo, 22/12/2026: "devi essere chiaro su cosa ogni tiro comporta").
  // "scoperta": what a success would find: never shown before the roll (spoilers.ts; Riccardo, 23/12/2026).
  richieste_tiro: List(z.object({ chi: S(40), prova: S(100), scopo: S(120).optional(), scoperta: S(300).optional(),
    /** Decided before the dice (stakes.ts; Riccardo, 28/12/2026). For the Master only: the player learns them from the result. */
    perche: S(200).optional().catch(undefined), se_riesce: S(300).optional().catch(undefined), se_fallisce: S(300).optional().catch(undefined), /** What an excellent result adds. */ se_benissimo: S(300).optional().catch(undefined) }), 8),
  /** Why each secondary person or thing is in the scene, and what it leads to (stakes.ts). For the Master only. */
  scopi: Each(z.object({ nome: S(80).pipe(z.string().min(1)), tipo: z.preprocess(kindOf, z.enum(KINDS)), /** Of the story, or only background. */ ruolo: z.preprocess(roleOf, z.enum(ROLES).optional()), perche: S(200).catch("").default(""), /** Why it is here and now (onstage.ts). */ coerenza: S(240).catch("").default(""), porta_a: S(200).catch("").default(""), /** What makes them speak to the players, if they do. */ spunto: S(200).catch("").default(""), stato: z.enum(["aperto", "servito", "via"]).catch("aperto").default("aperto"), /** The thread and the beat it serves (threads.ts). */ ...TIE }), 8),
  /** What takes an hour or more is asked about before it is done (busy.ts). */
  attivita_lunga: LongSchema,
  /** What is agreed for an hour, and what has become of it (dates.ts). */
  appuntamenti: DatesSchema,
  /** Whether the story moves, and what the players have missed (hooks.ts). */
  trama: PlotSchema,
  /** The beat of the story that happens now (threads.ts). */
  tappa: StepSchema,
  /** How the answer gives the word back. */
  guida: GuideSchema,
  /** After a roll: what each one changes now, something the players do not know yet (repeats.ts; 23/12/2026). */
  esiti_tiri: List(z.object({ chi: S(60), prova: S(100).default(""), esito: S(80).default(""), cosa_cambia: S(400).default("") }), 8),
  /** Every PC's play changes the scene, roll or not (Riccardo, 23/12/2026: "priorità assoluta"); checked in repeats.ts. */
  giocate: List(z.object({
    chi: S(60), fa: S(160).catch("").default(""), cosa_cambia: S(400).default(""),
    /** Its step in the turn (ladder.ts): the same number = together. */
    quando: z.coerce.number().int().min(1).max(12).catch(1).default(1),
    /** The PC whose roll it needs: told after it. */
    aspetta: S(60).catch("").default(""),
    /** Why this one alone cannot be done, when others act too. */
    impossibile: S(300).catch("").default(""),
  }), 14),
  /** Every action of this turn waits for its roll: the Master asks the rolls first and narrates after (22/12/2026). */
  attendi_tiri: z.boolean().catch(false).default(false),
  /** Concrete details of the place and the moment, from the scenario, for the narrator (22/12/2026). */
  dettagli: List(S(300), 8),
  /** What a PC feels, remembers or longs for (inner.ts). */
  sentire: InnerSchema,
  /** How those who speak or act stand now, and what they had said (stance.ts). */
  atteggiamenti: AttitudesSchema,
  // 16.8 point 4: labels from <handout> or <mappe> the players get in this turn: they see the image.
  mostra: List(S(120), 3),
  reazioni: List(z.object({ chi: S(40), attaccante: S(60), arma: z.enum(["mischia", "fuoco"]), valore: z.coerce.number().int().min(1).max(100) }), 2),
  // Party NPCs: the server rolls for them before the narration.
  prove_png: List(z.object({ id: z.string().trim().regex(/^n\d$/), chi: S(40), prova: S(100) }), 3),
  effetti: List(z.object({ chi: S(40), campo: S(100), op: z.enum(["delta", "set"]), valore: z.union([z.string().trim().max(40), z.number()]), condizione: Cond, motivo: S(200) }), 6),
  // Attacks (Riccardo, 20/12/2026: no to-hit or damage rolls): the server asks the PCs' to-hit roll,
  // rolls for party NPCs and enemies, then rolls the damage and takes the HP off.
  attacchi: List(z.object({
    attaccante: S(60),
    bersaglio: S(60),
    arma: S(60).default("a mani nude"),
    abilita: S(60).default(""),
    /** The attacker's skill value, for enemies (from their stats). */
    valore: z.coerce.number().int().min(1).max(100).optional().catch(undefined),
    danno: S(40).default("1d3+db"),
    tipo: z.enum(["mischia", "fuoco", "manovra", "ambiente"]).optional().catch(undefined),
    // Firearms (rulebook pp. 112–113): range and the conditions that give bonus or penalty dice.
    distanza: z.enum(["bruciapelo", "base", "lunga", "molto_lunga"]).catch("base"),
    condizioni: z.array(z.enum(CONDITIONS as [Condition, ...Condition[]])).catch([]),
    automatica: z.boolean().catch(false),
    /** Full auto (p. 113): the bullets the shooter fires at this target this round (0: one shot). For enemies. */
    colpi: z.coerce.number().int().min(0).max(300).catch(0),
    /** A weapon that fires only short bursts of 2 or 3 bullets (0: not that kind). */
    raffica_fissa: z.coerce.number().int().min(0).max(3).catch(0),
    /** Meters between this target and the previous one of the same shooter's full auto. */
    metri_tra_bersagli: z.coerce.number().int().min(0).max(100).optional().catch(undefined),
    malfunzionamento: z.coerce.number().int().min(1).max(100).catch(100),
    // A fighting maneuver (p. 105): its goal, and the Builds compared.
    manovra: S(80).default(""),
    /** The target catches fire: the damage it takes every round until put out ("1d6" for a torch, rulebook p. 123). */
    incendia: S(20).default(""),
    /** Rounds the firearm holds, when the sheet or the scenario says (a revolver 6, a pistol 8). */
    caricatore: z.coerce.number().int().min(1).max(200).optional().catch(undefined),
    corporatura_bersaglio: z.coerce.number().int().min(-2).max(20).optional().catch(undefined),
    /** How an enemy target defends against a blow or a maneuver. */
    difesa: z.object({
      scelta: z.enum(["schiva", "contrattacca", "nessuna"]).catch("schiva"),
      valore: z.coerce.number().int().min(1).max(100).catch(30),
      danno: S(40).default("1d3"),
    }).optional().catch(undefined),
  }), 8),
  /** What each enemy in its slot does when it does not attack: flees, surrenders, hides, reloads. */
  azioni_nemici: List(z.object({ chi: S(60), cosa: S(200) }), 6),
  /** First Aid or Medicine on a party member (rulebook p. 120): the server asks the roll and heals. */
  cure: List(z.object({ chi: S(60), paziente: S(60), abilita: S(40).default("First Aid") }), 3),
  /** Spells cast in this turn (rulebook pp. 176–178): the server pays the costs and asks the casting roll. */
  incantesimi: List(z.object({
    chi: S(60), incantesimo: S(80),
    pm: z.coerce.number().int().min(0).max(100).catch(0),
    /** Permanent POW the spell costs (Bless Blade 5, Elder Sign 10): a sheet change the admin approves. */
    pot: z.coerce.number().int().min(0).max(100).catch(0),
    /** A spell that works on a percentage (Call Deity: the magic points spent): the server rolls 1D100. */
    probabilita: z.coerce.number().int().min(0).max(100).catch(0),
    /** A casting time longer than a round (minutes, an hour, a day): not cast in a fight (p. 177). */
    tempo_lungo: z.boolean().catch(false),
    san: S(20).default(""),
    primo_lancio: z.boolean().catch(false),
    bersaglio: S(60).default(""),
    danno: S(40).default(""),
    pow_bersaglio: z.coerce.number().int().min(1).max(300).optional().catch(undefined),
    effetto: S(200).default(""),
  }), 3),
  /** Who is no longer burning in this turn (rolled on the ground, doused with water). */
  spegne: List(S(60), 6),
  /** Who reloads a firearm in this turn: the server counts the rounds (ammo.ts). */
  ricariche: List(S(60), 6),
  // Combat turns (combat.ts): the server orders by DEX and keeps the turns; the planner says when.
  combattimento: z.object({
    azione: z.enum(["nessuna", "inizia", "finisce"]).catch("nessuna"),
    // A firearm already in hand when the fight starts shoots at DEX +50 (rulebook p. 112).
    combattenti: List(z.object({ nome: S(60), des: z.coerce.number().int().min(1).max(300).catch(50), arma_pronta: z.boolean().catch(false).default(false) }), 12),
    /** Who leaves the fight in this turn: fled, out of reach, gone. */
    escono: List(S(60), 8),
  }).default({ azione: "nessuna", combattenti: [], escono: [] }),
  // Chases (rulebook chapter 7; chase.ts): the planner starts and ends them, the server keeps the rest.
  inseguimento: z.object({
    azione: z.enum(["nessuna", "inizia", "finisce"]).catch("nessuna"),
    partecipanti: List(z.object({
      nome: S(60), ruolo: z.enum(["fugge", "insegue"]).catch("insegue"),
      des: z.coerce.number().int().min(1).max(300).catch(50), mov: z.coerce.number().int().min(1).max(30).catch(8),
      veicolo: S(40).default(""),
    }), 10),
    luoghi: List(z.object({
      nome: S(60),
      ostacolo: z.object({ tipo: z.enum(["pericolo", "barriera"]).catch("pericolo"), descrizione: S(120), prova: S(40), pf: z.coerce.number().int().min(0).max(200).catch(0) }).optional().catch(undefined),
    }), 10),
  }).default({ azione: "nessuna", partecipanti: [], luoghi: [] }),
  /** In a chase, how many locations each one who acts moves, and the movement actions lost to a hazard. */
  movimenti: List(z.object({ chi: S(60), luoghi: z.coerce.number().int().min(-3).max(10).catch(0), azioni_perse: z.coerce.number().int().min(0).max(3).catch(0) }), 10),
  // Enemies entering a fight, with their HP from the scenario's stats: the server keeps the count.
  nemici: List(z.object({
    nome: S(60), pf_max: z.coerce.number().int().min(1).max(500), des: z.coerce.number().int().min(1).max(300).optional().catch(undefined), note: S(120).default(""),
    // Armour and specials from the creature's stats (rulebook p. 108): the server applies them to the damage.
    armatura: z.coerce.number().int().min(0).max(50).catch(0).default(0),
    speciali: List(z.object({ contro: S(40), effetto: z.enum(SPECIAL_EFFECTS) }), 6),
  }), 6),
  azioni_png_party: List(z.object({ chi: S(60), cosa_fa: S(300) }), 4),
  /** What NPCs do of their own accord, with an aim and a result (npcs.ts). */
  iniziative: Each(z.object({
    chi: S(60).pipe(z.string().min(1)), ruolo: z.enum(["aiuta", "ostacola", "per_se"]).catch("per_se"), vuole: S(200).default(""), fa: S(300).pipe(z.string().min(1)),
    cosa_cambia: S(300).default(""), prova: z.string().trim().regex(/^n\d$/).optional().catch(undefined), se_fallisce: S(300).default(""), prossimo_passo: S(200).default(""),
    /** The step of the agenda is finished (npcs.ts). */
    passo_compiuto: z.boolean().catch(false).default(false),
  }), 5),
  /** Meanwhile, elsewhere: what the plot's characters are doing out of the players' sight. For the Master only. */
  fuori_scena: Each(z.object({ chi: S(60).pipe(z.string().min(1)), fa: S(250).default(""), passo_compiuto: z.boolean().catch(false).default(false), bloccato: S(200).default("") }), 5),
  png: List(z.object({ nome: S(60), obiettivo: S(200).default(""), tono: S(120).default(""), reazione: S(220).catch("").default("") }), 5),
  battute: z.array(z.object({ testo: S(400), condizione: Cond })).min(1, "almeno una battuta").transform((xs) => xs.slice(0, 10)),
  /** How long this turn takes in the story (clock.ts): the server does the sums. */
  tempo: z.preprocess((v) => (v && typeof v === "object" ? v : {}), z.object({
    adesso: S(30).catch("").default(""), fino_a: S(30).catch("").default(""),
    minuti: z.preprocess((v) => (v === null || v === undefined || v === "" || !(Number(v) >= 0) ? null : Number(v)), z.number().nullable()).default(null),
  })),
  /** How the answer gives the word back to the players: nothing they do not know. */
  invito: S(500).catch("").default(""),
  /** With the party divided: the scene goes to another group (alternate.ts). */
  stacco: CutSchema,
  rivela: List(S(300), 5),
  non_rivelare: List(S(300), 6),
  stile: z.object({ apertura: S(80).default(""), chiusura: S(80).default(""), lunghezza: HowLong() }).default({ apertura: "", chiusura: "", lunghezza: 5 }),
});
export type TurnPlan = z.infer<typeof TurnPlanSchema>;

export function parseTurnPlan(raw: unknown): { ok: true; value: TurnPlan } | { ok: false; error: string } {
  const r = TurnPlanSchema.safeParse(raw);
  if (r.success) return { ok: true, value: settleInner(r.data) };
  return { ok: false, error: r.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

// ======================= variety (10.5) =======================

/**
 * The length of the Master's answer, 1 to 7, chosen by the planner turn by turn (Riccardo, 22/12/2026: "in
 * alcune sequenze servono risposte molto brevi … altre devono essere molto lunghe … un valore numerico da 1 a
 * 7", then "metti i livelli fino a 10"). 5 by default; the old names it may still write map onto the scale.
 */
export const LENGTH_ALIASES: Record<string, number> = {
  minima: 1, cortissima: 1, corta: 2, corto: 2, breve: 3, short: 3, media: 5, medio: 5, medium: 5, normale: 5, lunga: 8, lungo: 8, long: 8, massima: 10, lunghissima: 10,
};
/** How long the telling should be, 1 to 10, in both games. */
export function HowLong() {
  return z.preprocess((v) => LENGTH_ALIASES[String(v).trim().toLowerCase()] ?? v, z.coerce.number().int().min(1).max(10)).catch(5).default(5);
}
/**
 * Not a fixed limit (Riccardo, 22/12/2026: "la cosa importante è che non vi sia un limite fisso … se ci sono poche
 * cose narra poche cose, ma se è una scena nuova o una sequenza in cui i personaggi fanno tante cose bisogna
 * descriverle tutte"): the words are a guide, and maxTokens only a safety net well above them.
 */
export const LENGTH_LIMIT: Record<number, { text: string; maxTokens: number }> = {
  1: { text: "una riga, una ventina di parole", maxTokens: 400 },
  2: { text: "un paio di righe, una cinquantina di parole", maxTokens: 600 },
  3: { text: "qualche riga, circa 80 parole", maxTokens: 800 },
  4: { text: "circa 120 parole", maxTokens: 1000 },
  5: { text: "circa 160 parole", maxTokens: 1200 },
  6: { text: "circa 200 parole", maxTokens: 1400 },
  7: { text: "circa 260 parole", maxTokens: 1600 },
  8: { text: "circa 330 parole", maxTokens: 1900 },
  9: { text: "circa 420 parole", maxTokens: 2200 },
  10: { text: "circa 550 parole o più", maxTokens: 2600 },
};

export const OPENINGS = ["azione in corso", "battuta di un PNG", "dettaglio sensoriale insolito", "reazione dell'ambiente", "salto temporale breve", "focus su un altro PG presente"];
/** All of them end on the players (Riccardo, 23/12/2026): the way changes, the invitation is always there. */
export const CLOSINGS = [
  "un PNG chiede al PG che cosa vuole fare", "qualcosa a portata di mano su cui agire subito", "un PNG propone e aspetta la risposta del PG",
  "un'urgenza che chiede una reazione", "una scelta tra due strade che i PG conoscono già", "il Master chiede al PG che cosa fa",
];
export const COMPLICATIONS: [string, number][] = [["nessuna", 50], ["sociale", 10], ["ambiente", 10], ["tempo", 10], ["risorse", 10], ["rivelazione", 10]];

export interface Constraints {
  apertura: string;
  chiusura: string;
  complicazione: string;
}

/** The server, not the model, picks opening, closing and complication; recent ones are excluded. */
export function pickConstraints(rng: Rng, recent: Constraints[]): Constraints {
  const pick = (all: string[], used: string[]) => {
    const free = all.filter((x) => !used.includes(x));
    const from = free.length ? free : all;
    return from[rng.die(from.length) - 1]!;
  };
  const roll = rng.die(100);
  let acc = 0;
  let complicazione = "nessuna";
  for (const [name, w] of COMPLICATIONS) {
    acc += w;
    if (roll <= acc) {
      complicazione = name;
      break;
    }
  }
  return {
    apertura: pick(OPENINGS, recent.slice(0, 4).map((c) => c.apertura)),
    chiusura: pick(CLOSINGS, recent.slice(0, 4).map((c) => c.chiusura)),
    complicazione,
  };
}

export function renderConstraints(c: Constraints): string {
  return [
    `Apertura: ${c.apertura}`,
    `Chiusura: ${c.chiusura}`,
    `Complicazione: ${c.complicazione}${c.complicazione === "nessuna" ? "" : " (introducila se l'azione lo permette, senza annullare ciò che il PG ha dichiarato)"}`,
  ].join("\n");
}

/** 10.2 point 6: the auto mode plans for risky actions, in combat, and after a roll was asked. */
export function autoNeedsPlanner(action: string, combat: boolean, lastAskedRoll: boolean): boolean {
  const a = action.toLowerCase();
  return combat || lastAskedRoll || AUTO_WORDS.some((w) => a.includes(w));
}

/** NPC check outcomes by id, for the branches of the plan. */
export type CheckOutcomes = Record<string, boolean>;

const holds = (cond: string, outcomes: CheckOutcomes) => {
  if (cond === "sempre") return true;
  const [kind, id] = cond.split(":");
  if (!(id! in outcomes)) return false;
  return kind === "successo" ? outcomes[id!] === true : outcomes[id!] === false;
};

/** 11.2: before the narrator, the beats of the branches that did not happen are removed. */
export function narratorPlan(plan: TurnPlan, outcomes: CheckOutcomes, later: string[] = [], background: string[] = []): string {
  const ladder = ladderText(plan.giocate);
  // While a roll is open, the Master's intent and what "may be revealed" would tell its outcome (23/12/2026).
  const waiting = plan.richieste_tiro.length > 0;
  const lines = [
    ...plan.scopi.filter((s) => s.spunto && s.stato !== "via").map((s) => `Se ${s.nome} parla ai PG è per questo, e si capisce da ciò che dice: ${s.spunto}`),
    background.length ? `Solo sfondo (poche parole di passaggio, mai al centro, mai in chiusura): ${background.join(", ")}` : "",
    !waiting && plan.intento_scena && `Intento della scena: ${plan.intento_scena}`,
    plan.esiti_tiri.length ? `ESITI DEI TIRI (la novità di questo turno: racconta prima questi, chiaramente):\n${plan.esiti_tiri.map((e) => `  · ${e.chi}${e.prova ? `, ${e.prova}` : ""}${e.esito ? `: ${e.esito}` : ""}. Cosa cambia: ${e.cosa_cambia}`).join("\n")}` : "",
    ladder ? `SCALETTA DELLE GIOCATE (succedono in quest'ordine: raccontale tutte, nominando chi le fa, ognuna con la reazione che ottiene):\n${ladder}` : plan.giocate.length ? `COSA CAMBIA CON OGNI GIOCATA (deve vedersi nel racconto):\n${plan.giocate.map((g) => `  · ${g.chi}: ${g.cosa_cambia}`).join("\n")}` : "",
    plan.dettagli.length ? `Dettagli nuovi, da usare solo se servono:\n${plan.dettagli.map((d) => `  · ${d}`).join("\n")}` : "",
    ...plan.battute.filter((b) => holds(b.condizione, outcomes)).map((b) => `- ${b.testo}`),
    ...stanceLines(plan.atteggiamenti).map((x) => `- ${x}`),
    ...innerLines(plan.sentire).map((x) => `- ${x}`),
    plan.iniziative.length ? `INIZIATIVE DEI PNG (azioni vere, da raccontare per intero con ciò che cambiano):\n${initiativeLines(plan, outcomes).join("\n")}` : "",
    ...plan.azioni_png_party.map((a) => `- ${a.chi} (PNG del party): ${a.cosa_fa}`),
    plan.png.length ? `PNG: ${plan.png.map((n) => `${n.nome}${n.obiettivo ? `, vuole ${n.obiettivo}` : ""}${n.tono ? `, tono ${n.tono}` : ""}`).join("; ")}` : "",
    !waiting && plan.rivela.length ? `Si può rivelare: ${plan.rivela.join("; ")}` : "",
    plan.non_rivelare.length ? `Non rivelare: ${plan.non_rivelare.join("; ")}` : "",
    plan.continuita.length ? `Da non contraddire (i giocatori lo sanno già: non raccontarlo): ${plan.continuita.join("; ")}` : "",
    plan.richieste_tiro.length ? `Tiri da fare dopo questo messaggio: ${plan.richieste_tiro.map((r) => `${r.chi}, ${r.prova}${r.scopo ? ` (${r.scopo})` : ""}`).join("; ")}. Prima si tira, poi si racconta: non descrivere la giocata di chi deve tirare né il suo esito; al massimo mezza riga che dice che ci prova. La racconterai dopo il tiro, una volta sola. Non far capire che c'è qualcosa da scoprire, e non dire che cosa succede se il tiro riesce o fallisce.` : "",
    later.length ? `Aspettano il tiro di un altro, e la loro giocata si racconta dopo: ${later.join(", ")}. Adesso non dire che cosa fanno.` : "",
    plan.mostra.length ? `I giocatori ricevono ora da vedere: ${plan.mostra.join("; ")}. Il sistema mostra loro l'immagine: racconta come lo ottengono, senza ricopiarne il testo.` : "",
    plan.reazioni.length ? `C'è un attacco: ${plan.reazioni.map((r) => `${r.attaccante} attacca ${r.chi}`).join("; ")}. Racconta fino al colpo, senza dire se va a segno: il giocatore sceglie come reagire.` : "",
    // An instruction, not a heading: on the 50-turn bench the narrator copied "Reazione dell'ambiente:" into the text.
    !waiting && !plan.reazioni.length && plan.invito ? `ULTIMO CAPOVERSO, ${proposes(plan.guida) ? "LA PROPOSTA DEL MASTER AI GIOCATORI, chiara, come si fa al tavolo" : "L'INVITO A GIOCARE"} (con parole tue, breve, finisce con una domanda al PG; se non torna con ciò che è successo sopra, cambialo): ${plan.invito}` : "",
    `Come aprire (senza nominarlo): ${plan.stile.apertura || "libero"}. Come chiudere (senza nominarlo): ${plan.stile.chiusura || "libero"}. Lunghezza indicativa: ${plan.stile.lunghezza} su 10, ${LENGTH_LIMIT[plan.stile.lunghezza]!.text}. È un'indicazione, non un limite: racconta tutto ciò che il piano e le azioni dei giocatori richiedono, e niente di più.`,
  ];
  return lines.filter((l): l is string => typeof l === "string" && l !== "").join("\n");
}

export function effectApplies(e: TurnPlan["effetti"][number], outcomes: CheckOutcomes): boolean {
  return holds(e.condizione, outcomes);
}

// ======================= who is where (Riccardo, 20/12/2026) =======================
// The world state keeps, for every party member, where and when they are ("posizione.<slug>":
// {chi, luogo, momento}); for every place, who else is around ("intorno.<slug>": [{nome} | {gruppo, quanti}]).

interface Position { chi: string; luogo: string; momento?: string }
interface Around { nome?: string; gruppo?: string; quanti?: number | string; note?: string }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The <presenze> block: the party grouped by place and time, who is around each place, and whether
 * the party is split (the Master then alternates between the groups). Party members without a position
 * are listed as such, so the model never guesses.
 */
export function renderPresence(world: Record<string, unknown>, party: { name: string; npc: boolean }[], actorName: string | null): { text: string; split: boolean } {
  const positions: Position[] = [];
  const around = new Map<string, Around[]>();
  for (const [k, v] of Object.entries(world)) {
    if (k.startsWith("posizione.") && v && typeof v === "object" && !Array.isArray(v)) {
      const p = v as Partial<Position>;
      if (typeof p.chi === "string" && typeof p.luogo === "string") positions.push({ chi: p.chi, luogo: p.luogo, momento: typeof p.momento === "string" ? p.momento : undefined });
    } else if (k.startsWith("intorno.") && Array.isArray(v)) {
      around.set(norm(k.slice("intorno.".length)), v.filter((x): x is Around => !!x && typeof x === "object"));
    }
  }
  // With the story's clock the time is the server's, not the archivist's words.
  const clock = readClock(world);
  const posOf = (name: string) => positions.find((p) => norm(p.chi) === norm(name)) ?? positions.find((p) => likeness(p.chi, name) > 0) ?? positions.find((p) => norm(p.chi).split(" ")[0] === norm(name).split(" ")[0]);
  // One group per place. Two wordings of the same place ("tunnel sotto la cantina" and "Tunnel sotto la
  // cantina, presso il foro nel muro") are one group: the words of the shorter all appear in the longer
  // (live test, 20/12/2026: the party showed as split). The time does not split the party: when the
  // wordings differ, the Master sees each one.
  const groups: { luogo: string; words: Set<string>; places: string[]; times: string[]; who: string[] }[] = [];
  const unknown: string[] = [];
  for (const m of party) {
    const label = `${m.name}${m.npc ? " (PNG del party)" : ""}`;
    const p = posOf(m.name);
    if (!p) {
      unknown.push(label);
      continue;
    }
    const words = placeWords(p.luogo);
    let g = groups.find((x) => samePlace(x.words, words));
    if (!g) {
      g = { luogo: p.luogo, words, places: [], times: [], who: [] };
      groups.push(g);
    } else if (words.size > g.words.size) {
      g.luogo = p.luogo; // the most detailed wording
      g.words = words;
    }
    g.places.push(p.luogo);
    const when = clock ? (clock.chi[m.name] ? sayTime(clock.chi[m.name]!) : "") : p.momento;
    if (when && !g.times.some((t) => norm(t) === norm(when))) g.times.push(when);
    g.who.push(label);
  }
  const fallbackPlace = typeof world["scena.luogo"] === "string" ? String(world["scena.luogo"]) : null;
  const lines: string[] = [];
  const split = groups.length > 1;
  if (split) lines.push(`IL PARTY È DIVISO in ${groups.length} gruppi. Gestisci un gruppo alla volta e alterna la scena tra i gruppi; non mescolare quello che vede o sente un gruppo con l'altro.`);
  let i = 0;
  for (const g of groups) {
    i++;
    // Party members are in the groups, not among the people around.
    const aroundKey = [...around.keys()].find((k) => g.places.some((pl) => norm(pl) === k)) ?? [...around.keys()].find((k) => samePlace(placeWords(k), g.words));
    const here = (aroundKey ? around.get(aroundKey)! : []).filter((a) => !a.nome || !party.some((m) => norm(m.name) === norm(a.nome!)));
    const actorHere = actorName && g.who.some((w) => norm(w).startsWith(norm(actorName)));
    const when = g.times.length === 1 ? `, ${g.times[0]}` : g.times.length > 1 ? ` (momenti scritti in modo diverso: ${g.times.join(" / ")}; se non è lo stesso momento, trattali come gruppi separati)` : "";
    lines.push(`${split ? `Gruppo ${i}` : "Party"}${actorHere ? " (qui agisce il PG di questo turno)" : ""}: ${g.who.join(", ")} — ${g.luogo}${when}`);
    lines.push(`  Intorno: ${here.length ? here.map(aroundText).join("; ") : "nessun altro registrato"}`);
  }
  if (unknown.length) lines.push(`Posizione non registrata: ${unknown.join(", ")}${fallbackPlace ? ` (ultimo luogo della scena: ${fallbackPlace})` : ""}. Dalla al primo momento utile.`);
  return { text: lines.join("\n"), split };
}

const PLACE_STOP = new Set(["della", "dello", "delle", "degli", "dalla", "dalle", "nella", "nelle", "nello", "sulla", "sulle", "sotto", "sopra", "presso", "dentro", "fuori", "verso", "lato", "vicino", "accanto", "davanti", "dietro", "subito", "dopo", "prima", "quella", "quello", "questa", "questo"]);

/** The words that name a place, lightly stemmed ("cantina" and "cantine" match). */
export function placeWords(place: string): Set<string> {
  return new Set(
    norm(place).replace(/_/g, " ").split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !PLACE_STOP.has(w))
      .map((w) => (w.length > 4 ? w.slice(0, -1) : w)),
  );
}

/** Same place: every word of the shorter wording is in the longer one. */
export function samePlace(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return a.size === b.size;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  return [...small].every((w) => big.has(w));
}

function aroundText(a: Around): string {
  if (a.nome) return `${a.nome}${a.note ? ` (${a.note})` : ""}`;
  const n = a.quanti === undefined || a.quanti === "" ? "" : `${a.quanti} `;
  return `${n}${a.gruppo ?? "persone"}${a.note ? ` (${a.note})` : ""} [generici]`;
}
