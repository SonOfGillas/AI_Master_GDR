import { CutSchema } from "../../match/alternate";
import { KINDS, kindOf } from "../../match/onstage";
import { ROLES, roleOf } from "../../match/stakes";
import { LongSchema } from "../../match/busy";
import { PlotSchema } from "../../match/hooks";
import { GuideSchema, StepSchema, TIE } from "../../match/threads";
import { HowLong } from "../../match/planner";
import { DatesSchema } from "../../match/dates";
import { ownerOf } from "../../match/ladder";
import { z } from "zod";

import { TidyOp } from "../../match/past";
import { LEVELS as TRUST } from "../../match/relations";

import { freshInner, InnerSchema } from "../../match/inner";
import { AttitudesSchema } from "../../match/stance";
import { coverage, isRepeat, repeatedIn, samePerson, type Told } from "../../match/repeats";
import { clip } from "../../match/prep";
import { CHALLENGE_IDS } from "./battle";
import { LEVELS, PLACES } from "./encounters";
import { CATEGORIES } from "./contest";
import { CUPS } from "./league";

// What the planner answers (prompts.ts), read with patience: too long is shortened, unknown fields are ignored, a
// bad item is dropped without losing the rest. The server decides what becomes of it (story.ts).

export const S = (n: number) => z.coerce.string().trim().transform((x) => clip(x, n));
/** A list where a wrong item disappears instead of spoiling everything. */
export const List = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v : v ? [v] : []), z.array(z.unknown()))
    .transform((xs) => xs.flatMap((x) => { const r = item.safeParse(x); return r.success ? [r.data as z.infer<T>] : []; }).slice(0, max));
export const Text = (n: number) => S(n).pipe(z.string().min(1));
const maybe = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v && typeof v === "object" && Object.keys(v).length ? v : null), t.nullable().catch(null));
const Level = z.enum(LEVELS).catch("normale");
const Challenge = z.enum(CHALLENGE_IDS).nullable().catch(null).default(null);
const Bool = z.boolean().catch(false).default(false);
const Bond = z.coerce.number().catch(0).transform((n) => Math.sign(Math.round(n))).default(0);

