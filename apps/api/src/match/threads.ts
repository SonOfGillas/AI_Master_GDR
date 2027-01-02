import { z } from "zod";
import { fromInside, innerRule, innerText } from "./inner";
import { stanceRule } from "./stance";
import { coverage, told } from "./repeats";
import { MAIN_MOST, moments, SIDE_MOST, SPINE_RULE, stayed, trimmed } from "./spine";
import type { Done } from "./busy";
import { ANYBODY, mainName, purposeLine, purposesText, restText, saidText, sameOne, wordsOf, type Purpose, type Role } from "./stakes";

// The threads of the story (Riccardo, 01/01/2027: "la storia è un mappazzone di cose che non hanno davvero importanza
// ... il master deve saper guidare il giocatore verso la prossima fase narrativa, aumentare il climax"). In both
// games. Read again, the real matches had good scenes that went nowhere: after 31 turns no clock had moved, a twist was
// ready and never came, and the model always said the story was moving. So the preparation writes few threads in beats,
// one born from the other up to a climax; the server counts the turns, says when a beat is due, asks for the plan again
// if it is not there, and sets the pace of the telling. Secret: the players never read any of this.
// Guided, not squeezed (the same day: "bisogna lasciargli spazio di manovra ma saper quando incentivarlo ad andare avanti
// o inserire dei personaggi, eventi, incontri o oggetti"): first there is room, then something draws them on, and only
// after that the world moves by itself. And what was only background, once a player touches it, is decided about: into the
// main thread, a small plot of its own, or a quick and kind end.

export const BEATS = ["aggancio", "indizio", "ostacolo", "svolta", "climax", "conseguenza"] as const;
export type BeatKind = (typeof BEATS)[number];
/** Turns of room before something draws the players on; and how many more before the beat comes to them by itself. */
const ROOM: Record<BeatKind, number> = { aggancio: 1, indizio: 2, ostacolo: 2, svolta: 2, climax: 2, conseguenza: 1 };
const DRAWN: Record<BeatKind, number> = { aggancio: 2, indizio: 2, ostacolo: 2, svolta: 2, climax: 2, conseguenza: 1 };
/** Turns a secondary thread waits before something of it is seen: nobody else would bring it back. */
const SIDE_EVERY = 8;
/** Turns in which what a roll has failed is not rolled for again. */
const LOST_FOR = 4;
/** Things of the story open at once: beyond these, nothing new comes on stage. */
const OPEN_MOST = 4;
const THREADS_MOST = 3;
/** Small plots the players have opened themselves, going on at once. */
const BORN_MOST = 2;

const text = (n: number) => z.coerce.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
const maybe = (n: number) => text(n).transform((x) => x || undefined).optional();
const list = <T extends z.ZodTypeAny>(item: T) => z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => { const r = item.safeParse(x); return r.success ? [r.data as z.output<T>] : []; }));

const BeatSchema = z.object({ id: text(8), tipo: z.enum(BEATS).catch("indizio").default("indizio"), cosa: text(400), come: text(500),
  /** Of a turning point: what the players believe until then, and what already said otherwise (the same day: "colpi di scena e svolte inaspettate"). */
  credono: text(300), segnali: text(300),
  /** Where it happens, and what closes it by itself, «lotta: Nome», «arrivo: Luogo» (spine.ts). */
  dove: maybe(120), si_compie: maybe(120),
  /** The dice it is played with; what it can give, and only to whom earns it. Not there in what was prepared before. */
  prova: z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object({ con: text(100), per: text(160), riesce: text(300), benissimo: text(300), fallisce: text(300) })).transform((x) => (x.per ? x : undefined)).optional(),
  guadagno: z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object({ cosa: text(200), condizione: text(240) })).transform((x) => (x.cosa ? x : undefined)).optional(),
  /** The id as it was written, until the agendas of the same answer have found their beat (`tiedMovers`). */
  detta: text(8).optional() }).refine((b) => !!b.cosa);
const ThreadSchema = z.object({
  id: text(8), nome: text(100), ruolo: z.enum(["principale", "secondario"]).catch("secondario").default("secondario"),
  /** What the story will answer, and what is lost if it goes badly. */
  domanda: text(250), posta: text(300),
  /** The clock of the world that moves with it. */
  orologio: text(80),
  /** The chapter of the whole story it tells (spine.ts). */
  capitolo: maybe(8),
  tappe: list(BeatSchema),
}).refine((t) => t.tappe.length > 0);
export type Beat = z.infer<typeof BeatSchema>;
export type Thread = z.infer<typeof ThreadSchema>;

/** In the preparation: one main thread, always, and ids that can be counted on. */
export const ThreadsSchema = list(ThreadSchema).transform((all): Thread[] => {
  const main = Math.max(0, all.findIndex((t) => t.ruolo === "principale"));
  const used = new Set<string>();
  return all.slice(0, THREADS_MOST).map((t, i) => {
    let id = /^f\d{1,2}$/.test(t.id) && !used.has(t.id) ? t.id : "";
    for (let n = i + 1; !id; n++) if (!used.has(`f${n}`)) id = `f${n}`;
    used.add(id);
    return { ...t, id, ruolo: i === main ? "principale" as const : "secondario" as const, tappe: trimmed(moments(t.tappe), i === main ? MAIN_MOST : SIDE_MOST).map((b, k) => ({ ...b, id: `t${k + 1}`, ...(b.id ? { detta: b.id } : {}) })) };
  });
});
/** In the turn's plan: the beat that happens now, and the fact in which it is seen. */
export const StepSchema = z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object({ id: text(12), filone: text(100), fatto: text(400),
  /** Who or what comes to draw the players on. Its cause in the world is in its entry of "scopi" (the same day: "l'introduzione di questi elementi deve essere contestualizzata"). */
  stimolo: text(200) }));
export type StepSaid = z.infer<typeof StepSchema>;

/**
 * How an answer gives the word back (the same day: "la sezione in cui il master conduce il giocatore ... invitarli ad andare
 * avanti o fare qualcosa di diverso o chiedergli se vogliono cambiare scena, fare un salto temporale"). The last two are
 * proposals: they happen in the next turn, if the players say yes.
 */
export const GUIDES = ["aperto", "avanti", "altro", "cambio_scena", "salto"] as const;
export type Guide = (typeof GUIDES)[number];
export const GuideSchema = z.preprocess((v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, "_"), z.enum(GUIDES)).catch("aperto").default("aperto");
export const proposes = (g: Guide) => g === "cambio_scena" || g === "salto";

/** A roll that failed: who made it, and for what. */
export interface Lost { who: string; aim: string; turn: number }
/** A beat that has happened. */
export interface Step { thread: string; beat: string; turn: number; /** The fact in which the players saw it. */ fact?: string }
export interface Woven {
  steps?: Step[];
  /** Turns of story since the last beat of the main thread: a step in a secondary one does not count, an idle turn counts twice. */
  quiet?: number;
  /** Small plots born in play from something that was only background, until a preparation takes them up. */
  born?: Thread[];
  /** Background the players touched and that was closed quickly: if they come back to it, they care. */
  closed?: string[];
  /** What has just been failed with the dice: it is decided, and not tried again (1/1/2027: a climax of six failed rolls never ended). */
  lost?: Lost[];
  /** Turns since something of a secondary thread was last seen. */
  side?: number;
  /** Turns since one of the characters last felt or remembered something by the Master's hand, and of which kind it was (inner.ts). */
  inside?: number;
  inner?: string;
  /** The chapters that have had their end. */
  chapters?: string[];
  /** Whom the last answers ended by speaking to, when it was one alone. */
  asked?: string[];
  /** The long things just finished: nobody is asked about them again (busy.ts). */
  done?: Done[];
  /** How the last answers gave the word back, and where the party was: the last one last. */
  led?: Guide[];
  places?: string[];
}

const isDone = (w: Woven, t: Thread, b: Beat) => (w.steps ?? []).some((s) => s.thread === t.id && s.beat === b.id);
export const ahead = (w: Woven, t: Thread) => t.tappe.filter((b) => !isDone(w, t, b));
const end = (t: string) => t.replace(/[.\s]+$/, "");
/** Those of the preparation, and those born since. */
export const threadsNow = (prepared: Thread[] | undefined, w: Woven): Thread[] => [...(prepared ?? []), ...(w.born ?? []).filter((t) => !prepared?.some((x) => x.id === t.id) && ahead(w, t).length)];

