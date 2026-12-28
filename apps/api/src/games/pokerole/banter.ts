import { z } from "zod";
import type { Battle, Event } from "./battle";

// Words and deeds in the middle of a battle (Riccardo, 28/12/2026; docs/PIANO_POKEROLE.md, 27): what one says beside a
// move, what a trainer tries that is not a move, what the opponent says when it matters. The dice and what they change
// are the engine's: the model only picks from closed lists.

/** Lines a round for each player, and how long. */
export const LINES_A_ROUND = 2;
export const LINE_CHARS = 200;
export const TRY_CHARS = 300;
/** Ideas a player may put to the Master in one round. */
export const ASKS_A_ROUND = 3;

export const EFFECTS = ["slancio", "disturbo", "attira", "riparo", "scuote", "resa", "scena"] as const;
export type Effect = (typeof EFFECTS)[number];
export const RISKS = ["scoperto", "ira", "niente"] as const;
export type Risk = (typeof RISKS)[number];
/** For the model: what each one is. */
export const EFFECT_HELP: Record<Effect, string> = {
  slancio: "un Pokémon amico (\"su\") prende coraggio o un vantaggio: più preciso nella prossima mossa",
  disturbo: "un avversario (\"contro\") è distratto o ostacolato: meno preciso nella prossima mossa",
  attira: "gli avversari se la prendono con il Pokémon in \"su\", al posto dei compagni",
  riparo: "il Pokémon in \"su\" ha qualcosa davanti che lo copre",
  scuote: "il Pokémon in \"su\" torna in sé: finisce la confusione o l'infatuazione",
  resa: "l'altra parte si offre di smettere",
  scena: "cambia qualcosa nella scena o fra le persone, senza vantaggi nella lotta",
};
/** For the player, before the dice. */
export const effectText = (e: Effect, on: string): string => ({
  slancio: `2 dadi in più alla prossima mossa di ${on}`, disturbo: `2 dadi in meno alla prossima mossa di ${on}`, attira: `per questo round i colpi vanno su ${on}`,
  riparo: `${on} al riparo: difese +1`, scuote: `${on} torna in sé`, resa: "l'altra parte si offre di smettere", scena: "cambia la scena, non i numeri della lotta",
})[e];
export const riskText = (r: Risk, own: string, foe: string): string => ({ scoperto: `1 dado in meno alla prossima mossa di ${own}`, ira: `1 dado in più alla prossima mossa di ${foe}`, niente: "l'azione è sprecata" })[r];

const text = (n: number) => z.string().trim().transform((s) => s.slice(0, n)).catch("").default("");
export const TrySchema = z.object({
  possibile: z.boolean().catch(true).default(true), perche: text(240),
  attributo: text(40), abilita: text(40), difficolta: z.coerce.number().int().min(1).max(4).catch(2).default(2), scopo: text(100),
  effetto: z.enum(EFFECTS).catch("scena"), su: text(60), contro: text(60), rischio: z.enum(RISKS).catch("niente"),
  se_riesce: text(260), se_fallisce: text(260),
});
export const MOODS = ["continua", "attacca", "difende", "resa"] as const;
export const MomentSchema = z.object({
  voci: z.array(z.object({ chi: text(80), battuta: text(260), gesto: text(140) })).max(6).catch([]).default([]).transform((l) => l.filter((x) => x.battuta || x.gesto).slice(0, 2)),
  scelta: z.enum(MOODS).catch("continua").default("continua"),
});

/** What a trainer is trying, from the idea to the dice. `done`: the step in which it was rolled. */
export interface Attempt {
  text: string; at: number; status: "asking" | "ready" | "no";
  note?: string;
  label?: string; dice?: number; minus?: number; need?: number; purpose?: string;
  effect?: Effect; on?: string; risk?: Risk; own?: string; foe?: string; win?: string; lose?: string;
  done?: number;
}
export interface Talk {
  tries: Record<string, Attempt>;
  asked: Record<string, { round: number; n: number }>;
  /** The last step looked at for something worth a word from the opponent. */
  heard: number;
  /** How often they spoke this round: answers to the players, and on their own. */
  voices: { round: number; replies: number; own: number };
  /** In the whole battle. */
  spoken: number;
  /** They have already seen that they are losing. */
  worn: boolean;
}
export const noTalk = (): Talk => ({ tries: {}, asked: {}, heard: 0, voices: { round: 0, replies: 0, own: 0 }, spoken: 0, worn: false });
/** After this long an idea without an answer may be put again. */
export const ASK_MS = 60_000;

/** Calls for the opponent's voice in one battle, at most. */
export const VOICES_A_BATTLE = 12;
/** A blow that takes this much of the whole is felt by everyone. */
const HEAVY = 0.4;
export interface Fact { kind: "faint" | "hit" | "enter"; text: string }
/** What of these events is worth a word: someone falls, someone comes in, a blow that hurts a lot. */
export function salient(events: Event[], b: Battle): Fact[] {
  const whose = (id: string) => {
    const m = b.mons[id]!;
    return `${m.name} (${m.side === 1 ? "suo" : `di ${b.teams[m.team]!.name}`})`;
  };
  const out: Fact[] = [];
  let move = "";
  for (const x of events) {
    if (x.only !== undefined) continue;
    if (x.kind === "roll") move = / usa ([^.:]+?)[.:]/.exec(x.text)?.[1] ?? move;
    const m = x.mon ? b.mons[x.mon] : undefined;
    if (!m || m.human) continue;
    if (x.kind === "faint") out.push({ kind: "faint", text: `${whose(m.id)} è a terra e non può più lottare.` });
    else if (x.kind === "enter") out.push({ kind: "enter", text: `Entra in campo ${whose(m.id)}.` });
    else if (x.kind === "hit" && (x.n ?? 0) >= Math.max(2, m.max * HEAVY)) out.push({ kind: "hit", text: `Un colpo durissimo${move ? `, ${move},` : ""} su ${whose(m.id)}.` });
  }
  return out.slice(-4);
}
/** Each of them, when there is more than one. */
export const voicesOf = (opponent: string): string[] => opponent.split(/, | ed? (?!(?:il|la|lo|gli|le|i) )/).map((x) => x.trim()).filter(Boolean);
