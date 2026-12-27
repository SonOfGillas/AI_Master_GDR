import { TYPES } from "./data.js";

// What hurts a Pokémon and what does not, ready to be drawn: from the worst to the best. A type it
// fears adds one to the damage that gets through, two when both its types fear it; and the other way round.

const GROUPS = [
  ["awful", "Doppia debolezza", "+2", "danni"], ["weak", "Debolezza", "+1", "danno"], ["good", "Resistenza", "−1", "danno"], ["great", "Doppia resistenza", "−2", "danni"], ["immune", "Immunità", "0", "danni"],
];

/** The two sides of the panel, each with only the groups that have something in them. */
export function versus(m) {
  const of = { awful: m.weak.filter((x) => x.double), weak: m.weak.filter((x) => !x.double), good: m.resists.filter((x) => !x.double), great: m.resists.filter((x) => x.double), immune: m.immune.map((type) => ({ type })) };
  const groups = GROUPS.map(([id, name, by, unit]) => ({ id, name, by, unit, types: of[id].map((x) => x.type) })).filter((g) => g.types.length);
  const known = new Set(groups.flatMap((g) => g.types));
  return {
    bad: groups.filter((g) => g.id === "awful" || g.id === "weak"),
    fine: groups.filter((g) => g.id !== "awful" && g.id !== "weak").sort((a, b) => ["immune", "great", "good"].indexOf(a.id) - ["immune", "great", "good"].indexOf(b.id)),
    /** Those that do what they always do. */
    plain: TYPES.filter((t) => !known.has(t)),
  };
}
