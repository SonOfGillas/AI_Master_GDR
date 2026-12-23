import { describe, expect, it } from "vitest";

import type { Foe } from "../src/games/pokerole/arena";
import type { MoveEntry, SpeciesEntry } from "../src/games/pokerole/data";
import { armed, climbText, facedAs, grownUp, named, officialText, reward, roadText, START, typeIn, wayOf } from "../src/games/pokerole/league";
import { parse, PlanSchema } from "../src/games/pokerole/plan";

// Gyms, the League and those who come back (docs/PIANO_POKEROLE.md, chapter 14). All invented.

const sp = (id: string, num: number, stage: SpeciesEntry["stage"], rank: string, types = ["acqua"]) => ({ id, num, stage, rank, family: [1, 2, 3], types, name: id, full_name: id }) as unknown as SpeciesEntry;
const LINE = [sp("piccolo", 1, "base", "iniziale"), sp("medio", 2, "intermedio", "avanzato"), sp("grande", 3, "finale", "esperto"), sp("mega-grande", 3, "mega", "esperto")];
const foe = (species: string, moves: string[] = []) => ({ species, draft: { moves } }) as unknown as Foe;
const know = (megas: number[] = [3]) => ({ megas: new Set(megas), species: Object.fromEntries(LINE.map((s) => [s.id, s])), moves: { onda: { id: "onda", type: "acqua", category: "speciale" }, morso: { id: "morso", type: "buio", category: "fisica" }, calma: { id: "calma", type: "normale", category: "supporto" } } as unknown as Record<string, MoveEntry> });

describe("those who come back", () => {
  it("only who has a name is remembered, however it is written", () => {
    expect([named("Orsola"), named("un pescatore"), named("Una barcaiola"), named("L'uomo del molo")]).toEqual([true, false, false, false]);
    const all = { Orsola: { team: [], names: [], fights: 1, lost: 0 } };
    expect([facedAs(all, "orsola"), facedAs(all, "Orsola"), facedAs(all, "Mirta")]).toEqual([undefined, "Orsola", undefined]);
  });
  it("their Pokémon grow as far as the rank allows, and never into a Mega", () => {
    expect([grownUp("piccolo", LINE, "iniziale"), grownUp("piccolo", LINE, "avanzato"), grownUp("piccolo", LINE, "asso"), grownUp("altro", LINE, "asso")]).toEqual(["piccolo", "medio", "grande", "altro"]);
  });
});

describe("the stones of the strongest", () => {
  it("each land has its own way", () => {
    expect(["Alola", "Galar", "Paldea", "Isole di prova"].map(wayOf)).toEqual(["zeta", "max", "tera", "mega"]);
  });
  it("one alone holds it, and goes in last", () => {
    const m = armed([foe("grande"), foe("piccolo")], "mega", know());
    expect(m.foes.map((f) => [f.species, f.held])).toEqual([["piccolo", undefined], ["grande", "megapietra"]]);
    expect(m.gear.mega).toBeTruthy();
    const z = armed([foe("piccolo", ["morso"]), foe("grande", ["calma", "morso", "onda"])], "zeta", know());
    expect([z.foes[1]!.held, z.gear.zeta?.free]).toEqual(["cristallo-z-acqua", true]);
    expect(armed([foe("piccolo")], "max", know())).toEqual({ foes: [foe("piccolo")], gear: { max: {} } });
  });
  it("without a Mega, or a blow for the crystal, they use the other way", () => {
    for (const way of ["mega", "zeta"] as const) expect(armed([foe("piccolo", ["calma"])], way, know([])).foes[0]!.held).toBe("teracristallo");
  });
});

describe("medals and the League", () => {
  it("a medal is given once", () => {
    const o = { cup: "palestra" as const, medal: "Medaglia Scoglio" };
    expect(reward(o, "Orsola", [], START)).toMatchObject({ medal: "Medaglia Scoglio", text: "riceve Medaglia Scoglio: 1 medaglia su 8." });
    expect(reward(o, "Orsola", ["medaglia scoglio"], START).medal).toBeUndefined();
    expect(reward({ cup: "palestra" }, "Orsola", ["a"], START).medal).toBe("Medaglia di Orsola");
  });
  it("round after round, up to the top", () => {
    let c = START;
    const said: string[] = [];
    for (let i = 0; i < 5; i++) { const r = reward({ cup: "torneo" }, "x", [], c); c = r.climb; said.push(r.text); }
    expect(said[0]).toContain("il prossimo è secondo turno");
    expect([c.torneo, said[4]]).toEqual([5, "vince il Torneo della Lega!"]);
    expect(climbText(c)).toBe("Torneo della Lega vinto");
    for (let i = 0; i < 4; i++) c = reward({ cup: "superquattro" }, "x", [], c).climb;
    expect(climbText(c)).toContain("4 su 4");
    expect(climbText(reward({ cup: "campione" }, "x", [], c).climb)).toBe("Campione della Lega");
    expect([climbText(undefined), climbText(START)]).toEqual([null, null]);
    expect(officialText({ cup: "palestra", medal: "Medaglia Scoglio" })).toContain("in palio Medaglia Scoglio");
  });
  it("the Master reads of it only when there is any", () => {
    const none = { gyms: [], trainers: [{ name: "Ada", badges: [], climb: START }], faced: {}, gifts: [] };
    expect(roadText(none)).toEqual([]);
    const gym = (medaglia: string) => ({ luogo: "Porto", capo: "Orsola", tipo: "acqua", medaglia, prova: "Il mulino." });
    const some = roadText({ ...none, gyms: [gym("Uno"), gym("Due"), gym("Tre")], trainers: [{ name: "Ada", badges: ["uno"], climb: START }], faced: { Orsola: { team: [], names: ["Granchione"], fights: 2, lost: 1 } } }).join("\n");
    // Not those already won, and two at a time.
    expect(some).not.toContain(", Uno.");
    expect([some.includes(", Due."), some.includes(", Tre."), some.includes("Torneo della Lega"), some.includes("Orsola: 2 lotte, ne ha perse 1")]).toEqual([true, true, false, true]);
    expect(roadText({ ...none, trainers: [{ name: "Ada", badges: "abcdefgh".split(""), climb: START }] }).join("\n")).toContain("Via Vittoria");
  });
  it("the plan may name a cup, or none", () => {
    const l = (gara: unknown) => parse(PlanSchema, { fatti: ["x"], lotta: { chi: "Ada", avversario: "Orsola", gara } } as never);
    expect(["palestra", "", "coppa"].map((g) => { const r = l(g); return r.ok ? r.value.lotta?.gara : r.error; })).toEqual(["palestra", null, null]);
    expect([typeIn("Acqua"), typeIn("elettro e acciaio"), typeIn("")]).toEqual(["acqua", "elettro", undefined]);
  });
});
