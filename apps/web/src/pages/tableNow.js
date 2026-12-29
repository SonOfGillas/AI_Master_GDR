// What both games show of the table now: which messages, where each group is, what time it is.

/** The last messages, and never without the Master's last one, where the dice and the questions are. */
export const RECENT = 15;
/** How many more at each click on "Messaggi precedenti": never all of them at once. */
export const STEP = 30;
export function firstShown(messages, more = 0) {
  const master = messages.findLastIndex((m) => m.role === "master");
  const last = Math.max(0, messages.length - RECENT);
  return Math.max(0, (master < 0 ? last : Math.min(last, master)) - more);
}

/** What to ask the server for: at the opening only the last ones, then what is new. */
export const since = (after) => (after ? `after=${after}` : `last=${RECENT}`);
/**
 * How many are still on the server before the ones the page has. `res.earlier` counts those before its own first
 * message: an answer that goes less far back than what is already here says nothing new.
 */
export const stillBefore = (now, list, res) =>
  res.earlier === undefined || (list.length && res.messages.length && res.messages[0].id > list[0].id) ? now : res.earlier;

/** Night, dawn, day or dusk, from "sabato 13 ottobre 1923, ore 17:45". */
export function lightOf(time) {
  const h = Number(/(\d{1,2}):\d{2}\s*$/.exec(time ?? "")?.[1] ?? NaN);
  if (Number.isNaN(h)) return "";
  return h < 5 || h >= 21 ? "night" : h < 8 ? "dawn" : h < 18 ? "day" : "dusk";
}

/** The groups of a table, whichever game: names as text, with who is me. */
export const groupsOf = (groups, myName) => (groups ?? []).map((g) => {
  const who = g.who.map((w) => (typeof w === "string" ? { name: w, me: w === myName } : w));
  return { ...g, who, mine: who.some((w) => w.me) };
});
/** The place on top of the page: mine, or the one of the first who plays. */
export const ownGroup = (groups) => groups.find((g) => g.mine) ?? groups.find((g) => g.playing) ?? groups[0] ?? null;

const names = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);
export const groupNames = (g) => names(g.who.map((w) => (w.me ? "tu" : w.name))).replace(/^./, (c) => c.toUpperCase());
/** Why I cannot play now, when another group is on stage; null = I can. Out of game one can always write. */
export function offStage(groups) {
  if (groups.find((g) => g.mine)?.next !== false) return null;
  const on = groups.filter((g) => !g.busy && g.next !== false).flatMap((g) => g.who.map((w) => w.name));
  return `Adesso è in scena l'altro gruppo${on.length ? ` (${names(on)})` : ""}. Puoi scrivere fuori gioco.`;
}
/** What a group is doing, in a word. */
export function groupState(g, running) {
  if (g.busy) return `${g.busy.what ? g.busy.what.replace(/^./, (c) => c.toUpperCase()) : "Occupato"}, fino ${/^\d|^al/.test(g.busy.until) ? "" : "a "}${g.busy.until}`;
  if (g.next === false) return "Aspetta: adesso è in scena l'altro gruppo";
  if (!g.playing) return running ? "Aspetta il suo momento" : "Ha già risposto";
  return running ? "Il Master risponde" : "Sta giocando";
}
