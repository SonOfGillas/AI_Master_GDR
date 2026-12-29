import { describe, expect, it } from "vitest";

import { onePlace } from "../src/games/pokerole/sides";
import { nextGroups, otherGroupsText, ROW_MOST } from "../src/match/alternate";

describe("a divided party: whose word it is", () => {
  const g = (key: string, time: number, last: number, row = 0) => ({ key, time, last, row });
  it("the one left behind by the hour, then who played longest ago, and never too many turns in a row", () => {
    expect(nextGroups([g("a", 600, 5)])).toEqual(["a"]);
    expect(nextGroups([g("a", 700, 3), g("b", 600, 5, 1)])).toEqual(["b"]);
    // A few minutes are nothing: they take turns.
    expect(nextGroups([g("a", 605, 3), g("b", 600, 5, 1)])).toEqual(["a"]);
    expect(nextGroups([g("a", 600, 5), g("b", 600, 5)])).toEqual(["a", "b"]);
    expect(nextGroups([g("a", 900, 3), g("b", 600, 6, ROW_MOST)])).toEqual(["a"]);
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
