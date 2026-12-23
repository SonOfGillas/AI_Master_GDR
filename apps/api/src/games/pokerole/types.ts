import { TYPES } from "./data";

export type PkType = (typeof TYPES)[number];

// What each type takes less, more, or not at all, as printed in the Italian rulebook (p. 53). Steel there does
// not resist Flying and Psychic, unlike the video games: the table wins (docs/AVANZAMENTO.md, phase 3).
const DEFENCE: Record<PkType, { resists: PkType[]; weak: PkType[]; immune: PkType[] }> = {
  normale: { resists: [], weak: ["lotta"], immune: ["spettro"] },
  acciaio: { resists: ["acciaio", "coleottero", "drago", "erba", "folletto", "ghiaccio", "normale", "roccia"], weak: ["fuoco", "lotta", "terra"], immune: ["veleno"] },
  acqua: { resists: ["acciaio", "acqua", "fuoco", "ghiaccio"], weak: ["elettro", "erba"], immune: [] },
  buio: { resists: ["buio", "spettro"], weak: ["coleottero", "folletto", "lotta"], immune: ["psico"] },
  coleottero: { resists: ["erba", "lotta", "terra"], weak: ["fuoco", "roccia", "volante"], immune: [] },
  drago: { resists: ["acqua", "elettro", "erba", "fuoco"], weak: ["drago", "folletto", "ghiaccio"], immune: [] },
  elettro: { resists: ["acciaio", "elettro", "volante"], weak: ["terra"], immune: [] },
  erba: { resists: ["acqua", "elettro", "erba", "terra"], weak: ["coleottero", "fuoco", "ghiaccio", "veleno", "volante"], immune: [] },
  folletto: { resists: ["buio", "coleottero", "lotta"], weak: ["acciaio", "veleno"], immune: ["drago"] },
  fuoco: { resists: ["acciaio", "coleottero", "erba", "folletto", "fuoco", "ghiaccio"], weak: ["acqua", "roccia", "terra"], immune: [] },
  ghiaccio: { resists: ["ghiaccio"], weak: ["acciaio", "fuoco", "lotta", "roccia"], immune: [] },
  lotta: { resists: ["buio", "coleottero", "roccia"], weak: ["folletto", "psico", "volante"], immune: [] },
  psico: { resists: ["lotta", "psico"], weak: ["buio", "coleottero", "spettro"], immune: [] },
  roccia: { resists: ["fuoco", "normale", "veleno", "volante"], weak: ["acciaio", "acqua", "erba", "lotta", "terra"], immune: [] },
  spettro: { resists: ["coleottero", "veleno"], weak: ["buio", "spettro"], immune: ["lotta", "normale"] },
  terra: { resists: ["roccia", "veleno"], weak: ["acqua", "erba", "ghiaccio"], immune: ["elettro"] },
  veleno: { resists: ["coleottero", "erba", "folletto", "lotta", "veleno"], weak: ["psico", "terra"], immune: [] },
  volante: { resists: ["coleottero", "erba", "lotta"], weak: ["elettro", "ghiaccio", "roccia"], immune: ["terra"] },
};

/** How a type hits a Pokémon: -2..2 steps (two types add up or cancel out), or null when it does nothing. */
export function effectiveness(attack: PkType, defender: PkType[]): number | null {
  let steps = 0;
  for (const t of defender) {
    const d = DEFENCE[t];
    if (d.immune.includes(attack)) return null;
    if (d.weak.includes(attack)) steps++;
    if (d.resists.includes(attack)) steps--;
  }
  return steps;
}

/** The types that matter against a Pokémon, for its sheet. */
export function matchups(defender: PkType[]) {
  const out = { weak: [] as { type: PkType; double: boolean }[], resists: [] as { type: PkType; double: boolean }[], immune: [] as PkType[] };
  for (const type of TYPES) {
    const e = effectiveness(type, defender);
    if (e === null) out.immune.push(type);
    else if (e > 0) out.weak.push({ type, double: e > 1 });
    else if (e < 0) out.resists.push({ type, double: e < -1 });
  }
  return out;
}
