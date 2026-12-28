import { describe, expect, it } from "vitest";

import { addForgotten, ladderText, ownerOf, shareOut, untold } from "../src/match/ladder";

// Several players in one turn (docs/PIANO_POKEROLE.md, chapter 25).
describe("the ladder of a turn", () => {
  it("knows who is meant, even with the same surname", () => {
    const two = ["Ada Ferri", "Bruno Ferri", "Dr. Carla Rossi"];
    expect(["ADA FERRI", "Bruno", "Carla", "Ferri", "Mirta"].map((n) => ownerOf(n, two))).toEqual(["Ada Ferri", "Bruno Ferri", "Dr. Carla Rossi", undefined, undefined]);
  });
  it("puts the plays in order, the ones of the same step together; alone there is none", () => {
    const a = { chi: "Ada", cosa_cambia: "la porta cede", quando: 3 };
    expect(ladderText([a])).toBe("");
    expect(ladderText([a, { ...a, cosa_cambia: "il lume cade" }])).toBe("");
    expect(ladderText([a, { chi: "Bruno", cosa_cambia: "il cane tace.", quando: 1 }, { chi: "Carla", cosa_cambia: "entra il vento", quando: 3 }])).toBe("1. Bruno: il cane tace.\n2. INSIEME: Ada: la porta cede; Carla: entra il vento.");
  });
  it("finds who has been forgotten and adds what the plan had", () => {
    const names = ["Ada Ferri", "Bruno Ferri"];
    expect(untold("Ada apre la porta.", ["Ada Ferri"])).toEqual([]);
    expect(untold("Tu apri la porta.", ["Ada Ferri"])).toEqual([]);
    expect(untold("Ada Ferri apre la porta.", names)).toEqual(["Bruno Ferri"]);
    expect(addForgotten("Ada apre.\n\nChe fate?", names, [{ chi: "Bruno Ferri", cosa_cambia: "Bruno trova una corda" }])).toBe("Ada apre.\n\nBruno trova una corda.\n\nChe fate?");
  });
  it("long plays are shortened, none is dropped", () => {
    const out = shareOut(["a".repeat(900), "b".repeat(50), "c".repeat(900)], 450);
    expect(out.map((x) => x.length)).toEqual([200, 50, 200]);
    expect(shareOut(["corta", "corta"], 450)).toEqual(["corta", "corta"]);
  });
});