export const PlanSchema = z.object({
  /** What this turn is about: written first, so that the rest stays on it. */
  centro: S(240).default(""),
  /** How those who speak or act stand now, and what they had said (match/stance.ts). */
  atteggiamenti: AttitudesSchema,
  /** How much there is to tell, 1 to 10: a guide for the teller, as in Call of Cthulhu, never a limit. */
  lunghezza: HowLong(),
  /** `quando`: its step in the turn (match/ladder.ts); the same number = together. */
  giocate: List(z.object({ chi: Text(60), fa: S(160).catch("").default(""), cosa_cambia: S(400).default(""), quando: z.coerce.number().int().min(1).max(12).catch(1).default(1) }), 14),
  tiri: List(z.object({ chi: Text(60), con: S(60).default("allenatore"), attributo: S(30).default(""), abilita: S(30).default(""), difficolta: z.coerce.number().int().catch(2).transform((n) => Math.min(6, Math.max(1, n))).default(2), per: S(160).default(""),
    /** Decided before the dice (stakes.ts): why it is worth a roll, what comes of it both ways. For the Master only. */
    perche: S(200).catch("").default(""), se_riesce: S(300).catch("").default(""), se_fallisce: S(300).catch("").default(""), /** What a great success adds. */ se_benissimo: S(300).catch("").default(""), ferita: z.coerce.number().int().catch(0).transform((n) => Math.min(2, Math.max(0, n))).default(0),
    /** Rolled with a move: its own dice, and no attribute nor skill. */
    mossa: S(60).catch("").default("") }).refine((t) => !!t.mossa || !!t.attributo), 6),
  /** What each roll already made has come to. */
  esiti: List(z.object({ chi: Text(60), conseguenza: Text(300) }), 6),
  /** Why each secondary person, creature or thing is in the scene, and what it is for (stakes.ts). */
  scopi: List(z.object({ nome: Text(80), tipo: z.preprocess(kindOf, z.enum(KINDS)), /** Of the story, or only background. */ ruolo: z.preprocess(roleOf, z.enum(ROLES).optional()), perche: S(200).catch("").default(""), /** Why it is here and now (match/onstage.ts). */ coerenza: S(240).catch("").default(""), porta_a: S(200).catch("").default(""), /** What makes them speak to the players now. */ spunto: S(200).catch("").default(""), stato: z.enum(["aperto", "servito", "via"]).catch("aperto").default("aperto"), /** The thread and the beat it serves (threads.ts). */ ...TIE }), 8),
  /** What takes so long that the player is asked first (match/busy.ts). */
  attivita_lunga: LongSchema,
  /** What is agreed for an hour, and what has become of it (match/dates.ts). */
  appuntamenti: DatesSchema,
  /** Who at the end of the turn is somewhere else, and where; no place = back with the others. Only what changes. */
  dove_sono: List(z.object({ chi: Text(60), luogo: S(100).catch("").default("") }), 6),
  /** Whether the story moves, and what the players have missed (match/hooks.ts). */
  trama: PlotSchema,
  /** The beat of the story that happens now (match/threads.ts). */
  tappa: StepSchema,
  /** How the answer gives the word back. */
  guida: GuideSchema,
  /** What those with an agenda do in this turn, before the trainers or away (agendas.ts). */
  agende: List(z.object({ chi: Text(60), fa: Text(250), passo_compiuto: Bool, bloccato: S(200).catch("").default("") }), 6),
  fatti: List(Text(500), 8),
  pokemon: List(z.object({ nome: Text(60), gesto: Text(240) }), 2),
  /** What a trainer feels, remembers or longs for (match/inner.ts). */
  sentire: InnerSchema,
  dettagli: List(Text(240), 5),
  /** Moves used out of a battle in this turn (outside.ts), and those of before that stop here. */
  mosse: List(z.object({ /** Its trainer, a player or not; empty for a wild one. */ chi: S(60).catch("").default(""), pokemon: Text(60), mossa: Text(60), su: S(120).catch("").default(""), esito: z.enum(["riesce", "fallisce", "finisce"]).catch("riesce").default("riesce"), effetto: S(240).catch("").default(""), resta: Bool }), 8),
  /** The situation is over: another scene begins (scenes.ts). */
  nuova_scena: Bool,
  scena: maybe(z.object({
    luogo: S(120).default(""), momento: S(60).default(""), meteo: S(80).default(""), presenti: List(Text(80), 8),
    ambiente: z.enum(PLACES).nullable().catch(null).default(null), centro: Bool, negozio: Bool,
    /** The town, road or wood the place is in (map.ts). */
    area: S(60).catch("").default(""),
  })),
  /** Areas new to the map: the one reached, and those named to the players. */
  mappa: List(z.object({ nome: Text(60), da: S(60).catch("").default(""), direzione: S(30).catch("").default(""), strada: S(60).catch("").default(""), ambiente: z.enum(PLACES).nullable().catch(null).default(null) }), 6),
  /** What a road hides (roads.ts): its secret, found now; missions taken, done or lost. */
  segreto_trovato: Bool,
  missioni: List(z.object({ titolo: Text(80), stato: z.enum(["presa", "compiuta", "fallita"]) }), 3),
  /** How long the turn takes, or until what hour (time.ts). `ore`: how a plan of before the clock said it. */
  minuti: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().nullable().catch(null).transform((n) => (n === null ? null : Math.max(0, Math.round(n))))).default(null),
  fino_a: S(20).catch("").default(""),
  ore: z.coerce.number().catch(0).transform((n) => Math.min(24 * 14, Math.max(0, Math.round(n)))).default(0),
  incontro: maybe(z.object({ chi: Text(160), specie: List(Text(60), 3), quanti: z.coerce.number().int().min(1).max(6).catch(1).default(1), livello: Level, perche_livello: S(200).catch("").default(""), obbligata: Bool, campo: Challenge })),
  /** `presentazione` and `battuta`: who the challenger is and what they say, for the telling and for the page. */
  lotta: maybe(z.object({ chi: Text(160), avversario: Text(120), presentazione: S(300).catch("").default(""), battuta: S(200).catch("").default(""), specie: List(Text(60), 6), quanti: z.coerce.number().int().min(1).max(6).catch(1).default(1), livello: Level, perche_livello: S(200).catch("").default(""), obbligata: Bool, mai_resa: Bool, campo: Challenge,
    /** An official challenge (league.ts). */
    gara: z.enum(CUPS).nullable().catch(null).default(null), medaglia: S(80).catch("").default(""), tipo: S(40).catch("").default(""), doppia: Bool,
    /** What the two have agreed on: how many Pokémon each, and the PS at which they stop (only one against one). The battle holds to it. */
    regole: maybe(z.object({ a_testa: z.coerce.number().int().min(1).max(6).nullable().catch(null).default(null), fino_a_ps: z.coerce.number().int().min(1).max(20).nullable().catch(null).default(null) })) })),
  /** With three trainers or more: another battle at the same time, for some of them. Without `avversario` they are wild ones. */
  secondo_fronte: maybe(z.object({ chi: Text(160), avversario: S(120).catch("").default(""), presentazione: S(300).catch("").default(""), battuta: S(200).catch("").default(""), specie: List(Text(60), 6), quanti: z.coerce.number().int().min(1).max(6).catch(1).default(1), livello: Level, perche_livello: S(200).catch("").default(""), obbligata: Bool, mai_resa: Bool, campo: Challenge })),
  /** A beauty contest (contest.ts) opens for these. */
  concorso: maybe(z.object({ chi: Text(160), nome: S(80).catch("").default(""), categoria: z.enum(CATEGORIES), livello: Level, rivali: List(Text(60), 3) })),
  /** Who is out of the Ball at the end of the turn, for the trainers for whom it has changed. */
  fuori: List(z.object({ chi: Text(60), pokemon: List(Text(60), 6) }), 6),
  chiudi_incontri: List(z.object({ chi: Text(60), esito: z.enum(["evitato", "fugge", "si_unisce"]).catch("evitato") }), 4),
  /** Wild ones who go along with a trainer by their own choice, whether or not their encounter is still open. */
  si_uniscono: List(z.object({ chi: Text(60), pokemon: Text(60) }), 2),
  /** Medicines used in the telling, and a stop at the Center: the server does them for real. */
  usa: List(z.object({ chi: Text(60), strumento: Text(80), su: S(60).default("") }), 6),
  cura: List(Text(60), 6),
  premi: List(z.object({ chi: Text(60), tipo: z.enum(["soldi", "strumento"]), cosa: S(80).default(""), quanti: z.coerce.number().int().min(1).max(5_000).catch(1).default(1) }), 14),
  /** Things of the story that change hands: not items of the rulebook. */
  oggetti: List(z.object({ chi: Text(60), fa: z.preprocess((v) => (/lasci|perd|ced|usa/i.test(String(v)) ? "lascia" : "prende"), z.enum(["prende", "lascia"])), cosa: Text(60), che_cos_e: S(200).catch("").default("") }), 6),
  traguardi: List(z.object({ chi: Text(60), numero: z.coerce.number().int().min(1).max(8) }), 3),
  /** What an evolution was waiting for has happened: from now on its player may choose it. */
  evoluzioni: List(z.object({ chi: Text(60), pokemon: Text(60) }), 2),
  /** The prepared scene the party is in at the end of the turn, or "fuori"; the clocks that moved on (direction.ts). */
  scena_preparata: S(20).default(""),
  fronti: List(z.object({ id: Text(60) }), 3),
  /** What has happened and will matter, with its weight (match/past.ts). A plan of before says only the words. */
  ricorda: List(z.preprocess((v) => (typeof v === "string" ? { testo: v } : v), z.object({ testo: Text(300), chi: List(Text(60), 6), importanza: z.coerce.number().int().min(1).max(5).catch(3).default(3), segreto: Bool })), 3),
  /** The facts of before that are over now, by number; how somebody now sees somebody else (match/relations.ts). */
  conclusi: List(TidyOp.shape.id, 6),
  relazioni: List(z.object({
    da: Text(80), verso: Text(80), livello: z.enum(TRUST), impressione: S(500).pipe(z.string().min(10)), vuole: S(200).catch("").default(""), diffida: S(200).catch("").default(""), episodio: S(250).pipe(z.string().min(5)),
  }), 2),
  /** `era`: what somebody was called until now, when the players learn their name. */
  persone: List(z.object({ nome: Text(60), scheda: Text(400), era: S(60).catch("").default("") }), 4),
  rifiuti: List(z.object({ chi: Text(60), motivo: Text(300) }), 4),
  chiusura: S(400).default(""),
  invito: S(400).catch("").default(""),
  /** With the party divided: the scene goes to another group (match/alternate.ts). */
  stacco: CutSchema,
});
export type Plan = z.infer<typeof PlanSchema>;

