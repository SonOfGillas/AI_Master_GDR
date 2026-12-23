// The sums of growing, for the page: points of a new rank, free moves, odds of a training session. The server
// checks everything again (apps/api/src/games/pokerole/growth.ts).

import { chance } from "./battle.js";
import { left } from "./create.js";
import { label } from "./labels.js";

const GROUPS = ["attributes", "social", "skills"];
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

export const none = () => ({ attributes: {}, social: {}, skills: {} });

/** What a new rank adds to the points already given: those stay where they are, so only the new ones move. */
export function fresh(rules, had) {
  return Object.fromEntries(GROUPS.map((k) => [k, {
    points: Math.max(0, Math.min(rules.points[k], sum(rules.room[k])) - sum(had[k])),
    room: Object.fromEntries(Object.entries(rules.room[k]).map(([name, n]) => [name, Math.max(0, n - (had[k][name] ?? 0))])),
  }]));
}

/** One spread less another, trait by trait: only what is more. */
export const over = (spread, had) => Object.fromEntries(GROUPS.map((k) => [k, Object.fromEntries(Object.entries(spread[k]).map(([name, n]) => [name, n - (had[k][name] ?? 0)]).filter(([, n]) => n > 0))]));
export const plus = (had, more) => Object.fromEntries(GROUPS.map((k) => {
  const all = { ...had[k] };
  for (const [name, n] of Object.entries(more[k])) all[name] = (all[name] ?? 0) + n;
  return [k, all];
}));

/** «Forza +1, Vitalità +2» */
export const gains = (points) => Object.entries(points).map(([k, n]) => `${label(k)} +${n}`).join(", ");

const pts = (n) => (n === 1 ? "1 punto" : `${n} punti`);
const NAMES = { attributes: "Attributi", social: "Attributi sociali", skills: "Abilità" };
/** Points still to give, or given one too many, group by group. */
export function unspent(kinds, spent) {
  return GROUPS.flatMap((k) => {
    const n = left(kinds[k], spent[k]);
    return n > 0 ? [`${NAMES[k]}: ${n === 1 ? "resta" : "restano"} ${pts(n)}`] : n < 0 ? [`${NAMES[k]}: ${pts(-n)} di troppo`] : [];
  });
}

/** How many moves of its list come for free with the rank, once these points are given. */
export const freeRoom = (g, spread) => Math.min(Math.max(0, g.moves.base_limit + (spread.attributes.percezione ?? 0) - g.moves.known.length), g.rank.free.length);
/** How many it has to forget, if its Percezione goes down. */
export const tooMany = (g, spread) => Math.max(0, g.moves.known.length - g.moves.base_limit - (spread.attributes.percezione ?? 0));

const SOURCES = { lista: "Dalla sua lista", passato: "Di quando era un'altra forma", limiti: "Oltre i suoi limiti", macchina: "Con una macchina" };
/** The lessons by where they come from. Past its limits only when it trusts enough: before that a line says so. */
export function bySource(lessons) {
  return Object.entries(SOURCES).flatMap(([source, title]) => {
    const all = lessons.filter((l) => l.source === source);
    const open = source === "limiti" ? all.filter((l) => !l.why?.startsWith("Felicità")) : all;
    if (!all.length) return [];
    return [{ source, title, lessons: open, closed: open.length ? null : all[0].why }];
  });
}

// ---------- training ----------

/** A task is tried twice at most. */
export const tryChance = (dice, minus, difficulty) => 1 - (1 - chance(dice, difficulty + minus)) ** 2;

/** Pairs that make sense as an exercise: any other can still be chosen. */
const EXERCISES = {
  forza: ["rissa", "atletica", "armi"], destrezza: ["atletica", "evasione", "lancio", "furtivita"], vitalita: ["contrasto", "atletica"], speciale: ["incanalare", "natura"], percezione: ["allerta", "natura"],
  grinta: ["intimidire"], classe: ["empatia", "etichetta"], bellezza: ["esibire"], grazia: ["fascino", "empatia"], acume: ["natura", "medicina", "scienza", "storia"],
};
/** Of those, the one with the most dice: to start from. */
export function bestPair(dice) {
  let best = null;
  for (const [attribute, skills] of Object.entries(dice)) {
    for (const skill of (EXERCISES[attribute] ?? []).filter((k) => k in skills)) if (!best || skills[skill] > best.dice) best = { attribute, skill, dice: skills[skill] };
  }
  return best;
}

/** Points to expect on average: how often it makes it, by what it earns then. */
export const expected = (mon, dice, difficulty, coach) => (tryChance(dice, mon.minus, difficulty) * (difficulty + coach / 2)) / (mon.gap === 1 ? 2 : 1);

/** The difficulty that pays most, for those who train. */
export function bestDifficulty(mons, coach, hardest) {
  const worth = (d) => mons.reduce((n, { mon, dice }) => n + expected(mon, dice, d, coach), 0);
  return Array.from({ length: hardest }, (_, i) => i + 1).reduce((best, d) => (worth(d) > worth(best) + 1e-9 ? d : best), 1);
}

/** What came of one's training, in a line. */
export const trainLine = (r) => (r.ok ? `${r.rolls.length > 1 ? "ci riesce al secondo tentativo" : "ci riesce"}: +${pts(r.points)}` : "non ci riesce, per oggi basta così");

export const GAPS = { 1: "Ti ascolta poco", 2: "Non ti ascolta" };
/** What a card says of its growth, the most important first. */
export function growBadges(p) {
  return [
    ...(p.grows?.evolution ? ["Può evolversi"] : []), ...(p.grows?.rank ? ["Può salire di rango"] : []), ...(p.grows?.retrain ? ["Può rifare i punti"] : []),
  ];
}
