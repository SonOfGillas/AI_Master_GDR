import { describe, expect, it } from "vitest";
import { narratorPlan, parseTurnPlan } from "../src/match/planner";
import { holdAll, noOdds, onlyTry, safePurpose, withholdSpoilers } from "../src/match/spoilers";
import { parseRollRequests } from "../src/match/turn";

const known = "Ada: Mi incuriosisce il guardiano, tiene sempre la mano in tasca. Voglio capire se c'è qualcosa.";

describe("no spoilers before the dice", () => {
  it("a discovery purpose never states or names the finding", () => {
    expect(safePurpose("per notare che al guardiano mancano due dita")).toBe("per notare qualcosa");
    expect(safePurpose("per notare le dita mozzate del guardiano", known)).toBe("per notare qualcosa");
    expect(safePurpose("per notare chi vi osserva dalla scogliera", known)).toBe("per notare qualcosa");
    expect(safePurpose("per osservare meglio il guardiano", known)).toBe("per osservare meglio il guardiano");
    expect(safePurpose("per capire se il guardiano mente", known)).toBe("per capire se il guardiano mente");
    expect(safePurpose("per convincere il guardiano che siete medici", known)).toBe("per convincere il guardiano che siete medici");
  });

  it("the button of the single call is checked too", () => {
    const r = parseRollRequests("La porta cigola.\nTIRO: Ada Ferri | Spot Hidden # per notare che il guardiano ha una pistola", [{ id: "a", name: "Ada Ferri" }]);
    expect(r.requests[0]!.purpose).toBe("per notare qualcosa");
  });

  it("the finding reaches neither the button nor the narrator", () => {
    const parsed = parseTurnPlan({
      valutazione: { esito: "procedi" }, intento_scena: "Ada nota le dita mozzate",
      richieste_tiro: [{ chi: "Ada Ferri", prova: "Spot Hidden", scopo: "per notare che al guardiano mancano due dita", scoperta: "due dita mozzate, una cicatrice recente" }],
      dettagli: ["La mano ha due dita mozzate e una cicatrice.", "Il vento fischia sotto la porta."],
      battute: [{ testo: "Il guardiano versa il tè.", condizione: "sempre" }, { testo: "Ada vede le dita mozzate.", condizione: "sempre" }],
      rivela: ["Al guardiano mancano due dita."], stile: {},
    });
    if (!parsed.ok) throw new Error(parsed.error);
    const plan = parsed.value;
    const held = withholdSpoilers(plan, known);
    const text = narratorPlan(plan, {});
    expect(plan.richieste_tiro[0]!.scopo).toBe("per notare qualcosa");
    expect(text).not.toMatch(/dita|mozz|cicatrice/i);
    expect(text).toContain("Il vento fischia");
    expect(text).toContain("Il guardiano versa il tè.");
    expect(held).toHaveLength(3);
  });

  const sneak = (over = {}) => {
    const r = parseTurnPlan({
      valutazione: { esito: "procedi" }, attendi_tiri: true,
      richieste_tiro: [{ chi: "Ada Ferri", prova: "Stealth", scopo: "per salire senza farsi sentire", se_riesce: "Ada arriva alla lanterna inosservata", se_fallisce: "Un gradino cede e la custode la scopre con la lampada in mano" }],
      battute: [{ testo: "«Chi c'è?» La custode alza la lampada verso il gradino rotto." }, { testo: "Fuori il mare batte sugli scogli." }],
      iniziative: [{ chi: "Orsola", fa: "Scopre Ada sul gradino e la afferra", cosa_cambia: "la custode la tiene per un braccio" }], ...over,
    });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  it("nobody reacts to a play that still waits for its roll", () => {
    const plan = sneak();
    withholdSpoilers(plan, "Ada: salgo piano la scala");
    expect(plan.battute.map((b) => b.testo)).toEqual(["Fuori il mare batte sugli scogli."]);
    expect(plan.iniziative).toEqual([]);
  });
  it("everything waits: nothing is told, unless somebody else played or the scene moves", () => {
    const all = sneak();
    expect(holdAll(all, ["Ada Ferri"])).toBe(true);
    expect(all.iniziative).toEqual([]);
    expect(holdAll(sneak(), ["Ada Ferri", "Bruno Neri"])).toBe(false);
    expect(holdAll(sneak({ attendi_tiri: false }), ["Ada Ferri"])).toBe(false);
    expect(holdAll(sneak({ cambio_scena: { serve: true, verso: "s2" } }), ["Ada Ferri"])).toBe(false);
  });
});

describe("what comes of a roll is known only from its result (Riccardo, 29/12/2026)", () => {
  it("the purpose says what is tried, not what follows", () => {
    expect(onlyTry("per aprire la porta, altrimenti il custode si sveglia")).toBe("per aprire la porta");
    expect(onlyTry("per saltare il fosso (se fallisce cade in acqua)")).toBe("per saltare il fosso");
    expect(onlyTry("per tenere la corda, rischiando di cadere")).toBe("per tenere la corda");
    expect(onlyTry("per convincere Dario a parlare")).toBe("per convincere Dario a parlare");
    expect(onlyTry("per capire se riesce a camminare")).toBe("per capire se riesce a camminare");
    expect(safePurpose("per passare piano, sennò lo sentono", "piano")).toBe("per passare piano");
  });
  it("nor does the narration that asks for it; what people say is theirs", () => {
    expect(noOdds("Ada si china sulla serratura. Se fallisci, il custode ti sentirà. Il corridoio è vuoto.")).toBe("Ada si china sulla serratura. Il corridoio è vuoto.");
    expect(noOdds("Ada tende l'orecchio.\n\nSe il tiro riesce, saprai chi c'è di là.")).toBe("Ada tende l'orecchio.");
    expect(noOdds("«Se fallisci, ti lascio qui», dice Dario.")).toBe("«Se fallisci, ti lascio qui», dice Dario.");
    expect(noOdds("Se il vento cala, la barca parte. Non sai se riesci a tenerla.")).toBe("Se il vento cala, la barca parte. Non sai se riesci a tenerla.");
    expect(noOdds("Se va male, cadi.")).toBe("Serve un tiro.");
  });
});