/** The threads as a new preparation leaves them: what has happened stays written, only the rest is thought again. */
export function rewoven(old: Thread[], next: Thread[], w: Woven): Thread[] {
  // Nearly over, and not written again: it ends first, then the new one begins.
  const last = old.find((t) => t.ruolo === "principale" && ahead(w, t).length > 0);
  const closing = last && closes(w, last) ? [last] : [];
  return [...closing, ...next.filter((t) => !closing.some((x) => x.id === t.id))].map((t) => {
    if (closing.includes(t)) return t;
    const was = old.find((x) => x.id === t.id);
    const past = was ? was.tappe.filter((b) => isDone(w, was, b)) : [];
    if (!past.length) return t;
    // The beats already lived are often copied back: they do not happen twice.
    const known = told(past.map((b) => b.cosa));
    let n = Math.max(...past.map((b) => Number(b.id.slice(1)) || 0));
    // However many times it is prepared again, it does not get longer: the climax comes nearer.
    const left = t.tappe.filter((b) => coverage(b.cosa, known) < 0.7);
    const room = Math.max(2, Math.min(ahead(w, was!).length || 2, (t.ruolo === "principale" ? MAIN_MOST : SIDE_MOST) - past.length));
    return { ...t, ...(t.capitolo ?? was!.capitolo ? { capitolo: t.capitolo ?? was!.capitolo } : {}), tappe: [...past, ...trimmed(left, room).map((b) => ({ ...b, id: `t${++n}` }))] };
  });
}

/** How each part of a story is told. `size`: how long, on the scale of both games. */
const PACE: Record<BeatKind, { name: string; plan: string; tell: string; size: string }> = {
  aggancio: { name: "inizio", size: "6-8", plan: "presenta il posto e chi conta, e fai capire presto che cosa c'è in ballo e perché riguarda proprio loro", tell: "respiro largo, curiosità: il posto si vede e si sente" },
  indizio: { name: "ricerca", size: "4-6", plan: "ogni risposta rende la domanda più precisa, e non ne apre un'altra", tell: "passo sicuro: una scoperta netta, che si capisce, e il resto in poche parole" },
  ostacolo: { name: "salita", size: "3-5", plan: "stringi: meno tempo, qualcuno si oppone apertamente, tornare indietro costa. Nessuna persona e nessun mistero nuovi", tell: "frasi più corte, meno paesaggio: si sente che il tempo finisce" },
  svolta: { name: "svolta", size: "5-8", plan: "qualcosa che credevano vero non lo è, e succede davanti a loro. Un fatto solo, netto: tutto il resto tace", tell: "prepara il colpo con calma, poi dallo in una frase breve, e lascialo lì" },
  climax: { name: "climax", size: "3-6", plan: "tutto converge. In scena solo chi conta; ogni giocata decide qualcosa che non si può disfare. Niente contorno, niente battute di passaggio, niente attese", tell: "frasi brevi, azioni, nessuna descrizione che non pesi: il pericolo è qui e adesso" },
  conseguenza: { name: "respiro", size: "4-7", plan: "che cosa è cambiato e per chi, che cosa è costato, un gesto tra chi è rimasto. Poi fai intravedere che cosa viene dopo", tell: "rallenta: il silenzio dopo, i volti, una cosa piccola che dice tutto" },
};

/** room: the players lead; draw: something comes to draw them on; due: the world moves by itself. */
export type Push = "room" | "draw" | "due";
/** `open`: the climax has begun, and nobody knows yet how it ends. */
export interface Duty { thread: Thread; beat: Beat; quiet: number; push: Push; due: boolean; open: boolean }
/** Only what comes of it is left. */
const closes = (w: Woven, t: Thread) => t.tappe.some((b) => isDone(w, t, b)) && ahead(w, t).every((b) => b.tipo === "conseguenza");
const mainsLeft = (threads: Thread[], w: Woven) => threads.filter((t) => t.ruolo === "principale" && ahead(w, t).length);
/** A secondary thread that can lead: one of the preparation, not a small plot of the players'. */
const sideLeft = (threads: Thread[], w: Woven) => threads.filter((t) => t.ruolo !== "principale" && !(w.born ?? []).some((x) => x.id === t.id) && ahead(w, t).length);
/**
 * The next beat of the main thread. While the next one is being written a secondary thread leads, so that nobody
 * wanders about. null when there is nothing left, or there has never been anything.
 */
export function dutyOf(threads: Thread[], w: Woven): Duty | null {
  const thread = mainsLeft(threads, w)[0] ?? sideLeft(threads, w)[0];
  if (!thread) return null;
  const beat = ahead(w, thread)[0]!;
  const quiet = w.quiet ?? 0;
  const push = quiet >= ROOM[beat.tipo] + DRAWN[beat.tipo] ? "due" : quiet >= ROOM[beat.tipo] ? "draw" : "room";
  return { thread, beat, quiet, push, due: push === "due", open: beat.tipo === "conseguenza" && thread.tappe.filter((b) => isDone(w, thread, b)).at(-1)?.tipo === "climax" };
}
/** How the story is told now: a climax stays one until it is known how it ends. */
const paceNow = (d: Duty | null) => PACE[!d ? "conseguenza" : d.open ? "climax" : d.beat.tipo];
/** The main thread has given all it had: the next one is to be written. */
export const spun = (threads: Thread[], w: Woven): boolean => threads.length > 0 && !mainsLeft(threads, w).length;
/** It is about to end, and nothing comes after it yet: the next one is written now, while the players live the last beat. */
export const ending = (threads: Thread[], w: Woven): boolean => { const m = mainsLeft(threads, w); return m.length === 1 && closes(w, m[0]!); };
/** A secondary thread nobody has seen for long: something of it comes back, when the main one leaves room. */
export function sideDuty(threads: Thread[], w: Woven): { thread: Thread; beat: Beat; turns: number } | null {
  const d = dutyOf(threads, w);
  if (!d || d.thread.ruolo !== "principale" || d.push !== "room" || d.open || ["svolta", "climax"].includes(d.beat.tipo) || (w.side ?? 0) < SIDE_EVERY) return null;
  const last = (t: Thread) => Math.max(0, ...(w.steps ?? []).filter((s) => s.thread === t.id).map((s) => s.turn));
  const thread = sideLeft(threads, w).sort((a, b) => last(a) - last(b))[0];
  return thread ? { thread, beat: ahead(w, thread)[0]!, turns: w.side ?? 0 } : null;
}

