import { z } from "zod";
import { addMinutes, minutesBetween, parseTime } from "./clock";
import { sameOne, wordsOf } from "./stakes";

// What has been agreed for an hour, in both games (trial of 1/1/2027: five appointments in one story, the clock went past
// them all and nobody noticed, because they were only words in a plan). The server keeps them, compares them with the
// clock, sends back a turn that goes over one in silence, and asks what has become of those gone by. Hours are as the
// shared clock writes them (clock.ts).

const text = (n: number) => z.coerce.string().trim().transform((x) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x)).catch("").default("");
const STATES = ["preso", "rispettato", "saltato", "annullato"] as const;
/** In the turn's plan, and in the preparation for those the scenario sets. A wrong one disappears. */
export const DatesSchema = z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => {
  const r = z.object({ chi: text(80), cosa: text(200).pipe(z.string().min(1)), dove: text(100), quando: text(40), stato: z.enum(STATES).catch("preso").default("preso") }).safeParse(x);
  return r.success ? [r.data] : [];
}).slice(0, 6));
export type DateSaid = z.infer<typeof DatesSchema>[number];
/** `over`: how it ended; it stays a while, so that nobody makes it again. */
export interface Appointment { who: string; what: string; where: string; at: string; over?: "rispettato" | "saltato" | "annullato";
  /** Set by the scenario, and the players have not been told of it. */
  hidden?: true }

