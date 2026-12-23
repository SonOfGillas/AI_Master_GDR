/**
 * The story's clock (Riccardo, 23/12/2026: "mi sembra che il tempo e l'ora e quanto passa tra gli eventi sia sempre
 * vago. All'inizio di ogni messaggio del Master segna la data e l'ora"). The server keeps date and time and does the
 * sums; the planner only says how long the turn takes. One time for each party member: a divided party can be at two
 * different hours, and meets again at the later one. Kept in the world state, so an undone turn turns it back.
 */
export const CLOCK_KEY = "orologio";
/** `ora`: the latest time anyone lives in. `chi`: the time of each party member, by name. "YYYY-MM-DDTHH:MM", no zone. */
export interface Clock { ora: string; chi: Record<string, string> }
export interface TurnTime { adesso: string; minuti: number | null; fino_a: string }

const MIN = 60_000;
const DAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
/** A turn never skips more than this: a longer jump is a mistake. */
const MAX_JUMP = 60 * 24 * 60;

const ms = (iso: string) => Date.parse(`${iso}:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 16);
/** A real date and time, or "". Seconds and zones are dropped. */
export function parseTime(s: unknown): string {
  const m = typeof s === "string" ? /(\d{4})-(\d{2})-(\d{2})[T ]+(\d{1,2}):(\d{2})/.exec(s) : null;
  if (!m) return "";
  const text = `${m[1]}-${m[2]}-${m[3]}T${m[4]!.padStart(2, "0")}:${m[5]}`;
  const t = ms(text);
  return Number.isFinite(t) && iso(t) === text ? text : "";
}
export const addMinutes = (time: string, n: number) => iso(ms(time) + Math.round(n) * MIN);
export const minutesBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / MIN);
export const later = (a: string, b: string) => (a > b ? a : b);

/** The model sometimes writes today's year (real trial: 2023 for 1923): a date too far from `now` takes its year. */
export function sameAge(time: string, now: string): string {
  if (!time || Math.abs(minutesBetween(now, time)) <= MAX_JUMP) return time;
  const fixed = [0, 1].map((n) => parseTime(`${Number(now.slice(0, 4)) + n}${time.slice(4)}`)).find((t) => t && t >= now && minutesBetween(now, t) <= MAX_JUMP);
  return fixed ?? "";
}

export function readClock(world: Record<string, unknown>): Clock | null {
  const v = world[CLOCK_KEY] as Partial<Clock> | string | undefined;
  // The admin may write just the time.
  const ora = parseTime(typeof v === "string" ? v : v?.ora);
  if (!ora) return null;
  const chi = typeof v === "object" && v?.chi && typeof v.chi === "object" ? Object.fromEntries(Object.entries(v.chi).flatMap(([k, x]) => { const t = parseTime(x); return t ? [[k, t]] : []; })) : {};
  return { ora, chi };
}

/** The time of a group: the latest among its members, who have waited for each other. */
export const timeOf = (c: Clock, who: string[]) => who.map((n) => c.chi[n]).filter((x): x is string => !!x).reduce(later, "") || c.ora;

/**
 * The clock after a turn of `who`. Without a clock yet the planner says what time it is. `usual`: the minutes when the
 * planner does not say; `frozen`: a fight or a chase, where a turn is a matter of seconds.
 */
export function advance(c: Clock | null, t: TurnTime, who: string[], o: { usual: number; frozen?: boolean }): { clock: Clock; from: string; to: string } | null {
  const from = c ? timeOf(c, who) : parseTime(t.adesso);
  if (!from) return null;
  const until = sameAge(parseTime(t.fino_a), from);
  const jump = until && until > from ? minutesBetween(from, until) : t.minuti ?? o.usual;
  const to = o.frozen || !c ? from : addMinutes(from, Math.min(MAX_JUMP, Math.max(0, jump)));
  return { clock: { ora: later(c?.ora ?? to, to), chi: { ...c?.chi, ...Object.fromEntries(who.map((n) => [n, to])) } }, from: c ? from : to, to };
}

/** "sabato 13 ottobre 1923, ore 17:45" */
export function sayTime(time: string): string {
  const d = new Date(ms(time));
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate() === 1 ? "1º" : d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ore ${time.slice(11)}`;
}

/** "20 minuti dopo", "2 ore e 15 minuti dopo", "il giorno dopo"; "" when no time has passed. */
export function sayPassed(from: string, to: string): string {
  const n = minutesBetween(from, to);
  if (n <= 0) return "";
  const days = Math.round((ms(`${to.slice(0, 10)}T00:00`) - ms(`${from.slice(0, 10)}T00:00`)) / (24 * 60 * MIN));
  if (n >= 6 * 60 && days >= 1) return days === 1 ? "il giorno dopo" : `${days} giorni dopo`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${[h ? `${h} ${h === 1 ? "ora" : "ore"}` : "", m ? `${m} ${m === 1 ? "minuto" : "minuti"}` : ""].filter(Boolean).join(" e ")} dopo`;
}

/** For the narrator: a real trial ended at 19:00 with a companion reading 18:40 on his watch. */
export const renderSpan = (from: string, to: string) =>
  `Il turno comincia: ${sayTime(from)}. Finisce: ${sayTime(to)}${to > from ? ` (passano ${minutesBetween(from, to)} minuti)` : ""}. Nell'ultima parte del racconto sono le ${to.slice(11)}: chi dice o legge l'ora dice questa, e il tempo che resta si conta da qui.`;

/** The <orologio> block of every call that must know what time it is. */
export function renderClock(c: Clock | null, who: string[]): string {
  if (!c) return "Non ancora fissato: scrivi in \"tempo.adesso\" la data e l'ora di questo momento.";
  const now = timeOf(c, who);
  const others = [...new Set(Object.entries(c.chi).filter(([n, t]) => !who.includes(n) && t !== now).map(([n, t]) => `${n}: ${sayTime(t)} (${t})`))];
  return [`Adesso: ${sayTime(now)} (${now}).`, others.length ? `Chi è altrove: ${others.join("; ")}.` : ""].filter(Boolean).join("\n");
}

/** The single call has no plan: it writes "ORA: 1923-10-13T17:45" on a line of its own, which leaves the text. */
export function takeTimeLine(raw: string): { text: string; time: string } {
  let time = "";
  const text = raw.split("\n").filter((l) => {
    const m = /^\s*[*_]*ORA[*_]*\s*:\s*(.+)$/i.exec(l);
    const t = m ? parseTime(m[1]) : "";
    if (t) time = t;
    return !t;
  }).join("\n").trim();
  return { text, time };
}