const PUSHES: Record<Push, string> = {
  room: `SPAZIO AI GIOCATORI: guidano loro. Segui ciò che scelgono e rendilo bello; la tappa si avvicina con un segno, non con una spinta. Se una giocata ci arriva già adesso, falla succedere e compila "tappa".`,
  draw: `SERVE UNO STIMOLO: la storia aspetta da un po'. In questo turno entra una cosa sola che fa venire voglia di andare verso la tappa: una persona che ha bisogno proprio di loro, un evento, un incontro, un oggetto che cambia ciò che sanno, oppure un ricordo o un impulso di uno di loro. Prima cercala tra chi è già in scena per questo filone, poi tra ciò che i giocatori hanno già incontrato; qualcosa di nuovo solo se ha una causa nel mondo, e in quel posto e a quell'ora ci starebbe anche senza di loro. Scrivi il suo nome in "stimolo", e la sua voce in "scopi". Possono coglierlo a modo loro, o no. Se basta a far succedere la tappa, compila "tappa".`,
  due: `IL MONDO SI MUOVE DA SOLO: la tappa succede in questo turno, attorno a loro e dove sono, comunque vadano i tiri. Se avviene altrove, a loro arriva solo ciò che da qui si può vedere, sentire o sapere (qualcuno corre a dirlo, un rumore, una voce alla radio): mai la scena lontana. Come reagire lo decidono loro. Compila "tappa".`,
};
/** While the climax is open: it ends soon, and not because the dice run out. */
const OPEN: Record<Push, string> = {
  room: `IL CLIMAX È APERTO: ogni giocata decide una parte di come finisce, e non si torna indietro.`,
  draw: `IL CLIMAX È APERTO e deve chiudersi: in questo turno arriva l'ultima scelta, quella che costa. Niente ostacoli nuovi.`,
  due: `IL CLIMAX SI CHIUDE IN QUESTO TURNO, senza altri tiri: ciò che era in gioco si decide adesso, secondo ciò che hanno fatto. Salvo, salvo a un prezzo che resta, o perduto. Compila "tappa".`,
};
/** A beat that waits for another hour: nobody has to sit through what is in between. */
const LATER = /\b(stanotte|nott[ei]|mezzanotte|alba|tramonto|domani|stasera|bassa marea|alta marea|luna)\b/i;
/** What the scenario asks of a beat: dice, or something done to deserve what it gives. */
const beatNeeds = (b: Beat): string[] => [
  ...(b.prova ? [`QUESTA TAPPA SI GIOCA CON I DADI (${[b.prova.con, b.prova.per].filter(Boolean).map(end).join(", ")}): quando una giocata ci arriva, prima chiedi il tiro a chi la fa; senza tiro non succede. Chi sta facendo altro non tira: non decidere tu che ci prova.${b.prova.riesce ? ` Se riesce: ${end(b.prova.riesce)}.` : ""}${b.prova.benissimo ? ` Se va benissimo: ${end(b.prova.benissimo)}.` : ""}${b.prova.fallisce ? ` Se fallisce: ${end(b.prova.fallisce)}.` : ""}`] : []),
  ...(b.guadagno ? [`SI GUADAGNA, NON SI REGALA: ${end(b.guadagno.cosa)}, solo ${/^(se|quando|a chi)\b/i.test(b.guadagno.condizione) ? "" : "se "}${end(b.guadagno.condizione) || "se fanno qualcosa per averlo"}. Se non lo fanno la tappa succede lo stesso, ma senza: nessuno glielo offre, e non dire che l'hanno perso.`] : []),
];
/** A beat to be played with the dice, told without them. `dice`: the plan asks for a roll, or answers one. */
export function undiced(threads: Thread[], steps: Step[], dice: boolean): string | null {
  if (dice) return null;
  for (const s of steps) {
    const b = threads.find((t) => t.id === s.thread)?.tappe.find((x) => x.id === s.beat);
    if (b?.prova) return `la tappa [${b.id}] si gioca con i dadi: se una giocata di questo turno la affronta davvero, chiedi prima il tiro (${[b.prova.con, b.prova.per].filter(Boolean).map(end).join(", ")}) a chi l'ha fatta, con ciò che succede se riesce e se fallisce. Se nessuno ci prova, fai solo vedere che cosa hanno davanti, senza tiro. In tutti e due i casi lascia "tappa" vuota`;
  }
  return null;
}
/** For the turn's planner. `open`: what of the story is already on stage and has not had its end. */
export function threadForTurn(threads: Thread[], w: Woven, open: string[]): string[] {
  const d = dutyOf(threads, w);
  if (!d) return threads.length ? [`Il filone principale è finito. RITMO: ${PACE.conseguenza.name}. ${PACE.conseguenza.plan}.`] : [];
  const { thread: t, beat: b } = d;
  const lived = t.tappe.filter((x) => isDone(w, t, x));
  const after = ahead(w, t)[1];
  const pace = paceNow(d);
  const turn = [b, ...ahead(w, t).slice(1)].find((x) => x.tipo === "svolta" && x.credono);
  const loud = d.open || b.tipo === "svolta" || b.tipo === "climax";
  return [
    `${t.ruolo === "principale" ? "FILONE PRINCIPALE" : "ADESSO CONDUCE IL FILONE"} «${t.nome}». Domanda: ${end(t.domanda)}. In gioco: ${end(t.posta)}.`,
    ...(lived.length ? [`Già successo: ${lived.map((x) => end(x.cosa)).join("; ")}.`] : []),
    `PROSSIMA TAPPA [${b.id}], ${b.tipo}: ${end(b.cosa)}.${b.come ? ` Come può arrivare: ${end(b.come)}.` : ""}`,
    d.open ? OPEN[d.push] : PUSHES[d.push],
    ...beatNeeds(b),
    ...((side) => (side ? [`IL FILONE [${side.thread.id}] «${side.thread.nome}» ASPETTA DA ${side.turns} TURNI. In questo turno qualcosa lo riporta davanti a loro, senza togliere spazio a ciò che stanno facendo: una persona, una notizia, un oggetto che porta verso [${side.beat.id}]: ${end(side.beat.cosa)}. Scrivi chi o che cosa in "stimolo", e la sua voce in "scopi"; se la tappa succede già, "tappa" ha "filone":"${side.thread.id}" e "id":"${side.beat.id}".`] : []))(sideDuty(threads, w)),
    ...(!d.open && d.quiet > 0 && LATER.test(b.cosa) ? [`Questa tappa ha la sua ora. Se adesso è presto, non tenerli ad aspettare: appena hanno finito ciò che stavano facendo, "guida" è "salto", fino a quell'ora.`] : []),
    ...(!turn ? [] : turn === b ? [`IL COLPO DI SCENA ribalta ciò che credono: ${end(turn.credono)}.${turn.segnali ? ` Chi ripensa a questo capisce che era già tutto lì: ${end(turn.segnali)}.` : ""} Nessuno lo annuncia e nessuno lo spiega: succede, e si vede.`]
      : [`SI PREPARA UNA SVOLTA, e non si deve capire. Per ora credono: ${end(turn.credono)}. Non smentirlo e non insinuare dubbi.${turn.segnali ? ` Di passaggio, una volta sola e senza sottolinearlo, lascia vedere: ${end(turn.segnali)}.` : ""}`]),
    ...(after ? [`Poi [${after.id}], ${after.tipo}: ${end(after.cosa)}. Non ancora.`] : []),
    ...(loud ? [] : threads.filter((x) => x !== t && ahead(w, x).length).map((x) => { const n = ahead(w, x)[0]!; return `Filone secondario [${x.id}] «${x.nome}»: ${end(n.cosa)}. Solo se una giocata ci passa${(w.born ?? []).includes(x) ? ", ed è breve: a ogni passaggio una tappa, poi si chiude" : ""}: allora "tappa" ha "filone":"${x.id}" e "id":"${n.id}".`; })),
    `RITMO: ${pace.name}. ${pace.plan}. "lunghezza" da ${pace.size.replace("-", " a ")}.`,
    ...(open.length >= OPEN_MOST ? [`CI SONO GIÀ ${open.length} COSE APERTE (${open.join(", ")}): in questo turno niente e nessuno di nuovo, se non lo porta la tappa. Fanne arrivare una a dove doveva portare, o falla uscire di scena.`] : []),
  ];
}
/** For the teller: only how, never what is coming. */
export function paceForTelling(threads: Thread[], w: Woven): string {
  if (!threads.length) return "";
  const p = paceNow(dutyOf(threads, w));
  return `Ritmo di questo momento: ${p.tell}.`;
}

/** Which beats this plan makes happen. `seen`: what of the plan reaches the players. */
export function stepsIn(said: StepSaid, threads: Thread[], w: Woven, seen: string, turn: number, /** The dice are being answered. */ rolled = false): Step[] {
  const want = said.id.toLowerCase().replace(/[^a-z0-9]/g, "").match(/t\d+$/)?.[0];
  if (!want) return [];
  const duty = dutyOf(threads, w);
  const t = threadOf(threads, said.filone) ?? duty?.thread;
  const left = t ? ahead(w, t) : [];
  const at = left.findIndex((b) => b.id === want);
  if (!t || at < 0) return [];
  // The model's word is not enough: what was planned must be there to be read, in its words for a third at least (in the
  // trial games the climax was "done" four turns before it came). After a while, something near it will do.
  const late = duty?.thread === t && duty.quiet > ROOM[duty.beat.tipo] + DRAWN[duty.beat.tipo];
  // And the fact it names must be told: copied from the script and never shown, it would become a false memory (links.ts).
  const shown = told(seen.split(/\n+/));
  const real = coverage(said.fatto, shown) >= 0.3;
  // Its dice have been thrown: passed or failed, it has happened, in words the script did not have (trial of 1/1/2027: a
  // trap already met was there again, untouched, for who came after).
  const played = rolled && real && !!left[at]!.prova;
  if (!played && Math.max(real ? coverage(left[at]!.cosa, told([said.fatto])) : 0, coverage(left[at]!.cosa, shown)) < (late ? 0.2 : 0.35)) return [];
  // The players have jumped ahead: what was in between is behind them.
  return left.slice(0, at + 1).map((b, i) => ({ thread: t.id, beat: b.id, turn, ...(i === at && real && said.fatto.length >= 12 ? { fact: said.fatto } : {}) }));
}
/** After a turn of the story. `idle`: nobody did anything, or they went round in circles. */
export function woven(w: Woven, threads: Thread[], steps: Step[], { idle = false, guide, place, lost = [], asked, done = [], inner }: { idle?: boolean; /** What was told from inside a character, by its kind; "" = nothing. */ inner?: string; done?: Done[]; guide?: Guide; place?: string; lost?: Lost[]; /** Whom the invitation was for; "" = everybody. */ asked?: string } = {}): Woven {
  const main = dutyOf(threads, w)?.thread.id;
  const quiet = w.quiet ?? 0;
  const all = [...(w.steps ?? []), ...steps];
  // A chapter is over with the last beat of its thread.
  const over = threads.filter((t) => t.capitolo && !(w.chapters ?? []).includes(t.capitolo) && steps.some((s) => s.thread === t.id) && t.tappe.every((b) => all.some((s) => s.thread === t.id && s.beat === b.id))).map((t) => t.capitolo!);
  // Brought back once: then it waits again, whether or not they have taken it up.
  const side = steps.some((s) => s.thread !== main) || sideDuty(threads, w) ? 0 : (w.side ?? 0) + 1;
  return { ...w, ...(inner ? { inside: 0, inner } : w.inside !== undefined ? { inside: w.inside + (inner === "" ? 1 : 0) } : {}), ...(lost.length ? { lost: [...(w.lost ?? []), ...lost].slice(-6) } : {}), ...(guide ? { led: [...(w.led ?? []), guide].slice(-4) } : {}), ...(place ? { places: [...(w.places ?? []), place].slice(-14) } : {}), ...(over.length ? { chapters: [...(w.chapters ?? []), ...over] } : {}), ...(asked !== undefined ? { asked: [...(w.asked ?? []), asked].slice(-6) } : {}), ...(done.length ? { done: [...(w.done ?? []), ...done].slice(-4) } : {}), side, steps: all.slice(-60), quiet: steps.some((s) => s.thread === main) ? 0 : steps.length ? quiet : quiet + (idle ? 2 : 1) };
}

