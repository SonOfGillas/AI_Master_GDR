/**
 * The daily reminder (Riccardo, 23/12/2026: "una push notification ogni 24H che ricorda ai player mancanti di
 * giocare"): only to who the story is waiting for, never at night.
 */
export const REMIND_EVERY_MS = 24 * 3_600_000;
/** After a week without the Master moving on, the match is left alone until someone plays again. */
export const REMIND_MAX = 7;
const FROM_HOUR = 9;
const TO_HOUR = 22;

const romeHour = (ms: number) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" }).format(ms));

/** `ms` itself by day; at night the first quarter of an hour from 9:00, Italian time. */
export function dayTime(ms: number): number {
  const step = 15 * 60_000;
  let t = ms;
  while (romeHour(t) < FROM_HOUR || romeHour(t) >= TO_HOUR) t = Math.floor(t / step) * step + step;
  return t;
}
