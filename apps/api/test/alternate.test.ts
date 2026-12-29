import { describe, expect, it } from "vitest";

import { onePlace } from "../src/games/pokerole/sides";
import { askedGroup, nextGroup, otherGroupsText, ROW_MOST } from "../src/match/alternate";

describe("a divided party: whose word it is", () => {
  const g = (key: string, time: number, last: number, row = 0) => ({ key, time, last, row });
  it("the one left behind by the hour, then who played longest ago, and never too many turns in a row", () => {
    expect(nextGroup([g("a", 600, 5)])).toBe("a");
    expect(nextGroup([g("a", 700, 3), g("b", 600, 5, 1)])).toBe("b");
    // A few minutes are nothing: they take turns.
    expect(nextGroup([g("a", 605, 3), g("b", 600, 5, 1)])).toBe("a");
    expect(nextGroup([g("a", 600, 5), g("b", 600, 5)])).toBe("a");
    expect(nextGroup([g("a", 900, 3), g("b", 600, 6, ROW_MOST)])).toBe("a");
  });
  it("even in everything, the word is of the ones the Master has just asked", () => {
    expect(nextGroup([g("a", 600, 5), { ...g("b", 600, 5), asked: true }])).toBe("b");
    // Only then: who is behind, or has waited longer, still comes first.
    expect(nextGroup([g("a", 600, 3), { ...g("b", 600, 5), asked: true }])).toBe("a");
    expect(nextGroup([g("a", 600, 5), { ...g("b", 700, 3), asked: true }])).toBe("a");
    const groups = [["Padre Ivo Colli"], ["Ada “La Volpe” Ferri", "BRUNO NERI"]];
    expect(askedGroup({ content: "Colli sale sul tram.\n\nAda è in testa, Bruno le cammina a fianco. Che cosa fate?" }, groups)).toBe(1);
    expect(askedGroup({ content: "Ada saluta.", scene_for: ["Padre Ivo Colli"] }, groups)).toBe(0);
    expect(askedGroup({ content: "Ada guarda Ivo. Che cosa fate?" }, groups)).toBeUndefined();
    expect(askedGroup({ content: "Il vento gira. Che cosa fate?" }, groups)).toBeUndefined();
    expect(askedGroup({ content: "Che cosa fa Neri?" }, [["Carla Neri"], ["Bruno Neri"]])).toBeUndefined();
    expect(askedGroup(undefined, groups)).toBeUndefined();
  });
  it("the scene is in one place, even when the plan writes two", () => {
    expect(onePlace("Faro (Ada) e molo (Bruno)", ["Cima del faro", "Molo di Punta Nera"])).toBe("Cima del faro");
    expect(onePlace("Molo di Punta Nera", ["Cima del faro", "Molo di Punta Nera"])).toBe("Molo di Punta Nera");
    expect(onePlace("Faro, sala bassa", ["Faro"])).toBe("Faro, sala bassa");
  });
  it("tells the planner who is ahead", () => {
    const t = otherGroupsText([{ names: ["Ada Ferri"], place: "faro", ahead: 90, at: "le 11:30" }]);
    expect(t).toContain("90 minuti più avanti");
    expect(t).toContain("fai passare il tempo");
    expect(otherGroupsText([])).toBe("");
  });
});