/** What of a roll says what it is for. */
const aims = (t: string) => new Set(wordsOf(t).map((x) => x.slice(0, 5)));
/**
 * A roll for what the dice have just refused: the failure has decided already. The same player for a few turns, anybody
 * else in the next one or two. `ago`: turns since. And no dice at all when the climax has to end.
 */
export function rolledAgain(rolls: { chi: string; scopo: string }[], w: Woven, ago: (turn: number) => number, d: Duty | null = null): string | null {
  if (!rolls.length) return null;
  if (d?.open && d.due) return `il climax è aperto da troppo: niente tiri in questo turno. Ciò che era in gioco si decide adesso, da ciò che hanno fatto: salvo, salvo a un prezzo che resta, o perduto. Scrivilo nei fatti e compila "tappa"`;
  for (const r of rolls) {
    const mine = aims(r.scopo);
    const old = (w.lost ?? []).find((x) => {
      const same = [...aims(x.aim)].filter((k) => mine.has(k)).length;
      return ago(x.turn) <= (sameOne(x.who, r.chi) ? LOST_FOR : 2) && same >= 2 && same >= Math.min(mine.size, aims(x.aim).size) / 2;
    });
    if (old) return `il tiro di ${r.chi} (${r.scopo}) è per una cosa che i dadi hanno appena negato a ${old.who} (${old.aim}): non si ritira. Il fallimento ha già deciso: in questo turno, senza tiro, o riesce a un prezzo che si vede, o è perduta e la scena va da un'altra parte`;
  }
  return null;
}