/** A long campaign of the admin's has a chapter for each of its sessions. */
export const CHAPTERS_MAX = 16;

/** The whole adventure (direction.ts): the Master's own, or the admin's text put in order. */
export const ScenarioSchema = z.object({
  titolo: S(120).default(""), premessa: S(900).default(""), verita: S(1_200).default(""),
  inizio: z.object({ luogo: S(160).default(""), momento: S(80).default(""), situazione: S(700).default(""), gancio: S(500).default("") }),
  capitoli: List(z.object({
    titolo: Text(120), luogo: S(160).default(""), cosa_succede: S(1_200).default(""), situazioni: List(Text(300), 6), indizi: List(Text(300), 6), incontri: List(Text(240), 6), passaggio: S(400).default(""),
  }), CHAPTERS_MAX),
  luoghi: List(z.object({ nome: Text(80), tipo: S(80).default(""), cosa_c_e: S(400).default(""), segreto: S(300).default("") }), 14),
  persone: List(z.object({ nome: Text(80), ruolo: S(160).default(""), vuole: S(300).default(""), nasconde: S(300).default(""), voce: S(160).default(""), mai_resa: Bool }), 16),
  gruppi: List(z.object({ nome: Text(80), vuole: S(300).default(""), come: S(300).default("") }), 4),
  palestre: List(z.object({ luogo: Text(80), capo: S(80).default(""), tipo: S(40).default(""), prova: S(300).default(""), medaglia: S(80).default("") }), 8),
  sorprese: List(Text(300), 6),
  finale: S(700).default(""),
});
/** What the preparation looks up in the archive: section numbers of its index, and words to search. */
export const ResearchSchema = z.object({
  sezioni: List(z.preprocess((v) => /\d+/.exec(String(v))?.[0], z.coerce.number().int().min(1)), 40),
  cerca: List(Text(120), 6),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const SummarySchema = z.object({
  riassunto: S(3_500).pipe(z.string().min(20)),
  episodio: S(1_800).default(""),
  fatti: List(TidyOp, 80),
  /** How the bonds have moved, one step at most, each with its reason. */
  legami: List(z.object({ pokemon: Text(60), felicita: Bond, lealta: Bond, motivo: Text(160) }), 6),
});

export function parse<T extends z.ZodTypeAny>(schema: T, raw: unknown): { ok: true; value: z.infer<T> } | { ok: false; error: string } {
  const r = schema.safeParse(raw);
  return r.success ? { ok: true, value: r.data } : { ok: false, error: r.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

const STILL = /\b(ripete|ribadisce|nulla cambia|niente cambia|non cambia (nulla|niente)|non succede (nulla|niente)|tutto (resta|rimane) (com'era|uguale))/i;

/**
 * Why this plan cannot be told as it is; null = fine. Above everything: whoever did something changes something
 * (Riccardo, 23/12/2026), and it is not what the players already know.
 */
export function wrong(plan: Plan, players: string[], past: Told, rolled: boolean): string | null {
  if (plan.tiri.length && !rolled) return null;
  if (!plan.fatti.length) return "\"fatti\" è vuoto: scrivi che cosa succede adesso";
  for (const p of players) {
    if (plan.rifiuti.some((r) => ownerOf(r.chi, players) === p)) continue;
    const mine = plan.giocate.filter((x) => ownerOf(x.chi, players) === p);
    const g = mine.find((x) => x.cosa_cambia && !STILL.test(x.cosa_cambia) && coverage(x.cosa_cambia, past) < 0.6) ?? mine[0];
    if (!g?.cosa_cambia) return `in "giocate" manca ${p}: scrivi che cosa cambia nella scena con la sua giocata, e mettilo nei fatti`;
    if (STILL.test(g.cosa_cambia) || coverage(g.cosa_cambia, past) >= 0.6) return `la giocata di ${p} lascia la scena com'era («${g.cosa_cambia}»): serve un fatto nuovo, che non è in <recenti>`;
  }
  if (plan.fatti.every((f) => repeatedIn(f, past).share >= 0.6)) return "tutti i fatti ripetono cose già dette in <recenti>: fai succedere qualcosa di nuovo";
  if (plan.lotta && !(plan.lotta.presentazione && plan.lotta.battuta)) return `in "lotta" mancano "presentazione" e "battuta": ${plan.lotta.avversario} va presentato, con una frase di sfida`;
  for (const [where, x] of [["incontro", plan.incontro], ["lotta", plan.lotta], ["secondo_fronte", plan.secondo_fronte]] as const) if (x && !x.perche_livello) return `in "${where}" manca "perche_livello": decidi quanto deve essere difficile questo scontro e scrivi il motivo`;
  if (plan.cura.length && (plan.lotta || plan.incontro)) return "in \"cura\" i Pokémon sono alle cure: nello stesso turno non comincia una lotta. Prima le cure, e chi sfida aspetta";
  const animal = animalIn([...plan.fatti, ...plan.dettagli, ...plan.pokemon.map((p) => p.gesto), plan.chiusura, plan.invito].join("\n"));
  if (animal) return `c'è un animale comune («${animal}»): in questo mondo non esistono, al suo posto metti un Pokémon adatto, con il suo nome`;
  return null;
}

// In this world there are only Pokémon (Riccardo, 23/12/2026). Not what is a way of saying ("come un gatto") nor the
// kind of a Pokémon ("Pokémon Gatto"); fish as food is left to the prompt.
const ANIMAL = /(?<![\p{L}])(?<!pokémon )(?<!come (?:un |una |un'|un’|il |la |i |le |gli |dei |delle )?)(gabbian[oi]|uccell(?:o|i|in[oi])|piccion[ei]|passer(?:o|i|otti)|corv[oi]|guf[oi]|gallin[ae]|gall[oi]|can[ei]|cagnolin[oi]|gatt(?:o|i|a|in[oi])|top(?:o|i|olin[oi])|ratt[oi]|caval(?:lo|li)|mucc(?:a|he)|bue|buoi|pecor[ae]|capr[ae]|maial[ei]|conigli(?:o|)|scoiattol[oi]|lup[oi]|volp[ei]|cerv[oi]|ran(?:a|e|occhi[oe]?)|serpent[ei]|lucertol[ae]|farfall[ae]|ap[ei]|mosc(?:a|he)|zanzar[ae]|ragn[oi]|formic(?:a|he)|cical[ae]|grill[oi]|insett[oi]|delfin[oi]|balen[ae]|squal[oi])(?![\p{L}])/iu;
export const animalIn = (text: string): string | null => ANIMAL.exec(text)?.[1] ?? null;
/** Takes the ordinary animals out of a telling: the sentences they are in, when nobody speaks there and enough is left. */
export function withoutAnimals(text: string): string {
  if (!animalIn(text)) return text;
  const kept = text.split(/\n{2,}/).map((p) => ((/[«»]/.test(p) ? p.match(/«[^»]*»|[^«]+/g)! : [p]).map((x) => (x.startsWith("«") ? x : (x.match(/[^.!?…\n]+(?:[.!?…]+|(?=\n)|$)\s*/g) ?? [x]).filter((s) => !animalIn(s) || !/[.!?…]\s*$/.test(s)).join(""))).join("").trim())).filter(Boolean).join("\n\n");
  return kept.length >= text.length * 0.6 ? kept : text;
}

const HANDS = /(?<!\p{L})(?:consegna|porge|regala|dà|mette in mano|passa(?:no)? di mano|distribuisce|ricev(?:e|ono))(?!\p{L})/iu;
/**
 * Balls, medicines and money told as given and written nowhere: the players read they have them, and their bag is empty
 * (trial of 1/1/2027). `players`: who gives their own things away is not given anything.
 */
export function unhanded(plan: Plan, players: string[]): string | null {
  if (plan.premi.length) return null;
  const f = plan.fatti.map((x) => x.replace(/«[^»]*»/g, " ")).flatMap((x) => x.split(/(?<=[.!?;])\s+/)).find((x) => HANDS.test(x) && /(?<!\p{L})(?:\p{L}*\s?ball|(?:super)?pozion[ei]|antidot[oi]|revitalizzant[ei]|\d[\d.]*\s?(?:₽|monete|pokédollari))(?!\p{L})/iu.test(x)
    && !players.some((n) => new RegExp(`^${n.split(/\s+/)[0]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").test(x.trim())));
  return f ? `nei fatti qualcuno consegna qualcosa («${f.trim().slice(0, 90)}») ma "premi" è vuoto: scrivi una riga per ogni allenatore e per ogni cosa che riceve adesso, con "quanti"` : null;
}
/** What is fought or happens to somebody who is not in this scene: it is theirs to play. null = nothing. */
export function notHere(plan: Plan, absent: string[]): string | null {
  const foes = [plan.incontro, plan.lotta, plan.secondo_fronte].flatMap((x) => (x ? [...x.specie, ...("avversario" in x ? [String(x.avversario).split(/[,(]/)[0]!] : [])] : [])).map((x) => x.trim().toLowerCase()).filter((x) => x.length > 2);
  const has = (t: string, n: string) => new RegExp(`(?<!\\p{L})${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").test(t);
  const who = absent.find((n) => has(plan.tappa.id ? plan.tappa.fatto : "", n) || plan.fatti.some((f) => has(f, n) && foes.some((x) => has(f, x))));
  return who ? `${who} non è in questa scena: quello che gli capita, e la lotta che ne nasce, si gioca con ${who}. Togli da qui la lotta e la tappa, e chiudi passando la scena a ${who} con "stacco"` : null;
}

/** Details the players have already read are not worth telling again. */
export function freshen(plan: Plan, past: Told) {
  plan.dettagli = plan.dettagli.filter((d) => !isRepeat(d, past));
  plan.sentire = freshInner(plan.sentire, past);
}

const HITS = ["un colpo leggero", "un colpo netto", "un colpo duro"];
/** A line of the battle without its numbers, for who tells it: what came of it stays. */
/** A player who wants to be judged: the plan must open the contest, or nobody can compete. */
export const wantsContest = (text: string) =>
  text.split(/[.!?\n]+/).some((s) => !/\bnon\s/iu.test(s) && /\b(iscriv|partecip|gareggi|concorr|esibi)/iu.test(s) && /\b(concors|gala\b|bellezza|palco|giuria|esibi(?:rmi|rci|amo|sco))/iu.test(s));
const BALL_OUT = /(?:(?:fa\p{L}*|lasci\p{L}*|mand\p{L}*|tir\p{L}*)\s+(?:uscire|fuori)|(?:chiam|lanci)(?:o|a|iamo)\b|\besc(?:e|i|ono)\b|\bfuori\b(?=\s+dalla\s+(?:sua\s+)?(?:pok[eé]\s*)?ball))/giu;
const BALL_IN = /(?:richiam(?:o|a|iamo)\b|(?:fa\p{L}*\s+)?rientr(?:a|are|o|i|ano)\b|rimett(?:o|e)\b|(?:torn(?:a|i|ano)|dentro|resta|sta|rest[ai]|di\s+nuovo)\s+(?:nella|alla)\s+(?:sua\s+)?(?:pok[eé]\s*)?ball)/giu;
/**
 * Who a player calls out of the Ball or back in, read in the player's own words: «Faccio uscire Brumotto e richiamo
 * Fumo». In each sentence a name goes with the last verb before it, else with the first after it; verbs that are
 * said of other things too («chiamo», «esce») must be right beside it.
 */
export function calledBalls(text: string, names: string[]): Map<string, boolean> {
  const found = new Map<string, boolean>();
  for (const sentence of text.split(/[.!?;\n]+/)) {
    if (/\bnon\s+(?:\p{L}+\s+)?(?:fa|esc|chiam|richiam|rientr)/iu.test(sentence)) continue;
    const back = [...sentence.matchAll(BALL_IN)].map((m) => ({ at: m.index, end: m.index + m[0].length, out: false }));
    const verbs = [...[...sentence.matchAll(BALL_OUT)].map((m) => ({ at: m.index, end: m.index + m[0].length, out: true })).filter((v) => !back.some((b) => v.at < b.end && b.at < v.end)), ...back].sort((a, b) => a.at - b.at);
    if (!verbs.length) continue;
    for (const name of names) {
      const hit = new RegExp(`(?<!\\p{L})${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").exec(sentence);
      if (!hit) continue;
      const near = verbs.filter((v) => (v.at < hit.index ? hit.index - v.end : v.at - hit.index - hit[0].length) <= (/^(chiam|lanci|esc)/i.test(sentence.slice(v.at, v.end)) ? 20 : 60));
      const verb = near.filter((v) => v.at < hit.index).at(-1) ?? near[0];
      if (verb) found.set(name, verb.out);
    }
  }
  return found;
}
export const inWords = (text: string) => text
  .replace(/ Sigillo: [^.!]*[.!]/g, "")
  .replace(/ (?:Precisione|Lancio|Medicina|Percezione): \d+ success[oi](?: su \d+)?(?:, in tutto \d+ su \d+)?(?:, \d+ (?:perché è indebolito|tolt[oi]))?(?:: ([^.]+))?\./g, (_, tail?: string) => (tail ? ` ${tail[0]!.toUpperCase()}${tail.slice(1)}.` : " Ci riesce."))
  .replace(/: \d+ success[oi](?: su \d+)?(?:, in tutto \d+ su \d+)?(?=[.:])/g, "")
  .replace(/: (\d+) dann[oi]\b/g, (_, n: string) => `: ${HITS[Number(n) - 1] ?? "un colpo durissimo"}`)
  .replace(/\b(?:con 1 PS|a 1 PS)\b/g, "per un soffio").replace(/Al blocco restano \d+ PS/g, "Il blocco regge ancora").replace(/\b\d+ PS\b/g, "un po' di forze");

const DOWN = /\b(svien\w*|svenut\w*|esaust\w*|al tappeto|crolla\w*|non si rialz\w*|sconfitt\w*|k\.?o\b|perde i sensi|privo di sensi|priva di sensi|fuori combattimento|non può più lottare)/i;
const CAUGHT = /\b(cattur\w*|la ball (si chiude|scatta)|sigill\w*)/i;
const UP = /(?<!\bnon )\b(si (rialza|rimette in piedi|risolleva)|(è|resta) ancora in piedi|torna in piedi)\b/i;
/** Whoever this round left on the ground stays there: a sentence that has them rise again gives way to the fact. */
export function staysDown(text: string, fallen: string[]): string {
  if (!fallen.length || !UP.test(text)) return text;
  const kept = (text.match(/[^.!?…\n]+(?:[.!?…]+[»"”]?|(?=\n)|$)\s*/g) ?? []).filter((s) => !UP.test(s)).join("").trim();
  return [kept, ...fallen.filter((n) => !kept.includes(`${n} è a terra`)).map((n) => `${n} è a terra.`)].filter(Boolean).join(" ");
}

/** Takes out the sentences that tell what has not happened: someone down who is standing, a catch that never was. */
export function onlyFacts(text: string, standing: string[], caught: boolean): string {
  const sentences = text.match(/[^.!?…\n]+(?:[.!?…]+[»"”]?|(?=\n)|$)\s*/g) ?? [];
  return sentences.filter((s) => !(DOWN.test(s) && standing.some((n) => s.toLowerCase().includes(n.toLowerCase()))) && !(!caught && CAUGHT.test(s) && !/\b(non|libera|scappa|manca|evita|quasi)\b/i.test(s))).join("").replace(/[ \t]+/g, " ").trim();
}

/** A telling cut short by its limit ends at the last whole sentence. */
export function whole(text: string): string {
  const t = text.trim();
  if (/[.!?…][»"”*]*$/.test(t)) return t;
  return /^[\s\S]*[.!?…][»"”*]*(?=\s)/.exec(t)?.[0] ?? t;
}
