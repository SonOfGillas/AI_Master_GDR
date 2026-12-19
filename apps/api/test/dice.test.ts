import { describe, expect, it } from "vitest";

import { compareOpposed, d100Check, levelOf, parseSanLoss } from "../src/dice/d100";
import { DiceError, isDiceExpression, parseDice, rollDice } from "../src/dice/expr";
import { cryptoRng, scriptedRng, seededRng } from "../src/dice/rng";

const sheet: Record<string, number> = { "abilita.furtivita": 5, "caratteristiche.str": 90 };
const resolve = (ref: string) => sheet[ref];

describe("dice expressions (10.4)", () => {
  it("rolls NdM plus modifiers and shows every die", () => {
    const r = rollDice("2d6 + 3 - 1", scriptedRng([4, 5]));
    expect(r.total).toBe(11);
    expect(r.resolved).toBe("2d6 (4, 5) + 3 - 1");
  });

  it("keeps the highest or lowest dice", () => {
    expect(rollDice("2d20kh1", scriptedRng([7, 15])).total).toBe(15);
    expect(rollDice("2d20kl1", scriptedRng([7, 15])).total).toBe(7);
    expect(rollDice("2d20kh1", scriptedRng([7, 15])).resolved).toBe("2d20kh1 (7, 15 → 15)");
  });

  it("resolves @references from the sheet", () => {
    const r = rollDice("1d20 + @abilita.furtivita", scriptedRng([12]), resolve);
    expect(r.total).toBe(17);
    expect(r.resolved).toBe("1d20 (12) + 5");
  });

  it("refuses an unknown @reference before rolling anything", () => {
    let rolled = 0;
    const rng = { die: () => (rolled++, 1) };
    expect(() => rollDice("1d20 + @abilita.volare", rng, resolve)).toThrow(DiceError);
    expect(() => rollDice("1d20 + @abilita.volare", rng, resolve)).toThrow("Riferimento inesistente: @abilita.volare");
    expect(rolled).toBe(0);
  });

  it("counts successes only when the game allows it", () => {
    expect(() => parseDice("5d10>=7")).toThrow("conteggio dei successi");
    const r = rollDice("5d10>=7", scriptedRng([7, 2, 10, 6, 9]), undefined, { allowSuccessCount: true });
    expect(r.total).toBe(3);
  });

  it("accepts d% and leading minus, refuses garbage and absurd sizes", () => {
    expect(rollDice("d%", scriptedRng([42])).total).toBe(42);
    expect(rollDice("-1d8", scriptedRng([3])).total).toBe(-3);
    expect(isDiceExpression("Stealth")).toBe(false);
    expect(isDiceExpression("1d6 2")).toBe(false);
    expect(() => parseDice("1000d6")).toThrow(DiceError);
    expect(() => parseDice("3d6kh4")).toThrow(DiceError);
  });

  it("is reproducible with a seed and uniform with crypto", () => {
    const a = rollDice("10d20", seededRng(42)).dice[0]!.rolls;
    const b = rollDice("10d20", seededRng(42)).dice[0]!.rolls;
    expect(a).toEqual(b);
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[cryptoRng.die(6) - 1]++;
    for (const c of counts) expect(c).toBeGreaterThan(850);
  });
});

describe("d100 checks (16.5)", () => {
  it("assigns levels of success", () => {
    expect(levelOf(1, 30)).toBe("critical");
    expect(levelOf(6, 30)).toBe("extreme");
    expect(levelOf(15, 30)).toBe("hard");
    expect(levelOf(30, 30)).toBe("regular");
    expect(levelOf(31, 30)).toBe("failure");
    expect(levelOf(96, 30)).toBe("fumble");
    expect(levelOf(96, 60)).toBe("failure");
    expect(levelOf(100, 60)).toBe("fumble");
  });

  it("compares against the difficulty", () => {
    // units 3, tens 2 → 23 against Stealth 30: regular, not hard.
    const r = d100Check(scriptedRng([4, 3]), 30, { difficulty: "hard" });
    expect(r.roll).toBe(23);
    expect(r.level).toBe("regular");
    expect(r.success).toBe(false);
    expect(d100Check(scriptedRng([4, 3]), 30).success).toBe(true);
  });

  it("keeps the better tens with a bonus die and the worse with a penalty die", () => {
    // units 5; tens 7 and 1 → 75 or 15.
    expect(d100Check(scriptedRng([6, 8, 2]), 50, { bonus: 1 }).roll).toBe(15);
    expect(d100Check(scriptedRng([6, 8, 2]), 50, { penalty: 1 }).roll).toBe(75);
    // A bonus and a penalty cancel out: one tens die only.
    expect(d100Check(scriptedRng([6, 8]), 50, { bonus: 1, penalty: 1 }).tens).toHaveLength(1);
  });

  it("reads 00 + 0 as 100", () => {
    expect(d100Check(scriptedRng([1, 1]), 99).roll).toBe(100);
  });

  it("compares opposed checks by level, then by value", () => {
    const hard = d100Check(scriptedRng([1, 2]), 40); // 10 vs 40 → hard
    const reg = d100Check(scriptedRng([1, 4]), 60); // 30 vs 60 → hard as well
    expect(compareOpposed(hard, reg)).toBe(-1);
  });

  it("parses SAN loss a/b", () => {
    expect(parseSanLoss("1/1D6")).toEqual({ success: "1", failure: "1D6" });
    expect(() => parseSanLoss("1D6")).toThrow(DiceError);
  });
});
