import { describe, expect, it } from "vitest";
import { advance, parseTime, sameAge, readClock, renderClock, sayPassed, sayTime, takeTimeLine } from "../src/match/clock";

const t = (o: object) => ({ adesso: "", minuti: null, fino_a: "", ...o });
describe("the story's clock (Riccardo, 23/12/2026)", () => {
  it("reads and says dates and times", () => {
    expect(parseTime("1923-10-13 9:05")).toBe("1923-10-13T09:05");
    for (const x of ["1923-02-30T10:00", "1923-10-13T25:00", "sera", null]) expect(parseTime(x)).toBe("");
    expect(sayTime("1923-10-13T17:45")).toBe("sabato 13 ottobre 1923, ore 17:45");
    expect(sayPassed("1923-10-13T17:45", "1923-10-13T17:45")).toBe("");
    expect(sayPassed("1923-10-13T17:45", "1923-10-13T18:46")).toBe("1 ora e 1 minuto dopo");
    expect(sayPassed("1923-10-13T23:50", "1923-10-14T00:10")).toBe("20 minuti dopo");
    expect(sayPassed("1923-10-13T21:00", "1923-10-14T08:00")).toBe("il giorno dopo");
    expect(readClock({ orologio: "1923-10-13T17:45" })).toEqual({ ora: "1923-10-13T17:45", chi: {} });
  });

  it("adds what the planner says, never goes back, stands still in a fight", () => {
    expect(advance(null, t({ minuti: 10 }), ["Ada"], { usual: 5 })).toBeNull();
    const c = advance(null, t({ adesso: "1923-10-13T17:00", minuti: 10 }), ["Ada", "Bruno"], { usual: 5 })!.clock;
    expect(c.ora).toBe("1923-10-13T17:00");
    expect(advance(c, t({}), ["Ada"], { usual: 5 })!.to).toBe("1923-10-13T17:05");
    expect(advance(c, t({ fino_a: "1923-10-13T21:00", minuti: 3 }), ["Ada"], { usual: 5 })!.to).toBe("1923-10-13T21:00");
    expect(advance(c, t({ fino_a: "1923-10-12T21:00", minuti: 3 }), ["Ada"], { usual: 5 })!.to).toBe("1923-10-13T17:03");
    expect(advance(c, t({ minuti: 30 }), ["Ada"], { usual: 5, frozen: true })!.to).toBe("1923-10-13T17:00");
  });

  it("takes the year of the story when the model writes another", () => {
    expect(sameAge("2023-10-13T21:00", "1923-10-13T20:20")).toBe("1923-10-13T21:00");
    expect(sameAge("2024-01-02T09:00", "1923-12-31T20:20")).toBe("1924-01-02T09:00");
    expect(sameAge("2023-05-13T21:00", "1923-10-13T20:20")).toBe("");
  });

  it("keeps two times for a divided party, and the later one when it meets again", () => {
    let c = advance(null, t({ adesso: "1923-10-13T17:00" }), ["Ada", "Bruno"], { usual: 5 })!.clock;
    c = advance(c, t({ minuti: 60 }), ["Ada"], { usual: 5 })!.clock;
    expect(renderClock(c, ["Bruno"])).toBe("Adesso: sabato 13 ottobre 1923, ore 17:00 (1923-10-13T17:00).\nChi è altrove: Ada: sabato 13 ottobre 1923, ore 18:00 (1923-10-13T18:00).");
    expect(advance(c, t({ minuti: 5 }), ["Ada", "Bruno"], { usual: 5 })!.clock.chi).toEqual({ Ada: "1923-10-13T18:05", Bruno: "1923-10-13T18:05" });
  });

  it("takes the time line out of a text", () => {
    expect(takeTimeLine("Piove.\nORA: 1923-10-13T17:45\nTIRO: Ada | Listen")).toEqual({ text: "Piove.\nTIRO: Ada | Listen", time: "1923-10-13T17:45" });
    expect(takeTimeLine("Ora: silenzio.").text).toBe("Ora: silenzio.");
  });
});
