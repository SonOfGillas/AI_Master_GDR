import { z } from "zod";
import { wordsOf } from "./stakes";

// What takes long (Riccardo, 29/12/2026: "quando un player chiede di fare una cosa molto lunga digli quanto tempo gli
// richiederà, chiedigli se è sicuro e chiedi agli altri giocatori cosa vogliono fare nel frattempo"). In both games.
// The planner says how long it takes; the server asks, and once it is a yes that character is taken until that hour:
// the others go on playing, the clock moves with them, and what comes of it is told when its hour strikes.

/** Minutes from which a play is asked about before it is done. */
export const LONG = 60;
const MOST = 7 * 24 * 60;

const text = (n: number) => z.coerce.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
/** What the planner writes. A wrong item disappears. */
export const LongSchema = z.preprocess((v) => (Array.isArray(v) ? v : v ? [v] : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => {
  const r = z.object({ chi: text(60).pipe(z.string().min(1)), cosa: text(140), minuti: z.coerce.number().transform((n) => Math.min(MOST, Math.round(n))), dove: text(100) }).safeParse(x);
  return r.success && r.data.minuti >= LONG ? [r.data] : [];
}).slice(0, 6));
export type LongPlay = z.infer<typeof LongSchema>[number];

export interface Long { id: string; name: string; what: string; minutes: number; where: string; yes: boolean }
/** `others`: who was asked what they do in the meantime. `plays`: the messages it is all about. */
export interface LongAsk { asks: Long[]; others: string[] }
/** Taken until then; the clock is a number in one game, a date in the other. `play`: the message it began with. */
export interface Busy<T> { what: string; where: string; until: T; play?: number }

/**
 * Whom to ask: not twice, and not when all of the `table` do the same thing together (then the time passes for
 * everybody). `who`: those who have just said what they do.
 */
export function toAsk(plays: LongPlay[], who: { id: string; name: string }[], own: (name: string) => string | undefined, known: LongAsk | null, table: number): Long[] {
  const out: Long[] = [];
  for (const p of plays) {
    const id = own(p.chi);
    const w = who.find((x) => x.id === id);
    if (!w || out.some((x) => x.id === w.id) || known?.asks.some((x) => x.id === w.id && x.yes)) continue;
    out.push({ id: w.id, name: w.name, what: p.cosa.replace(/[.\s]+$/, ""), minutes: p.minuti, where: p.dove, yes: false });
  }
  return table > 1 && out.length === table && new Set(out.map((x) => x.minutes)).size === 1 ? [] : out;
}

/** Something long that is over. */
export interface Done { who: string; what: string; where: string; turn: number }
const alike = (a: string, b: string) => { const [x, y] = [new Set(wordsOf(a)), new Set(wordsOf(b))]; const n = [...x].filter((w) => y.has(w)).length; return n > 0 && n >= Math.min(x.size, y.size) * 0.6; };
/**
 * The same long thing just done, asked about again: in a trial game eight hours of road were agreed to three times, and
 * nobody ever got there. `ago`: turns since. null = it is another thing.
 */
export function redone(asks: Long[], done: Done[] = [], ago: (turn: number) => number): string | null {
  const was = done.filter((d) => ago(d.turn) < 4 && asks.some((a) => a.name === d.who && (d.where && a.where ? alike(d.where, a.where) : alike(d.what, a.what)))).at(-1);
  return was ? `${was.who} ha appena finito: ${was.what || "ciò che doveva fare"}${was.where ? `, e adesso è qui: ${was.where}` : ""}. Non richiederlo in "attivita_lunga": racconta dove si trova, che cosa ne è venuto e che cosa succede adesso` : null;
}
/** Those who have finished are where they went to do it. `place`: where the plan leaves them. null = fine. */
export function astray(over: { name: string; what: string; where: string }[], place: string, same: (a: string, b: string) => boolean): string | null {
  const c = over.find((x) => x.where && place && !same(x.where, place));
  return c ? `${c.name} finisce in questo turno (${c.what}) e arriva: alla fine il luogo è «${c.where}», non «${place}». Racconta l'arrivo, non la strada che manca` : null;
}

