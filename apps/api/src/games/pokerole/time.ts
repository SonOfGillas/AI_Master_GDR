import type { Light } from "./growth";

// The clock of a Pokérole story: minutes from the midnight before its first day. The server keeps it and does the
// sums; the planner only says how long the turn takes, or until what time. Shown on top of every answer (Riccardo,
// 23/12/2026: "all'inizio di ogni messaggio del Master segna la data e l'ora"). There is no calendar in that world:
// the days of the journey are counted.

const DAY = 1_440;
/** A turn never skips more than this. */
const LONGEST = 14 * DAY;
/** A turn whose length nobody has said. */
export const USUAL = 10;

const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (m: number) => Math.floor(m / DAY) + 1;
export const hourOf = (m: number) => `${two(Math.floor((m % DAY) / 60))}:${two(m % 60)}`;
export const sayTime = (m: number) => `Giorno ${dayOf(m)}, ore ${hourOf(m)}`;

/** After "fino": "alle 12:20", "al giorno 2, ore 07:00". */
export const sayUntil = (now: number, m: number) => (dayOf(now) === dayOf(m) ? `alle ${hourOf(m)}` : `al giorno ${dayOf(m)}, ore ${hourOf(m)}`);

/** For who tells it. */
export const saySpan = (from: number, to: number) => `Il turno comincia: ${sayTime(from)}, ${momentOf(from)}. Finisce: ${to > from ? `${sayTime(to)}, ${momentOf(to)}` : "nello stesso momento"}. Se qualcuno dice l'ora, dice quella della fine.`;

const PARTS: [number, string][] = [[5, "notte"], [7, "alba"], [12, "mattina"], [17.5, "pomeriggio"], [19.5, "tramonto"], [22, "sera"], [24, "notte"]];
/** How many times eight hours have gone by, over however many turns: a night cut in two still counts whole. */
export const eightsIn = (from: number, to: number) => Math.floor(to / 480) - Math.floor(from / 480);
/** "mattina", "sera"…: the part of the day an hour belongs to. */
export const momentOf = (m: number) => PARTS.find(([until]) => (m % DAY) / 60 < until)![1];
/** For what depends on daylight. */
export const lightOf = (m: number): Light => {
  const h = (m % DAY) / 60;
  return h >= 6 && h < 17.5 ? "giorno" : h >= 17.5 && h < 19.5 ? "tramonto" : "notte";
};

/** "20 minuti dopo", "2 ore dopo", "il giorno dopo"; "" when no time has passed. */
export function sayPassed(from: number, to: number): string {
  const n = to - from;
  if (n <= 0) return "";
  const days = dayOf(to) - dayOf(from);
  if (n >= 6 * 60 && days >= 1) return days === 1 ? "il giorno dopo" : `${days} giorni dopo`;
  const [h, m] = [Math.floor(n / 60), n % 60];
  return `${[h ? `${h} ${h === 1 ? "ora" : "ore"}` : "", m ? `${m} ${m === 1 ? "minuto" : "minuti"}` : ""].filter(Boolean).join(" e ")} dopo`;
}

/** "7:30", "07.30", "ore 7": minutes from midnight; null = it says no hour. */
export function readHour(text: string): number | null {
  const m = /(\d{1,2})(?:[:.](\d{2}))?/.exec(text);
  const n = m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : DAY;
  return n < DAY && Number(m![2] ?? 0) < 60 ? n : null;
}

const STARTS: [RegExp, number][] = [[/alba/i, 360], [/pomerig/i, 900], [/tramont/i, 1_080], [/sera/i, 1_200], [/nott/i, 1_350], [/mezzog/i, 720]];
/** Where the clock starts from words: a story of before it, or an opening that says no hour. */
export const startOf = (moment: string, hours = 0) => Math.floor(hours / 24) * DAY + (STARTS.find(([re]) => re.test(moment))?.[1] ?? 540);

export interface Span { minuti: number | null; fino_a: string; ore: number }
/** The time at the end of a turn. An hour said wins over the length, and is the next one that comes. */
export function advance(now: number, t: Span): number {
  const long = t.minuti ?? (t.ore ? t.ore * 60 : null);
  const until = readHour(t.fino_a);
  if (until !== null) {
    let to = (dayOf(now) - 1) * DAY + until;
    while (to < now) to += DAY;
    // Several days, and then an hour: the one nearest to the length said.
    if (long !== null) while (Math.abs(to + DAY - now - long) < Math.abs(to - now - long)) to += DAY;
    // A few minutes that would make it tomorrow: the hour was a slip.
    if (long === null || long < 60 ? to - now < DAY - 60 : true) return Math.min(now + LONGEST, to);
  }
  return now + Math.min(LONGEST, Math.max(0, long ?? USUAL));
}