const KEEP = 12;
/** Minutes after its hour in which one is still in time. */
const GRACE = 20;
/** Shorter than this before the hour: everybody feels it. */
const SOON = 90;
const roots = (t: string) => new Set(wordsOf(t).filter((w) => w.length > 3).map((w) => w.slice(0, 5)));
/** With the same person, half the words of the shorter one: "incontro al pozzo" is "l'incontro con Mirta al vecchio pozzo". */
const same = (a: { who: string; what: string }, b: { who: string; what: string }) => {
  if (a.who && b.who && !sameOne(a.who, b.who)) return false;
  const [x, y] = [roots(a.what), roots(b.what)];
  return !x.size || !y.size ? a.what === b.what : [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.5;
};

/** Those of before with what this turn says. `read`: an hour as the game writes it → as the clock does, or "". */
export function afterDates(old: Appointment[], said: DateSaid[], now: string, read: (quando: string, now: string) => string = (x) => parseTime(x), hidden = false): Appointment[] {
  const list = [...old];
  for (const s of said) {
    const at = read(s.quando, now);
    const it = { who: s.chi, what: s.cosa.replace(/[.\s]+$/, ""), where: s.dove };
    const i = list.findIndex((x) => same(x, it) && (!x.over || s.stato !== "preso" || x.at === at));
    const was = list[i];
    if (s.stato !== "preso") { if (was && !was.over) list[i] = { ...was, over: s.stato }; continue; }
    // One without an hour that can be read, or already past, is not an appointment.
    if (!at || at <= now) continue;
    // Said on stage it is theirs; written again by who prepares the scenes, it stays as it was.
    if (was) { if (!was.over) list[i] = { who: was.who || it.who, what: was.what, where: it.where || was.where, at, ...(hidden && was.hidden ? { hidden: true as const } : {}) }; }
    else list.push({ ...it, at, ...(hidden ? { hidden: true as const } : {}) });
  }
  while (list.length > KEEP) list.splice(Math.max(0, list.findIndex((x) => x.over)), 1);
  return list;
}
const open = (list: Appointment[]) => list.filter((x) => !x.over).sort((a, b) => a.at.localeCompare(b.at));
/** Gone by, and nobody has said what came of it. */
export const missed = (list: Appointment[], now: string) => open(list).filter((x) => minutesBetween(x.at, now) > GRACE);
const title = (x: Appointment) => `${x.what}${x.who ? `, con ${x.who}` : ""}${x.where ? `, ${x.where}` : ""}`;
const howLong = (n: number) => (n >= 2_880 ? `${Math.round(n / 1_440)} giorni` : n >= 60 ? `${Math.floor(n / 60)} or${n < 120 ? "a" : "e"}${n % 60 && n < 600 ? ` e ${n % 60} minuti` : ""}` : `${n} minuti`);

/** For who plans the turn. `say`: how the game writes an hour. */
export function datesText(list: Appointment[], now: string, say: (t: string) => string): string[] {
  return open(list).map((x) => {
    const left = minutesBetween(now, x.at);
    if (-left > GRACE) return `- PASSATO DA ${howLong(-left).toUpperCase()}, era ${say(x.at)}: ${title(x)}. In questo turno si sa che cosa ne è stato: chi aspettava se n'è andato, ha fatto senza di loro, si è offeso, li manda a cercare. In "appuntamenti" scrivi la sua voce con "stato" "saltato", o "rispettato" se ci sono andati.`;
    if (left <= 0) return `- È L'ORA: ${title(x)}. Comincia in questo turno, se sono lì; se sono altrove qualcuno li sta aspettando.`;
    return `- ${left <= SOON ? `MANCANO ${left} MINUTI, e si sente` : `tra ${howLong(left)}`} (${say(x.at)}): ${title(x)}.${x.hidden ? " LORO NON LO SANNO: se ne vedono solo i segni." : ""}`;
  });
}
/** A turn that runs over an appointment, and says nothing of it: it stops there, or tells what came of it. null = fine. */
export function overrun(list: Appointment[], said: DateSaid[], from: string, to: string, say: (t: string) => string): string | null {
  const x = open(list).find((a) => a.at > from && minutesBetween(a.at, to) > GRACE && !said.some((s) => s.stato !== "preso" && same(a, { who: s.chi, what: s.cosa })));
  return x ? `il turno arriva a ${say(to)} e passa sopra un appuntamento, ${say(x.at)}: ${title(x)}. O il tempo si ferma a quell'ora e la scena ci arriva, o i fatti dicono che cosa ne è stato, e in "appuntamenti" la sua voce ha "stato" "rispettato" o "saltato"` : null;
}
/** What a long activity would make them miss, to be said before they say yes: only what they know of. */
export const lostBy = (list: Appointment[], from: string, minutes: number): string[] => open(list).filter((x) => !x.hidden && x.at > from && x.at < addMinutes(from, minutes)).map(title);
/** Gone by, and this plan too says nothing of it; null = fine. */
export function unkept(list: Appointment[], now: string, said: DateSaid[]): string | null {
  const left = missed(list, now).filter((x) => !said.some((s) => s.stato !== "preso" && same(x, { who: s.chi, what: s.cosa })));
  return left.length ? `l'ora è passata, e il piano non dice che cosa ne è stato: ${left.map(title).join("; ")}. Fallo sapere nei fatti (chi aspettava che cosa ha fatto?), e in "appuntamenti" scrivi la voce con "stato" "saltato" o "rispettato"` : null;
}

// ---------- the same words in the prompts of both games ----------

export const datesJson = (when: string) => `"appuntamenti":[{"chi":"con chi","cosa":"","dove":"","quando":"${when}","stato":"preso|rispettato|saltato|annullato"}]`;
/** In the preparation: only those the scenario sets. */
export const PREP_DATES_RULE = `- "appuntamenti": solo ciò che lo scenario fissa per un giorno o un'ora precisi e che deve ancora succedere (una partenza, una cerimonia, una finale, l'ora in cui qualcuno agisce). In <appuntamenti> ci sono quelli già presi: le scene ne tengono conto, e una scena che succede a quell'ora non si prepara per un'altra.`;
export const DATES_RULE = `APPUNTAMENTI E SCADENZE: in "appuntamenti" metti ogni cosa che in questo turno viene fissata per un'ora, con la data e l'ora precise: un incontro («vieni alle dieci»), una partenza, una chiusura, un ultimatum. In <appuntamenti> ci sono quelli già presi: il server li confronta con l'orologio e un turno non ci passa sopra in silenzio. Quando uno si compie o salta, riscrivi la sua voce con lo "stato" nuovo. Non far passare le ore senza nominarli: chi aspetta si fa vivo, chi ha fretta lo dice.`;