/** The last question was "do you do this, or that?". */
export const forked = (message: string) => /(^|[\s,])o\s[^.!?]*\?["»”')\s]*$/i.test(message.trim());

/** Turns in the same place before the Master proposes to go on, and before the story moves by itself, if nothing happens there. */
const HERE_LONG = 5;
const HERE_MOST = 9;
/** Invitations in a row to the same player. */
const SAME_MOST = 3;
/** Turns without dice before the planner is told. */
const DRY = 6;
/** Whom a closing question is for, when it is one alone; "" = everybody. */
export function askedIn(message: string, names: string[]): string {
  const last = message.trim().split(/(?<=[.!?…])\s+/).slice(-2).join(" ").toLowerCase();
  const said = names.filter((n) => wordsOf(n).some((x) => new RegExp(`(?<!\\p{L})${x}(?!\\p{L})`, "u").test(last.normalize("NFD").replace(/\p{M}/gu, ""))));
  return said.length === 1 ? said[0]! : "";
}
const sameAsked = (w: Woven, names: string[]) => { const last = (w.asked ?? []).slice(-SAME_MOST); return names.length > 1 && last.length === SAME_MOST && last[0] && last.every((x) => x === last[0]) ? last[0] : ""; };
/**
 * What the invitation of a plan does wrong: a second fork in a row, always the same player, or still here when it is
 * time to go. It was only advice, and in the trials nobody took it: 58 forks in 142 answers, fourteen turns at one door.
 * `moves`: the plan goes somewhere else. `how`: where the plan says so.
 */
export function badLead(w: Woven, o: { invito: string; before: string; names: string[]; here: string; moves: boolean; guide: Guide; duty: Duty | null; how: string }): string | null {
  const stay = o.here && !o.moves && !o.duty?.open && o.duty?.beat.tipo !== "climax" ? stayed(w.places, o.here) : 0;
  const same = sameAsked(w, o.names);
  return [
    stay >= HERE_MOST && (w.quiet ?? 0) >= 3 ? `sono nello stesso posto da ${stay} turni e la storia non si muove: in questo turno la scena si sposta davvero, a partire dalla loro giocata (arrivano, passano, escono, o qualcosa li porta via), e ${o.how}`
      : stay >= HERE_LONG && !proposes(o.guide) && !(w.led ?? []).some(proposes) ? `sono nello stesso posto da ${stay} turni: o la scena si sposta adesso (${o.how}), o "guida" è "cambio_scena" o "salto" e "invito" è la proposta di andare oltre` : "",
    forked(o.before) && forked(o.invito) ? `l'"invito" è di nuovo un bivio («questo o quello?»), come nell'ultimo messaggio: una cosa sola che chiede una risposta, e una domanda aperta` : "",
    same && askedIn(o.invito, o.names) === same ? `l'"invito" è sempre per ${same}: questa volta la mossa tocca a ${o.names.filter((n) => n !== same).join(" o ")}, o a tutti` : "",
  ].filter(Boolean).join("; ") || null;
}
/** How the last invitation is to be followed, and how the next one should lead. `last`: the Master's last message. */
export function leadText(w: Woven, here: string, before = "", names: string[] = []): string[] {
  const led = w.led ?? [];
  const last = led.at(-1);
  const asked = led.some(proposes);
  const stay = here ? stayed(w.places, here) : 0;
  const same = sameAsked(w, names);
  return [
    ...(last && proposes(last) ? [`NELL'ULTIMO MESSAGGIO HAI PROPOSTO ${last === "salto" ? "un salto nel tempo" : "di cambiare scena"}: se hanno detto di sì, anche a metà, succede adesso e per intero, fino a dove comincia la cosa nuova. Se hanno fatto altro è un no: segui loro, e non riproporlo.`] : []),
    ...(stay >= HERE_LONG && !asked ? [`Sono in questo posto da ${stay} turni: se ha già dato ciò che doveva, "guida" è "cambio_scena" o "salto".`]
      : led.length >= 3 && led.slice(-3).every((g) => g === last) ? [`Gli ultimi inviti erano tutti "${last}": questa volta conduci in un altro modo.`] : []),
    ...(forked(before) ? [`L'ULTIMO INVITO ERA UN BIVIO («questo o quello?»): questa volta no. Una cosa sola che chiede una risposta, e una domanda aperta.`] : []),
    ...(same ? [`GLI ULTIMI ${SAME_MOST} INVITI ERANO TUTTI PER ${same}: adesso la mossa tocca a ${names.filter((n) => n !== same).join(" o ")}, o a tutti.`] : []),
  ];
}

// ---------- who and what is on stage, and the thread it serves ----------
// One tool, not two (the same day: "la parte sui filoni non deve essere staccata dal motivo degli oggetti e personaggi in
// scena ... un unico strumento per la coerenza degli elementi in scena, se sono di sfondo o se portano a qualcosa"): every
// entry of "scopi" is background, or names the thread it serves and the beat it leads to. What becomes of background a
// player has touched is written there too.

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
/** What ties an entry of "scopi" to the story; `sottotrama`: a small plot of its own, opened by the players. */
export const TIE = {
  filone: text(100),
  /** Of a thing: who has it, or where it is now (stakes.ts keeps it). */
  dove: text(100),
  sottotrama: z.preprocess(obj, z.object({ domanda: text(250), posta: text(300), tappe: list(text(300).pipe(z.string().min(1))) })),
};
interface Entry { nome: string; stato: string; ruolo?: Role; porta_a?: string; coerenza?: string; filone?: string; sottotrama?: { domanda: string; posta: string; tappe: string[] } }
export interface Tied { thread?: string; beat?: string; born?: Thread }
/** The thread meant, by its id or its name. */
function threadOf(threads: Thread[], said: string): Thread | undefined {
  const id = said.toLowerCase().match(/\bf\d{1,2}\b/)?.[0];
  const plain = (x: string) => x.toLowerCase().replace(/[^\p{L}\d]/gu, "");
  const name = plain(said);
  return threads.find((t) => t.id === id) ?? threads.find((t) => name.length > 5 && (plain(t.nome).startsWith(name) || name.includes(plain(t.nome)))) ?? (/principale/i.test(said) ? threads.find((t) => t.ruolo === "principale") : undefined);
}
const small = (w: Woven) => (w.born ?? []).filter((t) => ahead(w, t).length);
const mentions = (said: Set<string>, name: string) => { const word = wordsOf(mainName(name)).find((x) => !ANYBODY.has(x)); return !!word && said.has(word); };

/**
 * The entries of a plan with the thread each serves. Not said, it stays as it was, or it is the main one. A small plot is
 * born only from what a player has turned to. `plays`: what the players have just written. `movers`: who has an agenda: on
 * stage they serve what the agenda serves.
 */
export function tied<T extends Entry>(scopi: T[], threads: Thread[], w: Woven, before: Purpose[], plays: string, movers: Mover[] = []): (T & Tied)[] {
  const used = new Set([...threads, ...(w.born ?? [])].map((t) => t.id).concat((w.steps ?? []).map((x) => x.thread)));
  const said = new Set(wordsOf(plays));
  let room = BORN_MOST - small(w).length;
  return scopi.map((e): T & Tied => {
    const was = before.find((p) => sameOne(p.name, e.nome));
    if ((e.ruolo ?? was?.role) === "sfondo") return e;
    const plot = e.sottotrama;
    if (plot && plot.tappe.length > 1 && room > 0 && e.stato === "aperto" && mentions(said, e.nome) && (!was || was.role === "sfondo")) {
      let n = 1;
      while (used.has(`f${n}`)) n++;
      used.add(`f${n}`);
      room--;
      const beats = plot.tappe.slice(0, 3);
      const born: Thread = { id: `f${n}`, nome: e.nome, ruolo: "secondario", domanda: plot.domanda || e.porta_a || "", posta: plot.posta, orologio: "", tappe: beats.map((cosa, i) => ({ id: `t${i + 1}`, tipo: i === 0 ? "aggancio" : i === beats.length - 1 ? "conseguenza" : "indizio", cosa, come: "", credono: "", segnali: "" })) };
      return { ...e, thread: born.id, beat: "t2", born };
    }
    const mover = movers.find((m) => sameOne(m.name, e.nome));
    const t = threadOf(threads, e.filone ?? "") ?? threads.find((x) => x.id === (was?.thread ?? mover?.thread)) ?? threads.find((x) => x.ruolo === "principale");
    const left = t ? ahead(w, t) : [];
    if (!t || !left.length) return e;
    const want = [(e.filone ?? "").toLowerCase().match(/\bt\d{1,2}\b/)?.[0], was?.thread === t.id ? was.beat : undefined, mover?.thread === t.id ? mover.beat : undefined];
    return { ...e, thread: t.id, beat: (want.map((id) => left.find((b) => b.id === id)).find((b) => b) ?? left[0]!).id };
  });
}
/** New on stage, said to be of the story, and no thread named. */
export function unthreaded(scopi: Entry[], threads: Thread[], before: Purpose[], movers: Mover[] = []): string | null {
  if (!threads.length) return null;
  const bad = scopi.filter((e) => e.stato !== "via" && e.ruolo !== "sfondo" && !before.some((p) => sameOne(p.name, e.nome)) && !movers.some((m) => m.thread && sameOne(m.name, e.nome)) && !e.sottotrama?.tappe.length && !threadOf(threads, e.filone ?? ""));
  return bad.length ? `in "scopi" manca il "filone" di ${bad.map((e) => e.nome).join(", ")}: scrivi a quale filone di <copione> serve e a quale tappa porta. Se non porta a nessuna tappa, "ruolo" è "sfondo"` : null;
}

/** Background the players turn to in what they have just written. */
export function touchedIn(list: Purpose[], plays: string): string[] {
  const said = new Set(wordsOf(plays));
  return list.filter((p) => p.role === "sfondo" && mentions(said, p.name)).map((p) => p.name);
}
/** What the planner reads about it. */
export const touchedText = (names: string[], w: Woven): string[] => names.map((n) => `SFONDO TOCCATO: ${n}. ${(w.closed ?? []).some((c) => sameOne(c, n))
  ? "I giocatori ci tornano: a loro interessa. Adesso ha uno scopo vero" : "Era solo atmosfera e un giocatore ci è andato: decidi adesso che cosa diventa"}, e riscrivi la sua voce in "scopi"${small(w).length >= BORN_MOST ? ". Le sottotrame aperte sono già abbastanza: o serve a un filone, o si chiude" : ""}.`);
/** What was touched and has no decision yet. */
export function undecided(names: string[], scopi: Entry[]): string | null {
  const left = names.filter((n) => !scopi.some((e) => sameOne(e.nome, n) && (e.ruolo === "trama" || e.stato !== "aperto")));
  return left.length ? `un giocatore si è rivolto a ${left.join(", ")}, che era solo sfondo: riscrivi la sua voce in "scopi". O serve a un filone ("ruolo" "trama", con "filone"), o apre una "sottotrama", o si chiude in questo turno ("stato" "servito"). E fallo vedere nei fatti` : null;
}
/** What has been decided of it: a small plot is born, something closed is remembered. */
export function decided(w: Woven, scopi: (Entry & Tied)[], touched: string[], turn: number): Woven {
  const shut = touched.filter((n) => scopi.some((e) => e.stato !== "aperto" && sameOne(e.nome, n)));
  const born = scopi.flatMap((e) => (e.born ? [e.born] : []));
  return {
    ...w,
    ...(shut.length ? { closed: [...(w.closed ?? []).filter((c) => !shut.some((n) => sameOne(c, n))), ...shut].slice(-12) } : {}),
    // Its first beat is what has just happened.
    ...(born.length ? { born: [...small(w), ...born], steps: [...(w.steps ?? []), ...born.map((t) => ({ thread: t.id, beat: "t1", turn }))] } : {}),
  };
}

/**
 * The Master's secret document, one for both games: where the story goes, and under each thread who and what is on stage
 * for it. Without threads, only who is on stage.
 */
export function scriptText(o: { threads: Thread[]; w: Woven; list: Purpose[]; present: string[]; age: (since: number) => number; told: string[]; touched?: string[]; here?: string; movers?: Mover[]; /** Who can be asked what they do. */ names?: string[]; /** Turns since the last roll of the story. */ dry?: number; /** The memories already given to them (inner.ts). */ minds?: string[] }): string[] {
  const { threads, w, list, present, age } = o;
  const touched = touchedText(o.touched ?? [], w);
  if (!threads.length) return [...purposesText(list, present, age, o.told), ...touched];
  const story = list.filter((p) => p.role !== "sfondo");
  const line = (p: Purpose) => {
    const t = threads.find((x) => x.id === p.thread);
    const b = t?.tappe.find((x) => x.id === p.beat);
    return purposeLine(p, age, !t || !b ? "" : isDone(w, t, b) ? `. LA SUA TAPPA [${b.id}] È AVVENUTA: dagli la prossima in "filone", o ha finito ("servito")` : ` (tappa ${b.id})`);
  };
  const on = (t: Thread) => story.filter((p) => p.thread === t.id).map(line);
  /** Who has an agenda for this thread, on stage or not. */
  const moving = (t: Thread): string[] => {
    const all = (o.movers ?? []).filter((m) => m.thread === t.id);
    if (!all.length) return [];
    const way = (m: Mover) => (!m.beat ? "" : t.tappe.some((b) => b.id === m.beat && isDone(w, t, b)) ? ", la sua tappa è avvenuta: adesso ne affronta le conseguenze" : `, verso ${m.beat}`);
    const who = (m: Mover) => `${m.name} (${present.some((n) => sameOne(n, m.name)) ? "in scena" : "fuori scena"}${way(m)})`;
    return all.some((m) => m.text) ? [`SI MUOVONO PER [${t.id}]:`, ...all.map((m) => `- ${who(m)}${m.text ? `: ${m.text}` : ""}`)] : [`SI MUOVONO PER [${t.id}], con i passi di <piani_png>: ${all.map(who).join("; ")}.`];
  };
  const main = dutyOf(threads, w)?.thread;
  const loud = ["svolta", "climax"].includes(dutyOf(threads, w)?.beat.tipo ?? "");
  const mine = main ? on(main) : [];
  const loose = story.filter((p) => !threads.some((t) => t.id === p.thread)).map(line);
  return [
    ...threadForTurn(threads, w, story.map((p) => p.name)),
    ...leadText(w, o.here ?? "", o.told.at(-1), o.names),
    ...((o.dry ?? 0) >= DRY ? [`DA ${o.dry} TURNI NESSUN TIRO: se in questo turno c'è una giocata dall'esito incerto, con qualcosa da prendere e qualcosa da perdere, si gioca con i dadi.`] : []),
    ...touched,
    ...(main ? [mine.length ? `IN SCENA PER [${main.id}]:` : `IN SCENA PER [${main.id}]: ancora nessuno.`, ...mine, ...moving(main)] : []),
    ...threads.filter((t) => t !== main).flatMap((t) => { const here = on(t); return [...(here.length ? [`IN SCENA PER [${t.id}] «${t.nome}»${loud ? ", adesso in disparte" : ""}:`, ...here] : []), ...(loud ? [] : moving(t))]; }),
    ...(loose.length ? [`SENZA FILONE: in questo turno scrivi a quale servono, o sono sfondo, o escono di scena.`, ...loose] : []),
    innerText(w.inside, w.inner, o.minds),
    ...restText(list, present), ...saidText(o.told),
  ];
}

/** What the planner is told when the beat that was due is not there, or nothing draws the players on when it is time. */
export function beatMissing(d: Duty | null, steps: Step[], said: StepSaid, scopi: Entry[] = [], before: Purpose[] = []): string | null {
  if (!d || steps.some((s) => s.thread === d.thread.id)) return null;
  if (d.push === "draw") {
    const known = scopi.some((e) => !!e.coerenza && sameOne(e.nome, said.stimolo)) || before.some((p) => p.role !== "sfondo" && sameOne(p.name, said.stimolo));
    return said.stimolo && (known || fromInside(said.stimolo)) ? null : 'serve uno stimolo che avvicina alla tappa: in "tappa" scrivi in "stimolo" chi o che cosa lo porta, e in "scopi" la sua voce, con il "filone" e, in "coerenza", quale causa nel mondo lo mette proprio lì e proprio adesso. E fallo vedere nei fatti. Può anche nascere da dentro: in "stimolo" «ricordo» o «impulso», e che cosa in "sentire"';
  }
  if (!d.due) return null;
  const what = `la tappa [${d.beat.id}] del filone (${end(d.beat.cosa)})`;
  return said.id ? `"tappa" dice che ${what} succede, ma nei fatti non si vede: falla accadere davanti ai giocatori, con parole precise` : `${what} deve succedere in questo turno: falla nascere dalla giocata, davanti ai giocatori, e compila "tappa"`;
}
/** The clocks of the world that go on with these beats: what presses, turns or breaks. */
export function clocksMoved(threads: Thread[], steps: Step[], fronts: { id: string; nome: string }[]): string[] {
  return [...new Set(steps.flatMap((s) => {
    const t = threads.find((x) => x.id === s.thread);
    const kind = t?.tappe.find((b) => b.id === s.beat)?.tipo;
    if (!t || !kind || kind === "aggancio" || kind === "indizio" || kind === "conseguenza") return [];
    return fronts.filter((f) => clockOf(t, f)).map((f) => f.id);
  }))];
}
const clockName = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const clockOf = (t: Thread, f: { id: string; nome: string }) => !!t.orologio && [clockName(f.id), clockName(f.nome)].includes(clockName(t.orologio));
/** How far a clock can go by now: the one of a thread does not strike before its climax has come. */
export function clockMost(threads: Thread[], w: Woven, f: { id: string; nome: string; passi_totali: number }): number {
  return threads.some((t) => clockOf(t, f) && ahead(w, t).some((b) => b.tipo === "climax")) ? f.passi_totali - 1 : f.passi_totali;
}

// ---------- the agendas, on the same threads ----------
// The same day: "la meccanica delle agende e dei filoni siano strettamente correlate. è importante che non ci siano cose
// contrastanti". In the trial games they did clash: a brigadier had sealed the mill by his agenda while it was still the
// evening before, and the priest's had the climax at a fixed hour, out of everybody's sight. So whoever has an agenda
// moves for a thread, or is said to be background; a step that IS a beat waits for the beat; and a beat that has
// happened carries along the steps that led to it.

/** Who has an agenda, the thread it serves and the beat it goes towards. `text`: what it is, where no other block says it. */
export interface Mover { name: string; thread: string; beat?: string; text?: string }
export interface Weave { threads: Thread[]; w: Woven }
/** The thread an agenda serves, by its id; "" = background, and it said so. Not said: the main one. */
export function agendaThread(said: string, threads: Thread[]): string {
  if (/sfondo|nessun/i.test(said)) return "";
  return (threadOf(threads, said) ?? threads.find((t) => t.ruolo === "principale"))?.id ?? "";
}
/** The beat a step of an agenda would bring about: as it says, when its words agree a little, or as its words say. */
export function beatOf(step: { passo: string; tappa?: string }, thread: string, { threads, w }: Weave): { beat: Beat; done: boolean } | null {
  const t = threads.find((x) => x.id === thread);
  if (!t) return null;
  const said = (step.tappa ?? "").toLowerCase().match(/\bt\d{1,2}\b/)?.[0];
  const near = t.tappe.map((beat) => ({ beat, share: coverage(step.passo, told([beat.cosa, beat.come])) + (beat.id === said ? 0.45 : 0) })).sort((a, b) => b.share - a.share)[0];
  return near && near.share >= 0.7 ? { beat: near.beat, done: isDone(w, t, near.beat) } : null;
}
/** In the preparation of a game whose people have no clock of their own: what each is after, and doing now. */
export const MoversSchema = list(z.object({ nome: text(80).pipe(z.string().min(1)), filone: text(60), tappa: text(12), vuole: text(260), adesso: text(260), poi: text(260) }));
export type MoverSaid = z.infer<typeof MoversSchema>[number];
/** Their ties, on the beats as they are kept (`rewoven` counts them again). The ids as written are forgotten. */
export function tiedMovers(said: MoverSaid[], threads: Thread[]): MoverSaid[] {
  const out = said.map((m) => {
    const filone = agendaThread(m.filone, threads);
    const beats = threads.find((t) => t.id === filone)?.tappe ?? [];
    const want = m.tappa.toLowerCase().match(/t\d{1,2}/)?.[0];
    return { ...m, filone, tappa: (beats.find((b) => b.detta === want && !!want) ?? beats.find((b) => b.id === want))?.id ?? "" };
  });
  for (const b of threads.flatMap((t) => t.tappe)) delete b.detta;
  return out;
}
/** A beat named in a text of the preparation: "f1 t5". */
const REF = /\[?\b(f\d{1,2})[\s,.:·-]{0,3}(t\d{1,2})\b\]?\s*:?\s*/i;
export function refIn(said: string): { thread: string; beat: string; rest: string } | null {
  const m = REF.exec(said);
  return m ? { thread: m[1]!.toLowerCase(), beat: m[2]!.toLowerCase(), rest: said.replace(m[0], "").trim() } : null;
}
/** Whether what waits for a beat may come out. */
export const isLived = (said: string, w: Woven): boolean => { const r = refIn(said); return !!r && (w.steps ?? []).some((s) => s.thread === r.thread && s.beat === r.beat); };
/** The beat as it is kept: to be called before `tiedMovers`, which forgets the ids as they were written. Unknown: only the text stays. */
export function tiedRef(said: string, threads: Thread[]): string {
  const r = refIn(said);
  if (!r) return said;
  const beats = threads.find((t) => t.id === r.thread)?.tappe ?? [];
  const beat = beats.find((b) => b.detta === r.beat) ?? beats.find((b) => b.id === r.beat);
  return beat ? `${r.thread} ${beat.id}${r.rest ? `: ${r.rest}` : ""}` : r.rest;
}
/** The beats named by the scenes, by their secrets and by what has to bring the players back. */
export function tiedRefs(prep: { scene: { segreti: string[]; tappe?: string[] }[]; aggancio?: { tappa: string } }, threads: Thread[]): void {
  for (const x of prep.scene) {
    x.segreti = x.segreti.map((y) => tiedRef(y, threads)).filter(Boolean);
    x.tappe = (x.tappe ?? []).map((y) => tiedRef(y, threads)).filter((y) => refIn(y));
  }
  if (prep.aggancio) prep.aggancio.tappa = refIn(tiedRef(prep.aggancio.tappa, threads)) ? tiedRef(prep.aggancio.tappa, threads) : "";
}
export const moversOf = (said: MoverSaid[] = []): Mover[] => said.map((m) => ({ name: m.nome, thread: m.filone, beat: m.tappa, text: [m.vuole && `vuole ${end(m.vuole)}`, m.adesso && `adesso ${end(m.adesso)}`, m.poi && `poi ${end(m.poi)}`].filter(Boolean).join("; ") }));

/** Why the scenes are prepared again, when a thread is over or there is none. */
export const THREAD_TASK = "Serve il filo della storia: leggi <capitoli> e <filoni>. Se il filone principale è finito, o gli manca solo la conseguenza, scrivi quello del capitolo che viene dopo: un'altra domanda, un altro posto, un'altra cosa da ottenere, non una nuova puntata di quello che si chiude. Ciò che i giocatori hanno scelto cambia come ci arrivano. Se non ce n'è nessuno, scrivilo a partire da dove sono adesso.";
/** For who prepares the next scenes. */
export function threadsForPrep(threads: Thread[], w: Woven, list: Purpose[] = []): string[] {
  return threads.flatMap((t) => [
    `[${t.id}] ${t.ruolo} «${t.nome}». Domanda: ${end(t.domanda)}. In gioco: ${end(t.posta)}.${ahead(w, t).length ? "" : " FINITO: non riproporlo."}${((on) => (on.length ? ` In scena per lui: ${on.map((p) => `${p.name} (${end(p.leads)})`).join("; ")}.` : ""))(list.filter((p) => p.thread === t.id))}`,
    ...t.tappe.map((b) => `  - [${b.id}] ${isDone(w, t, b) ? "FATTA" : "da fare"}, ${b.tipo}: ${end(b.cosa)}`),
  ]);
}
/** For the admin's page. */
export const threadsView = (threads: Thread[], w: Woven, stage: Purpose[] = [], movers: Mover[] = []) => {
  const d = dutyOf(threads, w);
  return { push: d?.push ?? null, pace: threads.length ? paceNow(d).name : null, quiet: w.quiet ?? 0, list: threads.map((t) => ({ id: t.id, name: t.nome, main: t.ruolo === "principale", question: t.domanda, stake: t.posta, stage: stage.filter((p) => p.thread === t.id).map((p) => p.name), movers: movers.filter((m) => m.thread === t.id).map((m) => ({ name: m.name, beat: m.beat ?? "" })), beats: t.tappe.map((b) => ({ id: b.id, kind: b.tipo, what: b.cosa, done: isDone(w, t, b), next: d?.beat === b })) })) };
};

// ---------- the same words in the prompts of both games ----------

export const THREADS_JSON = ` "filoni":[{"id":"f1","ruolo":"principale|secondario","capitolo":"c1","nome":"","domanda":"la domanda a cui la storia risponderà","posta":"che cosa si perde se va male, e chi lo perde","orologio":"il nome dell'orologio di <fronti> legato a questo filone, se c'è",
   "tappe":[{"id":"t1","tipo":"aggancio|indizio|ostacolo|svolta|climax|conseguenza","cosa":"il fatto preciso che succede o che i giocatori scoprono","come":"due vie per cui li raggiunge, ovunque siano e qualunque cosa facciano","dove":"il posto","si_compie":"lotta: Nome | arrivo: Luogo | vuoto","prova":{"con":"solo se si gioca con i dadi: che cosa si tira","per":"","riesce":"","benissimo":"","fallisce":""},"guadagno":{"cosa":"solo se c'è qualcosa da meritarsi","condizione":""},"credono":"solo per la svolta: che cosa credono i giocatori fino a quel momento, e perché è ragionevole crederlo","segnali":"solo per la svolta: uno o due dettagli, visti prima, che dopo acquistano un altro senso"}]}],`;
export const THREADS_RULE = `- "filoni": la spina dorsale della sessione. Il server li segue tappa per tappa: lascia spazio ai giocatori, poi li stimola, e dopo qualche turno fa succedere la tappa. Uno è "principale"; al massimo due "secondario", di solito legati al passato di un giocatore, da 2 a 4 tappe.
  - Il principale ha da 5 a 7 tappe, in ordine: aggancio (perché riguarda proprio loro), uno o due indizi, un ostacolo che stringe, una svolta, il climax, la conseguenza. Ogni tappa nasce dalla precedente con un «perciò» o un «ma», mai con un «e poi». Se senza una tappa la storia regge lo stesso, toglila.
  - "cosa" è un fatto che si vede e cambia la situazione, con i nomi: mai un'atmosfera, mai «scoprono qualcosa di strano». Un indizio dice una cosa precisa, che restringe la domanda.
  - La svolta è un colpo di scena: non una notizia in più, ma la scoperta che ciò che credevano era sbagliato, e da quel momento l'obiettivo o il nemico non è più lo stesso. "credono" è l'idea sbagliata che le tappe prima rafforzano, "segnali" i dettagli che la smentivano già. Prova: se un giocatore sveglio la indovina dalla prima tappa, è debole; se nessun dettaglio la preparava, è scorretta. Se puoi, usa un colpo di scena di <lungo_termine>. Il climax è il confronto: con chi o che cosa, che cosa devono decidere, a quale prezzo. Si gioca, non si guarda.
${SPINE_RULE}
  - Le tappe sono fatti del mondo e scoperte, mai scelte dei giocatori: non «accettano di aiutarla», ma «lei chiede aiuto davanti a tutti». Che cosa fare lo decidono loro.
  - "come" regge anche se un tiro fallisce o se vanno da un'altra parte: la tappa li raggiunge lo stesso, magari a un prezzo più alto.
  - TAPPE E AGENDE SONO LA STESSA STORIA. Dietro ogni tappa c'è qualcuno che vuole qualcosa: parti dalle agende di <lungo_termine> e di <piani_png>, se c'è, e fai che la tappa sia ciò che succede quando quel piano incontra i giocatori. Un passo già fatto è successo: nessuna tappa lo ignora. Se un'agenda porterebbe altrove, cambia la tappa o fai cambiare strada a quel personaggio, mai tutte e due le cose.
  - Le scene preparate sono i luoghi dove le tappe possono succedere: in "tappe" di ogni scena i loro id, «f1 t3». Ogni voce di "segreti" comincia con la tappa che la svela, «f1 t5: chi ha preso la chiave»: il server la tiene chiusa fino a lì e poi la libera. Ciò che sta nei segreti di una tappa già FATTA non è più un segreto. "evento" di "aggancio" è il modo in cui arriva la prossima tappa, non una storia in più: in "tappa" il suo id. Persone, oggetti e misteri che metti in scena servono a un filone, o sono sfondo.
  - Se c'è <filoni>: tieni id e nome di quelli aperti e riscrivi solo le tappe ancora da fare, adatte a dove sono arrivati i giocatori e a ciò che hanno scelto. Quelle FATTE non si ripetono e non si copiano. Non allontanare il climax: se mancano poche tappe, restano poche (il server taglia quelle in più). Un filone finito non torna: il principale nuovo ha un id nuovo e racconta il capitolo dopo. Se a quello di adesso manca solo la conseguenza, non riscriverlo: scrivi il nuovo, che comincia quando finisce.`;
export const THREAD_JSON = `"tappa":{"filone":"","id":"la tappa di <copione> che succede in questo turno; vuoto se non ne succede nessuna","fatto":"la frase dei fatti in cui si vede","stimolo":"solo quando <copione> lo chiede: il nome di chi o che cosa entra per stimolare i giocatori; la sua voce sta in scopi"}`;
/** `kinds`: what can be on stage in this game. `to`: whom they speak to. */
export const stageJson = (kinds: string, to: string) => `"scopi":[{"nome":"","tipo":"${kinds}","ruolo":"trama|sottotrama|sfondo","filone":"a quale filone serve e a quale tappa porta: «f1 t3»; vuoto per lo sfondo","perche":"","coerenza":"perché proprio qui e proprio adesso","porta_a":"","dove":"solo per un oggetto: chi ce l'ha in mano o dov'è, alla fine del turno","spunto":"che cosa lo porta a parlare ${to}; vuoto se non parla","stato":"aperto|servito|via","sottotrama":{"domanda":"solo se ruolo è sottotrama","posta":"","tappe":["ciò che succede adesso","come finisce"]}}]`;
/**
 * The one rule for who and what is on stage and for where the story goes, the same in both games. `who`: how the players'
 * characters are called. `things`: what has an entry. `seen`: an example of how somebody starts talking. `more`: what only this game needs.
 */
export const scriptRule = (o: { who: "i giocatori" | "i PG"; things: string; seen: string; more?: string; /** What only this game asks of what the characters feel. */ inner?: string }) => {
  const { who } = o;
  const to = who === "i PG" ? "ai PG" : "ai giocatori";
  return `IL COPIONE: <copione> è il tuo documento segreto, uno solo: i filoni della storia, tappa per tappa, e sotto ogni filone chi e che cosa è in scena per lui. ${who === "i PG" ? "I PG" : "I giocatori"} non lo leggono mai, e niente di ciò che c'è scritto si dice o si spiega nei fatti.
- OGNI COSA IN SCENA È SFONDO, O PORTA A QUALCOSA. Ha una voce sola, in "scopi", che scrivi prima dei fatti: ${o.things}, un oggetto che si nota, un evento (un rumore, un guasto, un arrivo, una notizia, un cambio improvviso).
  - "ruolo" "trama": serve a un filone. "filone" dice quale e a quale tappa porta («f1 t3»). "perche": che cosa vuole, o che cosa significa. "porta_a": che cosa succede di preciso quando ha fatto la sua parte, non ciò che chiede in cambio: un indizio, un aiuto, un ostacolo, una scelta, una minaccia, un passo verso quella tappa. Se non sai a quale tappa porta, è sfondo.
  - "ruolo" "sfondo": c'è perché il posto respiri. "perche" dice in poche parole che cosa dà alla scena; "filone" e "porta_a" restano vuoti. Mezza frase di passaggio, dentro un fatto che parla d'altro: mai al centro, mai per primo a parlare, mai indizi o misteri, mai in chiusura o nell'invito. CHI HA UNA BATTUTA NON È SFONDO. I dettagli che nessuno deve notare (folla, versi, odori) non hanno voce.
  - "coerenza": che cosa nel mondo la fa trovare proprio qui e proprio adesso: che lavoro fa, da dove viene, che cosa l'ha causata, che ora è, quale fatto già successo ci porta. Prova: se un giocatore chiedesse «e questo che ci fa qui, adesso?», "coerenza" è la risposta. Chi arriva stava facendo altro, e si capisce che cosa; un oggetto l'ha lasciato qualcuno; un evento ha una causa, anche se ancora non si vede. «Per atmosfera», «per caso», «per far avanzare la trama» non sono risposte. Se non la sai scrivere, non metterla in scena: usa ciò che c'è già. Nei fatti si vede solo il segno (gli abiti da lavoro, la cassa che sta portando, il fumo da nord), mai la spiegazione.
  - "stato": "aperto" se è nuova o se cambia; "servito" quando ha dato ciò che doveva, anche se comincia e finisce in questo turno; "via" quando esce di scena. Non riscrivere le voci uguali, e per chi c'è già usa lo stesso nome. Al massimo due cose nuove per turno.${o.more ? ` ${o.more}` : ""}
- LE AGENDE SERVONO IL COPIONE. Chi ha un suo piano si muove per un filone: lo trovi sotto «SI MUOVONO PER». Ciò che fa avvicina la prossima tappa, la complica o ne lascia un segno: mai una storia parallela. Un passo che è già una tappa non succede fuori scena né prima del suo momento: aspetta lei. Una tappa già avvenuta vale per tutti: nessuno la rifà, la smentisce o fa finta di niente. Se un'agenda e <copione> non vanno d'accordo, vale <copione> e l'agenda cambia strada.
- UN OGGETTO STA IN UN POSTO SOLO. In <copione> c'è scritto chi ce l'ha o dov'è: resta lì finché qualcuno non lo prende nei fatti, e allora riscrivi la sua voce con il nuovo "dove". Non cambia aspetto, marca o colore.
- CHI SCOPRE UNA COSA, LA SA. Una notizia già data ${to} non torna come nuova: chi la porta dopo scopre che loro la sanno, e aggiunge un pezzo o ne mostra l'effetto. Un tiro che va bene dà sempre qualcosa che prima non avevano.
- SI VEDE SOLO CIÒ CHE SI PUÒ VEDERE DA QUI. Ciò che succede altrove non si racconta: niente «intanto, a casa di Orsola…». Arriva se qualcuno lo porta, se si sente, se si trova la traccia.
- TUTTO VA PORTATO A TERMINE. A ogni turno chi è al centro fa un passo verso la sua tappa; gli altri aspettano il loro momento. Quando la tappa avviene, chi la portava ha finito: esce, o serve alla prossima. CHI HA GIÀ FATTO UN'OFFERTA O UNA DOMANDA non la rifà: se non ha avuto risposta cambia strada (ne dà un pezzo gratis, chiede un'altra cosa, si offende, lo racconta a un altro, se ne va), ma non dice il contrario di prima. Una richiesta fatta a qualcuno riceve la risposta in questo turno: sì, no, o a che patto.
- SFONDO TOCCATO. Quando una giocata punta su qualcosa che era solo di contorno, anche un dettaglio del racconto che non aveva voce, chiediti a che cosa può servire e scrivi la sua voce nuova:
  - "ruolo" "trama", con il "filone": diventa un modo naturale di arrivare alla prossima tappa. È la prima scelta, se il legame regge senza forzature.
  - "ruolo" "sottotrama": merita una storia sua, breve, legata a chi l'ha toccato. Compila "sottotrama": due o tre tappe e una fine. Solo se il giocatore ci mette interesse vero.
  - "stato" "servito": il giocatore ottiene subito ciò che voleva, o una risposta gentile e completa, e nello stesso turno qualcosa rimette in moto la scena. Niente misteri, niente domande che invitano a insistere.
${stanceRule}
${innerRule(who, o.inner)}
- NESSUNO ATTACCA DISCORSO DAL NULLA. Chi rivolge la parola ${to} ha uno "spunto": che cosa ha appena visto, sentito o saputo di loro, o che cosa gli serve proprio da loro. La sua prima frase parte da lì, e chi legge deve capirlo (${o.seen}). Se sono ${who} a rivolgersi a lui, lo spunto è quello. Chi passa non sa che cosa cercano né che cosa serve alla trama: non commenta da solo fatti, gruppi, simboli o storie del passato davanti a degli sconosciuti. Senza spunto non parla: passa, guarda un attimo di troppo, fa la sua cosa in un modo che si nota, e lascia loro la scelta di avvicinarsi. È già un indizio.
- UN POSTO VIVO NON È UNA STORIA IMPANTANATA. La storia si impantana quando un turno finisce e niente è più chiaro, più vicino o più difficile di prima: questo non deve succedere mai due turni di fila. Una persona misteriosa, un oggetto strano, un rumore che inquieta appartengono a un filone o non ci sono. Prima di aggiungerne uno, fai tornare ciò che è già in scena e fai capire che cosa significa: chi è stato notato due volte, la terza fa qualcosa che conta.
- CONDUCI SENZA STRINGERE. ${who === "i PG" ? "I PG" : "I giocatori"} scelgono che cosa fare e come; tu scegli che cosa il mondo mette loro davanti. Finché esplorano, parlano e inventano con gusto, seguili: è gioco, non tempo perso. Quando <copione> dice che serve uno stimolo, metti in scena una cosa sola che li riguarda e li fa muovere. Quando il mondo si muove da solo, la tappa succede attorno a loro e chiede una risposta, qualunque sia. Mai un ordine, mai una strada sola, mai una porta chiusa per costringerli.
- UNA SVOLTA NON SI REGALA. Finché <copione> dice che si prepara, chi conosce la verità non la dice a chi gliela chiede: risponde con una cosa vera, utile e incompleta, che regge ciò che credono. Arriva quando la scoprono con i loro occhi, o quando qualcuno è costretto a mostrarla: mai in una battuta di passaggio, mai raccontata a cose fatte.
- UN TIRO FALLITO NON CHIUDE LA STRADA, E NON SI RITIRA. Ciò che serve alla storia arriva lo stesso, ma peggio: davanti alla persona sbagliata, con meno tempo, a un prezzo più alto. Il fallimento decide: la situazione dopo non è quella di prima, e per la stessa cosa non si chiede un altro tiro, a nessuno.
- L'INVITO È DOVE CONDUCI. È l'ultima cosa che leggono i giocatori: invita a giocare, e intanto li guida. Di solito è una domanda sola, che lascia aperta ogni risposta; «fai questo o quello?» è raro, e mai in due messaggi di fila. Scegli come in "guida", e cambia modo secondo il momento:
  - "aperto": ciò che succede adesso chiede una mossa, e ogni risposta va bene.
  - "avanti": ciò che hanno davanti porta verso la prossima tappa, e si sente che è il momento di muoversi: qualcuno parte, una porta sta per chiudersi, un'ora scade.
  - "altro": insistono sulla stessa cosa o con la stessa persona. Mostra un altro modo di prenderla, o un'altra cosa da fare tra quelle che conoscono.
  - "cambio_scena": qui c'è poco da prendere ancora. Chiedi chiaramente se vogliono fare altro qui o andare oltre, e dove: «Volete restare ancora al molo, o salite alla grotta?».
  - "salto": fino alla prossima cosa che conta ci sono ore vuote. Proponi di saltarle, e fino a quando: «Aspettate la bassa marea, verso mezzogiorno, o prima fate qualcosa?». Se ciò che conta succede stanotte o domani, nessuno resta in scena ad aspettarlo.
  Le ultime due sono proposte: succedono nel prossimo turno, e solo se dicono di sì. Nomina solo luoghi, persone e ore che conoscono già: mai che cosa troveranno.
- DUE O PIÙ GIOCATORI: l'invito non tocca sempre allo stesso. Chi non ha avuto la parola da un po' è il prossimo, con qualcosa che riguarda lui.
- RITMO: segui quello scritto in <copione>. La tensione sale tappa dopo tappa, con un respiro dopo i momenti forti.`;
};
/** What an agenda is made of, in both games. `when`: how a date is written. */
export const agendaJson = (when: string, plot = true) => `{"agende": [{"nome": "string", ${plot ? '"filone": "f1|sfondo", ' : ""}"carattere": "string", "obiettivo": "string", "crede": "string", "dove": "string",
 "piano": [{"passo": "string", "come": "string", "entro": "${when}", "traccia": "string", "fatto": false${plot ? ', "tappa": ""' : ""}}],
 "se_va_male": "string", "contrasto": "string", "limite": "string"}]${plot ? ',\n "secondari": [{"nome": "string", "carattere": "string", "vuole": "string", "reazione": "string"}]' : ""}}`;
/** Agendas and threads are one story. `to`: "ai PG", "agli allenatori". */
export const agendaThreadsRule = (to: string, such: string) => `- AGENDE E FILONI SONO UNA STORIA SOLA. In <filoni> ci sono le tappe della sessione: FATTA è già successa, "da fare" arriverà davanti ${to}. Ogni agenda serve un filone: in "filone" il suo id. Il personaggio è la causa di una tappa, il suo ostacolo, o chi ne subisce le conseguenze. Chi vive la sua vita e non tocca la trama ha «sfondo», e al massimo è uno.
  - I suoi passi preparano la prossima tappa, la complicano o ne lasciano un segno prima. Se un passo È una tappa da fare (${such}), scrivi il suo id in "tappa": il sistema lo ferma finché la storia non ci arriva, e succede davanti ${to}. In tutti gli altri passi "tappa" resta vuota.
  - Nessun passo fuori scena fa da solo ciò che è di una tappa, la rende impossibile o la svela prima. Nessun passo ripete o smentisce una tappa FATTA: chi c'era se ne ricorda, e il suo piano parte da lì.
  - Due personaggi possono volere cose opposte sulla stessa tappa: è il conflitto. Non possono avere due piani che rendono vere due storie diverse.`;
/** For the long term plan of both games. */
export const PLAN_THREADS_RULE = `- In <filoni>, se c'è, ci sono le tappe della sessione: FATTA è successa davvero, "da fare" arriverà. Il tuo piano racconta la stessa storia. Ogni voce di "agende_png" ha in "filone" l'id di quello per cui quel personaggio si muove, o «sfondo» se vive la sua vita e non tocca la trama; ciò che fa adesso non anticipa e non consuma una tappa da fare. Anche "colpi_di_scena", "semi" e "fili_pg" hanno "filone": quale filone nutrono, o da quale ne può nascere uno nuovo; vuoto solo se riguardano un capitolo lontano. Un "orologio" legato a un filone ha lo stesso nome che ha in <filoni>. "colpi_di_scena" e "indicazioni_turno" non svelano prima una svolta di <filoni> e non la contraddicono.`;
