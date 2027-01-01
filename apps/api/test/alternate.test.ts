import { describe, expect, it } from "vitest";

import { onePlace } from "../src/games/pokerole/sides";
import { askedGroup, cutText, cutTo, handOver, leftAt, nextGroup, otherGroupsText, ROW_GOOD, ROW_MOST, wordOf, type Apart } from "../src/match/alternate";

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
  it("the word follows what the Master wrote: with those he was speaking to, or where he cut to", () => {
    const groups = [["Ada Ferri"], ["Bruno Neri"]];
    // Ahead in time, and with several turns in a row: he has just asked Ada something, so it is hers.
    expect(wordOf({ content: "La porta cede. Che cosa fai?", scene_for: ["Ada Ferri"] }, groups)).toBe(0);
    expect(wordOf({ content: "La porta cede.\n\nAl porto Bruno aspetta. Che cosa fai?", scene_for: ["Ada Ferri"], next_for: ["Bruno Neri"] }, groups)).toBe(1);
    // They were together then, and have parted since: it is up to what it says.
    expect(wordOf({ content: "Ada sale.\n\nBruno, entri?", scene_for: ["Ada Ferri", "Bruno Neri"] }, groups)).toBe(1);
    expect(wordOf({ content: "Che cosa fate?", scene_for: ["Ada Ferri", "Bruno Neri"] }, groups)).toBeUndefined();
    expect(wordOf(undefined, groups)).toBeUndefined();
  });
  const bruno: Apart = { names: ["Bruno Neri"], place: "Porto", ahead: 0, at: "le 11:30", waits: 2, left: "Il pescatore gli porge la corda." }, carla: Apart = { names: ["Carla Rossi"], place: "Osteria", ahead: -20, at: "le 11:10", waits: 4 };
  const cut = { a: "Bruno", sospeso: "la lampada si spegne", ripresa: "Al porto Bruno ha la corda in mano. Che cosa fa?" };
  it("the cut is the Master's, except when the scene has just come back, when it cannot end here, or when it has gone on too long", () => {
    const o = { row: 2, open: false, idle: false };
    expect(cutTo(cut, [carla, bruno], o)).toBe(bruno);
    expect(cutTo(null, [carla, bruno], o)).toBeUndefined();
    expect(cutTo({ ...cut, a: "Elio" }, [bruno], o)).toBeUndefined();
    expect(cutTo(cut, [bruno], { ...o, row: 1 })).toBeUndefined();
    // Dice, a fight, a question: only they can end it.
    expect(cutTo(cut, [bruno], { ...o, row: 9, open: true })).toBeUndefined();
    // Too long, or nobody here has anything to do: to those who have waited longest.
    expect(cutTo(null, [bruno, carla], { ...o, row: ROW_MOST })).toBe(carla);
    expect(cutTo(null, [bruno], { ...o, row: 1, idle: true })).toBe(bruno);
    expect(cutTo(null, [{ ...carla, busy: "dormire" }, bruno], { ...o, row: ROW_MOST })).toBe(bruno);
    expect(cutTo(cut, [], o)).toBeUndefined();
  });
  it("the message says where the scene goes: no question here, one there", () => {
    const t = cutText(cut, bruno, ["Ada Ferri"]);
    expect(t).toContain("la scena di Ada Ferri resta in sospeso");
    expect(t).toContain("la lampada si spegne");
    expect(t).toContain("ULTIMO CAPOVERSO");
    expect(cutText(null, bruno, ["Ada Ferri"])).toContain("Li avevamo lasciati così: «Il pescatore gli porge la corda.»");
    const good = "La lampada si spegne.\n\nAl porto Bruno ha la corda in mano. Che cosa fa?";
    expect(handOver(good, bruno)).toBe(good);
    // It asked the ones whose scene stops here, and forgot the others.
    expect(handOver("La lampada si spegne. Ada, che cosa fai?", bruno, cut.ripresa)).toBe("La lampada si spegne.\n\nAl porto Bruno ha la corda in mano. Che cosa fa?");
    expect(handOver("La lampada si spegne.\n\nChe cosa fa Ada?", bruno)).toBe("La lampada si spegne.\n\nIntanto torniamo da Bruno Neri (Porto). Che cosa fa Bruno Neri?");
    // What somebody says in the story stays.
    expect(handOver("«Chi è là?»\n\nAl porto Bruno aspetta.", bruno)).toBe("«Chi è là?»\n\nAl porto Bruno aspetta. Che cosa fa Bruno Neri?");
    // Where Ada was left, in the message that went on to Bruno.
    expect(leftAt({ content: good, scene_for: ["Ada Ferri"], next_for: ["Bruno Neri"] }, ["Ada Ferri"])).toBe("La lampada si spegne.");
    expect(leftAt({ content: good }, ["Ada Ferri"])).toContain("la corda in mano");
  });
  it("tells the planner who is ahead", () => {
    const t = otherGroupsText([{ names: ["Ada Ferri"], place: "faro", ahead: 90, at: "le 11:30" }]);
    expect(t).toContain("90 minuti più avanti");
    expect(t).toContain("fai passare il tempo");
    const at = (row: number) => otherGroupsText([bruno], row);
    expect(at(1)).toContain("si resta qui");
    expect(at(1)).toContain("aspettano da 2 turni. Lasciati qui: «Il pescatore gli porge la corda.»");
    expect(at(2)).not.toContain("turno di fila");
    expect(at(ROW_GOOD)).toContain("quando c'è stacca");
    expect(at(ROW_MOST)).toContain("e STACCA");
    expect(otherGroupsText([])).toBe("");
  });
});
