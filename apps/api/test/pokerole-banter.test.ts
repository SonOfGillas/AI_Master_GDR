import { describe, expect, it } from "vitest";
import { MomentSchema, salient, voicesOf } from "../src/games/pokerole/banter";
import type { Battle, Event } from "../src/games/pokerole/battle";

const b = {
  teams: [{ name: "Ada Ferri" }, { name: "Mirta" }],
  mons: { a: { id: "a", name: "Brumotto", side: 0, team: 0, max: 10 }, w: { id: "w", name: "Granchione", side: 1, team: 1, max: 10 }, h: { id: "h", name: "Ada Ferri", side: 0, team: 0, max: 5, human: true } },
} as unknown as Battle;
const e = (kind: Event["kind"], text: string, more: Partial<Event> = {}): Event => ({ round: 1, kind, text, ...more });

describe("the opponent's voice", () => {
  it("only what is worth a word: a fall, someone new, a blow that hurts a lot", () => {
    expect(salient([
      e("roll", "Brumotto usa Spallata. Precisione: 2 successi su 1.", { mon: "a" }), e("hit", "Spallata: 3 danni.", { mon: "w", n: 3 }), e("hit", "Spallata: 4 danni.", { mon: "w", n: 4 }),
      e("faint", "Granchione è esausto.", { mon: "w" }), e("enter", "Brumotto entra in campo.", { mon: "a" }), e("enter", "Ada scende in campo.", { mon: "h" }), e("faint", "?", { mon: "w", only: 1 }),
    ], b)).toEqual([
      { kind: "hit", text: "Un colpo durissimo, Spallata, su Granchione (suo)." },
      { kind: "faint", text: "Granchione (suo) è a terra e non può più lottare." },
      { kind: "enter", text: "Entra in campo Brumotto (di Ada Ferri)." },
    ]);
  });
  it("one voice each, and never more than two", () => {
    expect([voicesOf("Ivo e Mirta"), voicesOf("Anselmo"), voicesOf("Ivo ed Orsola")]).toEqual([["Ivo", "Mirta"], ["Anselmo"], ["Ivo", "Orsola"]]);
    expect(MomentSchema.parse({ voci: [{ chi: "Ivo" }, { battuta: "a" }, { gesto: "b" }, { battuta: "c" }], scelta: "boh" })).toEqual({ voci: [{ chi: "", battuta: "a", gesto: "" }, { chi: "", battuta: "", gesto: "b" }], scelta: "continua" });
  });
});
