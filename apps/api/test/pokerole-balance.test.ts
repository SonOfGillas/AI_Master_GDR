import { describe, expect, it } from "vitest";

import { Scale, tooHard, tune, TARGET } from "../src/games/pokerole/balance";
import { Engine, makeBook, randomDice, type Book, type MonInput } from "../src/games/pokerole/battle";
import type { MoveEntry } from "../src/games/pokerole/data";
import { crowd } from "../src/games/pokerole/encounters";
import { RANKS, PokeroleSettingsSchema } from "../src/games/pokerole/settings";

// How hard a battle is, decided before it (docs/PIANO_POKEROLE.md, 26), with invented creatures.

const move = (id: string): MoveEntry => ({
  id, name: id, type: "normale", category: "fisica", power: "2", accuracy: { text: "Forza + Rissa", traits: ["forza"], skills: ["rissa"] }, damage: "Forza + 2", effect: "Bersaglio Singolo.", flavour: "", maneuver: false, page: 1,
});
const book: Book = makeBook({ species: {}, moves: { spallata: move("spallata"), testata: move("testata") }, abilities: {}, items: {} } as never);
/** Rank by rank everything grows, as it does for real. */
function mon(id: string, rank: number): MonInput {
  const one = (n: number): [number, number] => [n, 9];
  const n = 1 + rank;
  return {
    id, ability: null, held: null,
    pokemon: { nickname: "", rank: RANKS[rank]!, nature: "calma", happiness: 2, loyalty: 2, attributes: {}, social: {}, skills: { rissa: n, evasione: n, contrasto: 1, allerta: 1 }, moves: ["spallata", "testata"] },
    species: { id: id, full_name: id, types: ["normale"], attributes: { forza: one(n + 1), destrezza: one(n + 1), vitalita: one(n + 1), speciale: one(2), percezione: one(n + 1) }, hp: 5, weight_kg: 10, portrait: null } as never,
  };
}
const person = (name: string) => ({ name, medicine: 2, athletics: 2 });
const against = (players: number, foes: number, rank = 2) => async (step: number) => new Scale(Engine.start("trainer", [
  { name: "G0", side: 0, slots: 1, trainer: person("G0"), mons: [mon("a0", rank), mon("b0", rank)] },
  { name: "X", side: 1, slots: Math.min(foes, players), trainer: person("X"), mons: Array.from({ length: foes }, (_, i) => mon(`x${i}`, rank + step)) },
  ...Array.from({ length: players - 1 }, (_, i) => ({ name: `G${i + 1}`, side: 0 as const, slots: 1, trainer: person(`G${i + 1}`), mons: [mon(`a${i + 1}`, rank), mon(`b${i + 1}`, rank)] })),
], book, PokeroleSettingsSchema.parse({}), randomDice(() => 0.5)));

describe("a battle weighed before it starts", () => {
  it("one alone against three is hopeless as it is, and stands up to them once it is made for them", async () => {
    const s = await against(3, 1)(0);
    expect(s.chance()).toBeGreaterThan(0.95);
    expect(s.chance({ bulk: 4, boss: 3 })).toBeLessThan(s.chance({ bulk: 2, boss: 1 }));
    expect(s.chance({ bulk: 2, boss: 1 })).toBeLessThan(s.chance());
  });

  it("each level comes close to the chance it is meant to have, with one opponent as with many", async () => {
    for (const foes of [1, 2, 4]) for (const players of [3, 4]) {
      const made = [];
      for (const level of ["normale", "impegnativo", "difficile", "estremo"] as const) {
        const t = await tune(level, players, foes, against(players, foes));
        expect(Math.abs(t.chance - TARGET[level]), `${players} contro ${foes}, ${level}: ${JSON.stringify(t)}`).toBeLessThan(0.17);
        made.push(t.chance);
      }
      expect(made).toEqual([...made].sort((a, b) => b - a));
    }
  });

  it("an easy one is left as it is", async () => {
    expect(await tune("facile", 3, 1, against(3, 1))).toMatchObject({ step: 0, bulk: 1, boss: 0 });
  });

  it("at the lowest rank they are made lighter with fewer HP, and the server knows when that is not enough", async () => {
    const low = (foes: number) => async (step: number) => (step < 0 ? null : against(3, foes, 0)(step));
    const t = await tune("facile", 3, 5, low(5));
    expect(t.bulk).toBeLessThan(1);
    expect([tooHard("facile", { ...t, chance: 0.08 }), tooHard("difficile", { ...t, chance: 0.45 })]).toEqual([true, false]);
  });

  it("wounds carried in do not make it easier, and one player's opponent never gets out of hand", async () => {
    const t = await tune("estremo", 1, 1, against(1, 1));
    expect([t.bulk <= 2, Math.abs(t.step) <= 1, t.boss]).toEqual([true, true, 0]);
  });

  it("how many: a trainer has those the Master says, a pack grows with the level", () => {
    expect([crowd(2, 6, "estremo", false), crowd(3, 1, "difficile", true), crowd(4, 2, "normale", true), crowd(3, 1, "normale", false)]).toEqual([null, 1, 2, 1]);
    expect((["normale", "impegnativo", "difficile"] as const).map((l) => crowd(3, 6, l, false))).toEqual([3, 4, 5]);
  });
});
