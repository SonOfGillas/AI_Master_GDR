import { describe, expect, it } from "vitest";
import { applyItem } from "../src/match/memory";

// Fictional items only (no scenario text in the public repository).
describe("applyItem", () => {
  const op = (azione: "prende" | "perde", oggetto: string, quantita = 1) => ({ azione, oggetto, quantita, note: "" });

  it("adds a new item and stacks the same name", () => {
    let list = applyItem([], op("prende", "Fiammiferi", 2));
    list = applyItem(list, op("prende", "fiammiferi", 1));
    expect(list).toEqual([{ nome: "Fiammiferi", quantita: 3 }]);
  });

  it("drops an item named in shorter words", () => {
    const list = applyItem([{ nome: "Registro del faro (pagine strappate)", quantita: 1 }], op("perde", "registro del faro"));
    expect(list[0]!.quantita).toBe(0);
  });

  it("matches on the main word only when one held item has it", () => {
    const one = applyItem([{ nome: "Lanterna a olio", quantita: 1 }], op("perde", "lanterna del faro"));
    expect(one[0]!.quantita).toBe(0);
    const two = applyItem([{ nome: "Lanterna a olio", quantita: 1 }, { nome: "Lanterna cieca", quantita: 1 }], op("perde", "lanterna del faro"));
    expect(two.map((x) => x.quantita)).toEqual([1, 1]);
  });

  it("losing something never held adds nothing", () => {
    expect(applyItem([{ nome: "Coltello", quantita: 1 }], op("perde", "Pistola"))).toEqual([{ nome: "Coltello", quantita: 1 }]);
  });
});
