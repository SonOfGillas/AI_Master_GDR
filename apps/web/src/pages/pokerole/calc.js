// Where a roll comes from, for who asked to see it ("Extra info"). Pure, so it can be tested; calc.jsx draws it.

const EXTRA_KEY = "aimaster.pk_extra";
export const extraOn = () => {
  try {
    return localStorage.getItem(EXTRA_KEY) === "on";
  } catch {
    return false;
  }
};
export const setExtra = (on) => {
  try {
    localStorage.setItem(EXTRA_KEY, on ? "on" : "off");
  } catch { /* private window */ }
};

/** Colours of what adds: enough to tell the pieces apart. */
const HUES = 6;

/**
 * The pieces with their colour, the total, and the same thing as a row of units: what adds in its colour, and
 * at the end as many crossed out as are taken away.
 */
export function row(parts) {
  let hue = 0;
  const pieces = parts.map((p) => ({ ...p, look: p.hidden ? "hidden" : p.by < 0 ? "less" : `c${hue++ % HUES}` }));
  const units = pieces.flatMap((p) => Array.from({ length: Math.max(0, p.by) }, () => ({ look: p.look, out: false })));
  const less = -pieces.reduce((n, p) => n + Math.min(0, p.by), 0);
  for (let i = Math.max(0, units.length - less); i < units.length; i++) units[i].out = true;
  return { pieces, units, total: parts.reduce((n, p) => n + p.by, 0) };
}

/** What the result means: for a hit the damage, for the others whether it was enough. */
export function verdict(x, total) {
  if (x.kind === "hit") return { text: total === 1 ? "danno" : "danni", ok: total > 0 };
  const unit = total === 1 ? "successo" : "successi";
  if (x.calc.need === undefined) return { text: unit, ok: null };
  const ok = total >= x.calc.need && total > 0;
  return { text: `${unit}, ${x.calc.need === 1 ? "ne serviva 1" : `ne servivano ${x.calc.need}`}: ${ok ? "riesce" : "non basta"}`, ok };
}
