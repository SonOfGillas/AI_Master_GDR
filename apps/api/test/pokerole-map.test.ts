import { describe, expect, it } from "vitest";

import { chart, findArea, firstMap, joined, mapText, NO_MAP, toldOf, wayIn, type Step } from "../src/games/pokerole/map";

// The map (docs/PIANO_POKEROLE.md, 15). Every place here is invented.

const step = (over: Partial<Step> = {}): Step => ({ area: "", place: "", habitat: null, center: false, shop: false, gym: false, day: 1, named: [], told: "", before: [], people: [], wild: [], ...over });
const near = (nome: string, da = "", direzione = "", ambiente: Step["named"][number]["ambiente"] = null) => ({ nome, da, direzione, ambiente });
const start = chart(NO_MAP, step({ area: "Porto Brezza", place: "Molo di Porto Brezza", habitat: "citta", center: true }));

describe("the map", () => {
  it("begins where the story begins, with the place inside the area", () => {
    expect(start.areas).toEqual([{ id: 1, name: "Porto Brezza", habitat: "citta", x: 0, y: 0, seen: true, day: 1, center: true, spots: ["Molo di Porto Brezza"], people: [], wild: [] }]);
    expect(start.here).toBe(1);
  });

  it("puts a new area where the Master says, joined to the one it comes from, and never moves it", () => {
    const m = chart(start, step({ area: "Bosco Fioco", place: "Radura", habitat: "foresta", day: 2, named: [near("Bosco Fioco", "Porto Brezza", "nord")], wild: ["Brumotto"] }));
    expect(findArea(m, "bosco fioco")).toMatchObject({ x: 0, y: -1, seen: true, day: 2, habitat: "foresta", spots: ["Radura"], wild: ["Brumotto"] });
    expect(m.links).toEqual([[1, 2]]);
    const again = chart(m, step({ area: "Porto Brezza", place: "Porto Brezza", named: [near("Bosco Fioco", "Porto Brezza", "sud")] }));
    expect(again.here).toBe(1);
    expect(again.areas.map((a) => [a.x, a.y])).toEqual([[0, 0], [0, -1]]);
    expect(again.links).toEqual([[1, 2]]);
  });

  it("two areas never share a spot, and nobody goes the wrong way", () => {
    let m = start;
    for (const n of ["Via Uno", "Via Due", "Via Tre", "Via Quattro"]) m = chart(m, step({ place: "Molo", told: n, named: [near(n, "Porto Brezza", "a est")] }));
    expect(new Set(m.areas.map((a) => `${a.x},${a.y}`)).size).toBe(5);
    expect(m.areas.slice(1).every((a) => a.x > 0)).toBe(true);
  });

  it("an area that nobody has named to the players stays out", () => {
    const named = [near("Grotta Cupa", "Porto Brezza", "ovest", "grotta"), near("Rocca Muta", "Grotta Cupa", "ovest")];
    const m = chart(start, step({ place: "Molo di Porto Brezza", told: "«Dentro la Grotta Cupa non ci va nessuno.»", named }));
    expect(m.areas.map((a) => [a.name, a.seen])).toEqual([["Porto Brezza", true], ["Grotta Cupa", false]]);
    expect(findArea(m, "Grotta Cupa")).toMatchObject({ x: -1, y: 0, habitat: "grotta" });
    expect(mapText(m, []).join("\n")).toContain("- Grotta Cupa, a ovest, collegata a Porto Brezza (solo sentita nominare)");
  });

  it("without the area it stays where it is, unless the place says another one", () => {
    const m = chart(start, step({ told: "Bosco Fioco", named: [near("Bosco Fioco", "Porto Brezza", "nord")], place: "Cucina di Orsola" }));
    expect(m.here).toBe(1);
    expect(m.areas[0]!.spots).toEqual(["Molo di Porto Brezza", "Cucina di Orsola"]);
    expect(chart(m, step({ place: "Radura, Bosco Fioco" })).here).toBe(2);
    // A gym or a Center is inside its town; another road is another area.
    expect(chart(m, step({ area: "Palestra di Porto Brezza", place: "Palestra" })).areas).toHaveLength(2);
    expect(findArea(chart(start, step({ area: "Percorso 1", place: "Percorso 1" })), "Percorso 10")).toBeUndefined();
  });

  it("who goes from one area to another opens a way, once", () => {
    let m = chart(start, step({ told: "Rocca Persa Via Uno", place: "Molo", named: [near("Rocca Persa", "Porto Brezza", "sud"), near("Via Uno", "Rocca Persa", "sud")] }));
    expect(joined(m, 1, 3)).toBe(true);
    m = chart(m, step({ area: "Via Uno", place: "Via Uno" }));
    expect(m.links).toEqual([[1, 2], [2, 3]]);
  });

  it("a story of before the map: where one is, then the places already visited", () => {
    expect(firstMap("Sala grande, Porto Brezza", "citta", 3).areas).toMatchObject([{ name: "Porto Brezza", spots: ["Sala grande"], seen: true }]);
    const before = ["Molo di Porto Brezza", "Radura del Bosco Fioco"];
    expect(mapText(NO_MAP, before).join(" ")).toContain("Radura del Bosco Fioco");
    const m = chart(NO_MAP, step({ area: "Porto Brezza", place: "Molo", before, named: [near("Porto Brezza"), near("Bosco Fioco", "Porto Brezza", "nord", "foresta"), near("Covo", "Porto Brezza", "sud")] }));
    expect(m.areas.map((a) => [a.name, a.seen])).toEqual([["Porto Brezza", true], ["Bosco Fioco", true]]);
  });

  it("between two towns there is a road, seen by who walks it; a wood nearby has none", () => {
    let m = chart(start, step({ place: "Molo", told: "Borgo Lume, Bosco Fioco e Rifugio Alto", named: [near("Borgo Lume", "Porto Brezza", "est", "citta"), near("Bosco Fioco", "Porto Brezza", "nord", "foresta"), { ...near("Rifugio Alto", "Porto Brezza", "sud", "montagna"), strada: "Sentiero dei Pini" }] }));
    expect(m.areas.map((a) => [a.name, a.x, a.y, !!a.road])).toEqual([["Porto Brezza", 0, 0, false], ["Percorso 1", 1, 0, true], ["Borgo Lume", 2, 0, false], ["Bosco Fioco", 0, -1, false], ["Sentiero dei Pini", 0, 1, true], ["Rifugio Alto", 0, 2, false]]);
    m = chart(m, step({ area: "Borgo Lume", place: "Piazza", day: 4 }));
    expect(findArea(m, "Percorso 1")).toMatchObject({ seen: true, day: 4 });
    expect(findArea(m, "Sentiero dei Pini")!.seen).toBe(false);
    m = chart(m, step({ place: "Piazza", told: "Città Vela", named: [{ ...near("Città Vela", "Borgo Lume", "est", "citta"), strada: "Percorso 1" }] }));
    // A name already used is that road: it is not made twice.
    expect(m.areas.filter((a) => a.name === "Percorso 1")).toHaveLength(1);
  });

  it("to an island one always goes by a road, over the sea", () => {
    const m = chart(start, step({ place: "Molo", told: "Isola Persa", named: [near("Isola Persa", "Porto Brezza", "sud")] }));
    expect(m.areas.map((a) => [a.name, a.y, a.habitat])).toEqual([["Porto Brezza", 0, "citta"], ["Percorso 1", 1, "acqua"], ["Isola Persa", 2, "pianura"]]);
  });

  it("reads directions and names with patience", () => {
    expect([wayIn("Nord-Est"), wayIn("a sud"), wayIn("sud ovest"), wayIn("lì vicino")]).toEqual(["nordest", "sud", "sudovest", null]);
    expect([toldOf("Bosco Fioco", "Si entra nel bosco Fioco."), toldOf("Bosco Fioco", "Si entra nel bosco."), toldOf("Grotta della Scogliera", "Le grotte sono sotto la scogliera."), toldOf("Percorso 1", "Il percorso 12 è chiuso.")]).toEqual([true, false, true, false]);
  });
});
