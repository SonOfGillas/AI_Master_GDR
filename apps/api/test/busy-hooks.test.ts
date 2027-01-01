import { describe, expect, it } from "vitest";

import { askText, busyText, LongSchema, readAnswer, sayLong, toAsk } from "../src/match/busy";
import { adrift, afterTurn, decide, hooksForPrep, hooksForTurn, NO_DRIFT, PlotSchema, rescued, RescueSchema, STILL_MOST } from "../src/match/hooks";
import { spokenFor } from "../src/match/onstage";
import { unprompted } from "../src/match/stakes";

// Long activities, lost hooks and why somebody speaks (match/busy.ts, hooks.ts, stakes.ts). All invented.

const who = [{ id: "a", name: "Ada Ferri" }, { id: "b", name: "Bruno Neri" }];
const own = (n: string) => who.find((w) => w.name.startsWith(n))?.id;

describe("what takes long", () => {
  it("only what lasts an hour or more, once, and not when all do the same", () => {
    const plays = LongSchema.parse([{ chi: "Ada", cosa: "riparare la barca.", minuti: "180" }, { chi: "Bruno", cosa: "parlare", minuti: 10 }, "storto"]);
    expect(plays).toHaveLength(1);
    const asks = toAsk(plays, who, own, null, 2);
    expect(asks).toMatchObject([{ id: "a", what: "riparare la barca", minutes: 180, yes: false }]);
    expect(toAsk(plays, who, own, { asks: [{ ...asks[0]!, yes: true }], others: [] }, 2)).toEqual([]);
    const both = LongSchema.parse([{ chi: "Ada", cosa: "dormire", minuti: 480 }, { chi: "Bruno", cosa: "dormire", minuti: 480 }]);
    expect(toAsk(both, who, own, null, 2)).toEqual([]);
    // Alone at the table, one is asked all the same.
    expect(toAsk(plays, who, own, null, 1)).toHaveLength(1);
    expect(LongSchema.parse(undefined)).toEqual([]);
    expect(askText(asks, ["Bruno Neri", "Carla Rossi"], () => "alle 12:20")).toBe("Ada Ferri, riparare la barca: ci vogliono circa 3 ore, fino alle 12:20. Vuoi farlo davvero?\n\nBruno Neri e Carla Rossi: che cosa fate nel frattempo?");
    expect([sayLong(60), sayLong(90), sayLong(2 * 1440)]).toEqual(["circa 1 ora", "circa 1 ora e 30 minuti", "circa 2 giorni"]);
  });
  it("reads a written yes or no, and nothing else", () => {
    expect(["Sì", "ok!", "va bene", "No.", "ci ripenso", "Sì ma prima parlo con lui", "Vado al faro"].map(readAnswer)).toEqual([true, true, true, false, false, null, null]);
  });
  it("tells the planner how much time is left", () => {
    const c = { id: "a", name: "Ada", what: "dormire", where: "", until: 100, fresh: true };
    expect(busyText([c], true, () => "alle 9", (t) => t - 40).join("\n")).toContain("il turno dura 60 minuti");
    expect(busyText([c], false, () => "alle 9", (t) => t - 40).join("\n")).toContain("Se è meno di 60 minuti");
    expect(busyText([], true, () => "", () => 0)).toEqual([]);
  });
});

describe("hooks the players have missed", () => {
  const still = PlotSchema.parse({ passo: "fermo" });
  it("counts the turns without a step, flags what was missed once, and forgets it when caught", () => {
    let d = NO_DRIFT;
    for (let i = 1; i < STILL_MOST; i++) d = afterTurn(d, still, i);
    expect(adrift(d)).toBe(false);
    d = afterTurn(d, still, 9);
    expect(adrift(d)).toBe(true);
    expect(afterTurn(d, PlotSchema.parse({}), 10).still).toBe(0);
    d = afterTurn(NO_DRIFT, PlotSchema.parse({ passo: "fermo", perso: "La barcaiola è partita con la chiave" }), 1);
    d = afterTurn(d, PlotSchema.parse({ passo: "fermo", perso: "La chiave è partita con la barcaiola" }), 2);
    expect(d.hooks).toHaveLength(1);
    expect(adrift(d)).toBe(true);
    d = rescued(d, RescueSchema.parse({ agganci: [{ id: "[a1]", decisione: "recupera", come: "Una lettera" }, 3], evento: "Bussano alla porta" }));
    expect(adrift(d)).toBe(false);
    expect(hooksForTurn(d).join("\n")).toContain("ENTRO 3 TURNI");
    for (let i = 3; i < 5; i++) d = afterTurn(d, still, i);
    expect(hooksForTurn(d).join("\n")).toContain("SUCCEDE IN QUESTO TURNO");
    d = afterTurn(d, PlotSchema.parse({ passo: "avanti", ripreso: "a1" }), 6);
    expect(d).toMatchObject({ still: 0, push: null, hooks: [{ state: "recuperato" }] });
    expect(hooksForTurn(d)).toEqual([]);
  });
  it("the admin's word is not changed by the Master", () => {
    const d = afterTurn(NO_DRIFT, PlotSchema.parse({ perso: "Il guardiano ha chiuso la porta" }), 1);
    const mine = decide(d, "a1", "lascia", "La porta resta chiusa")!;
    expect(decide(d, "a7", "lascia", "")).toBeNull();
    expect(rescued(mine, RescueSchema.parse({ agganci: [{ id: "a1", decisione: "recupera", come: "x" }] })).hooks[0]).toMatchObject({ state: "lascia", how: "La porta resta chiusa" });
    expect(hooksForPrep(mine).join()).toContain("Deciso da chi conduce il tavolo: è perso, così: La porta resta chiusa");
  });
});

describe("why somebody speaks", () => {
  it("nobody secondary starts to talk without a reason", () => {
    const p = { nome: "Il vecchio pescatore", perche: "torna a casa", porta_a: "sa della grotta", spunto: "", stato: "aperto" as const };
    const said = ["Il vecchio pescatore si ferma: «Una volta qui c'era una banda»."];
    expect(unprompted([p], [], said)).toContain("spunto");
    expect(unprompted([{ nome: "Il registro del pescatore", stato: "aperto", tipo: "oggetto" }], [], said)).toBeNull();
    expect(unprompted([{ ...p, spunto: "ha visto Ada al mercato" }], [], said)).toBeNull();
    expect(unprompted([p], [], ["Il vecchio pescatore guarda il muro e tira dritto."])).toBeNull();
  });
});

describe("the players answer for themselves", () => {
  it("a fact does not say what they all reply", () => {
    expect(spokenFor(["Elio chiede se ci sono mai stati, e quando tutti dicono di no tira un sospiro."])).toContain("al posto dei giocatori");
    for (const fine of ["Al mercato tutti dicono che il faro è spento.", "Elio dice: «Tutti rispondono di no».", "Elio aspetta la risposta di tutti."]) expect(spokenFor([fine])).toBeNull();
  });
});