/** "circa 2 ore", "circa 1 ora e 30 minuti", "circa 2 giorni". */
export function sayLong(minutes: number): string {
  if (minutes >= 36 * 60) return `circa ${Math.round(minutes / 1_440)} giorni`;
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return `circa ${[h ? `${h} ${h === 1 ? "ora" : "ore"}` : "", m ? `${m} minuti` : ""].filter(Boolean).join(" e ")}`;
}
export const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);

/** What the players read: how long, until when ("alle 12:20"), and whether they are sure. */
export function askText(asks: Long[], others: string[], until: (minutes: number) => string, lost: (minutes: number) => string[] = () => []): string {
  return [
    ...asks.map((a) => `${a.name}${a.what ? `, ${a.what}` : ""}: ci vogliono ${sayLong(a.minutes)}, fino ${until(a.minutes)}.${((x) => (x.length ? ` Così salta: ${x.join("; ")}.` : ""))(lost(a.minutes))} Vuoi farlo davvero?`),
    others.length ? `${andList(others)}: che cosa ${others.length > 1 ? "fate" : "fai"} nel frattempo?` : "",
  ].filter(Boolean).join("\n\n");
}

/** A player who answers in writing instead of pressing the button: yes, no, or something else to do. */
export function readAnswer(said: string): boolean | null {
  const t = said.trim();
  if (/^(s[iì]|ok(?:ay)?|va bene|certo|confermo|sono sicur[oa]|sì,? sono sicur[oa])\s*[.!]*$/iu.test(t)) return true;
  return /^(no|ci ripenso|lascia stare|lascio stare|no,? grazie)\s*[.!]*$/iu.test(t) ? false : null;
}

/** One who is taken, for the turn: when it ends, and what the planner has to do with it. */
export interface Commitment<T> { id: string; name: string; what: string; where: string; until: T; /** It begins in this turn. */ fresh: boolean; play?: number; /** What the dice have already said of it. */ outcome?: string }
/**
 * For the planner. `alone`: nobody else has anything to do, so the turn goes straight to the first end.
 * `left`: minutes from the beginning of the turn to its end.
 */
export function busyText<T>(list: Commitment<T>[], alone: boolean, say: (t: T) => string, left: (t: T) => number): string[] {
  if (!list.length) return [];
  const first = Math.min(...list.map((c) => left(c.until)));
  const lines = list.map((c) => `- ${c.name}: ${c.what || "è occupato"}${c.where ? ` (${c.where})` : ""}, fino ${say(c.until)}: mancano ${left(c.until)} minuti dall'inizio di questo turno.${c.fresh ? " Il giocatore ha confermato: comincia adesso, non chiederglielo di nuovo." : ""}${c.outcome ? ` Com'è andata, da dire solo quando finisce: ${c.outcome}` : ""}`);
  return alone
    ? [...lines, `Nessun altro ha qualcosa da fare: il turno dura ${first} minuti. Racconta com'è andata a chi finisce, con una voce in "giocate" e che cosa ne ha ottenuto.`]
    : [...lines, `Il tempo di questo turno è quello delle giocate degli altri. Se è meno di ${first} minuti, chi è impegnato continua: al massimo una riga su di lui, e non ha ancora ottenuto niente. Se arriva a ${first} minuti, chi finisce torna in gioco in questo turno: una voce in "giocate" con che cosa ha ottenuto.`];
}
/** For who tells the turn: those who are still at it. */
export const stillBusyText = <T>(list: Commitment<T>[], say: (t: T) => string) => list.map((c) => `- ${c.name} è ancora occupato (${c.what}) fino ${say(c.until)}: non farlo finire, non dire com'è andata.`);
