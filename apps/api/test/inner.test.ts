import { describe, expect, it } from "vitest";

import { PlanSchema, freshen } from "../src/games/pokerole/plan";
import { NARRATOR, PLANNER } from "../src/games/pokerole/prompts";
import { fromInside, innerLines, InnerSchema, innerText, settleInner, timelyInner } from "../src/match/inner";
import { narratorPlan, parseTurnPlan } from "../src/match/planner";
import { told } from "../src/match/repeats";
import { beatMissing, woven, type Duty } from "../src/match/threads";
import { MASTER_V4, NARRATOR_TAIL_V1, plannerTail } from "../src/prompts/index";

const coc = (over: object = {}) => {
  const r = parseTurnPlan({ valutazione: { esito: "procedi" }, battute: [{ testo: "La porta cede.", condizione: "sempre" }], stile: {}, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const MEMORY = { chi: "Ada", tipo: "ricordo", cosa: "la prima foto scattata con il nonno, mossa e bellissima" };

describe("what goes on inside the characters", () => {
  it("keeps one thing each and two at most, and drops what is not written well", () => {
    expect(InnerSchema.parse([MEMORY, { chi: "ada", tipo: "impulso", cosa: "salire" }, { chi: "", cosa: "x" }, { chi: "Bruno" }, { chi: "Bruno", tipo: "Sensazioni", cosa: "il fiato corto" }, { chi: "Carla", tipo: "impulso", cosa: "ridere" }]))
      .toEqual([MEMORY, { chi: "Bruno", tipo: "sensazione", cosa: "il fiato corto" }]);
    expect(InnerSchema.parse(undefined)).toEqual([]);
    expect(InnerSchema.parse("niente")).toEqual([]);
  });

  it("reaches who tells, in both games", () => {
    expect(innerLines([MEMORY as never])[0]).toContain("DENTRO Ada, ricordo");
    expect(narratorPlan(coc({ sentire: [MEMORY] }), {})).toContain("mossa e bellissima");
    expect(PlanSchema.parse({ sentire: [MEMORY] }).sentire).toEqual([MEMORY]);
    // A plan kept from before this has nothing of the kind.
    const old = coc();
    delete (old as Partial<typeof old>).sentire;
    expect(narratorPlan(old, {})).toContain("La porta cede");
  });

  it("is not felt twice", () => {
    const plan = PlanSchema.parse({ sentire: [MEMORY] });
    freshen(plan, told(["Ad Ada torna in mente la prima foto scattata con il nonno, mossa e bellissima."]));
    expect(plan.sentire).toEqual([]);
  });

  it("can draw the players on in place of somebody, if it is really there", () => {
    const duty = { thread: { id: "f1" }, beat: { id: "t2", cosa: "Lo straniero chiede la strada" }, push: "draw", due: false } as unknown as Duty;
    const ask = (stimolo: string, sentire: object[]) => { const p = settleInner(PlanSchema.parse({ tappa: { stimolo }, sentire })); return beatMissing(duty, [], p.tappa, [], []); };
    expect(ask("un ricordo", [MEMORY])).toBeNull();
    expect(ask("impulso di Ada", [MEMORY])).toBeNull();
    expect(ask("un ricordo", [])).toContain("serve uno stimolo");
    expect(ask("l'ostessa", [MEMORY])).toContain("serve uno stimolo");
    expect(fromInside("il ricordo")).toBe(true);
    expect(fromInside("Ricordolo")).toBe(false);
  });
});

describe("not at every turn", () => {
  const plan = (stimolo = "") => PlanSchema.parse({ tappa: { stimolo }, sentire: [MEMORY] });
  it("rests two turns after one, unless it is what draws them on", () => {
    expect(timelyInner(plan())).toHaveLength(1);
    expect(timelyInner(plan(), 0)).toEqual([]);
    expect(timelyInner(plan(), 1)).toEqual([]);
    expect(timelyInner(plan(), 2)).toHaveLength(1);
    expect(timelyInner(plan("un ricordo"), 0)).toHaveLength(1);
  });
  it("is counted with the turns of the story", () => {
    const told1 = woven({}, [], [], { inner: "ricordo" });
    expect(told1).toMatchObject({ inside: 0, inner: "ricordo" });
    expect(woven(told1, [], [], { inner: "" }).inside).toBe(1);
    // A step written between two turns is not a turn.
    expect(woven(told1, [], []).inside).toBe(0);
    // Never one so far: nothing to count, and one may come.
    expect(woven({}, [], [], { inner: "" }).inside).toBeUndefined();
  });
  it("asks for a memory every other time", () => {
    expect(innerText()).toContain("un ricordo");
    expect(innerText(1, "ricordo")).toContain("resta vuoto");
    expect(innerText(2, "ricordo")).toContain("una sensazione");
    expect(innerText(5, "impulso")).toContain("un ricordo");
    expect(innerText(5, "impulso", ["Ada: il nonno"])).toContain("RICORDI GIÀ RACCONTATI, che restano veri e non si ripetono: Ada: il nonno.");
    expect(innerText(1, "impulso", ["Ada: il nonno"])).not.toContain("nonno");
  });
});

describe("the rules of the table", () => {
  const all = { "Pokérole, piano": PLANNER.text, "Pokérole, racconto": NARRATOR.text, "Cthulhu, piano": MASTER_V4.text + plannerTail({ combat: "short", chase: "short", magic: false } as never).text, "Cthulhu, racconto": MASTER_V4.text + NARRATOR_TAIL_V1.text };
  it.each(Object.entries(all))("%s: nobody contradicts themselves, and characters may feel", (_, text) => {
    expect(text).toContain("OGNUNO RESTA SE STESSO");
    expect(text).toContain("I PERSONAGGI DEI GIOCATORI SENTONO");
    expect(text).not.toMatch(/niente azioni, parole, pensieri, emozioni/);
    expect(text).not.toContain("undefined");
  });
  it("only who plans is told how to draw them on", () => {
    expect(all["Pokérole, piano"]).toContain("SPINGERLI SI PUÒ, SENZA SMENTIRE NESSUNO");
    for (const k of ["Pokérole, piano", "Cthulhu, piano"] as const) for (const x of ['"atteggiamenti" si scrive prima', '"atteggiamenti":[{"chi"']) expect(all[k]).toContain(x);
    expect(all["Cthulhu, piano"]).toContain("quella la decide la Sanità");
    expect(all["Pokérole, racconto"]).not.toContain("SPINGERLI SI PUÒ");
  });
});
