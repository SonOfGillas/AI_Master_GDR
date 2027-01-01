import { describe, expect, it } from "vitest";

import { parseTurnPlan, type TurnPlan } from "../src/match/planner";
import { cutRepeats, dropRepeats, isRepeat, nothingNew, repeatedIn, sceneRhythm, told, wornPhrases, wornText, wornWords } from "../src/match/repeats";
import { withholdSpoilers } from "../src/match/spoilers";

// Riccardo, 23/12/2026: nothing is said twice, and every play changes the scene. The lighthouse is invented.
const before = [
  "Il guardiano posa la lanterna e guarda Ada senza sorridere. «Il faro resta chiuso fino a domani. Tornate con un permesso.» Il vento fa sbattere la persiana rotta.",
];
const past = told(before);
const plan = (over: object): TurnPlan => {
  const r = parseTurnPlan({ valutazione: { esito: "procedi" }, battute: [{ testo: "Il guardiano apre un cassetto.", condizione: "sempre" }], stile: {}, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("what the players have already read", () => {
  it("knows a sentence said again, whole or almost, or two joined; not a new one", () => {
    expect(isRepeat("Il vento fa sbattere ancora la persiana rotta.", past)).toBe(true);
    expect(isRepeat("Il guardiano guarda Ada senza sorridere, posa la lanterna, e il vento fa sbattere la persiana rotta.", past)).toBe(true);
    expect(isRepeat("Il guardiano prende una chiave dalla lanterna.", past)).toBe(false);
    expect(isRepeat("Vento.", past)).toBe(false);
  });

  it("cuts the repeats and keeps the quotes balanced", () => {
    const r = cutRepeats("Ada insiste. «Il faro resta chiuso fino a domani. Ma vostro padre veniva qui ogni notte.» Il vento fa sbattere la persiana rotta.", past);
    expect(r.text).toBe("Ada insiste. «Ma vostro padre veniva qui ogni notte.»");
    expect(r.cut).toHaveLength(2);
    // Nothing would be left: the text stays.
    const wind = "Il vento fa sbattere la persiana rotta.";
    expect(cutRepeats(wind, past)).toEqual({ text: wind, cut: [] });
    expect(repeatedIn(before[0]!, past).share).toBeGreaterThan(0.8);
  });

  it("keeps who acts and who is about to speak", () => {
    const t = "Il guardiano posa la lanterna e guarda Ada senza sorridere. Poi tira fuori una pistola.";
    expect(cutRepeats(t, past).text).toBe(t);
    const said = "Ada aspetta. Il guardiano posa la lanterna e guarda Ada senza sorridere. «Avete visto mio fratello?»";
    expect(cutRepeats(said, past).text).toBe(said);
  });

  it("a sentence that leans on a cut one goes with it", () => {
    expect(cutRepeats("Ada bussa piano. «Tornate domani, il faro resta chiuso. Altrimenti niente.»", told(["«Tornate domani, il faro resta chiuso.»"])).text).toBe("Ada bussa piano.");
  });

  it("finds the motifs that keep coming back, but not what the players talk about", () => {
    const m = ["Il timbro batte.", "Batte il timbro sul registro.", "Il timbro cade sul registro.", "Registro e timbro."];
    expect(wornWords(m, "")).toEqual(["timbro", "registro"]);
    expect(wornWords(m, "Ada: leggo il registro")).toEqual(["timbro"]);
    // Names are free, whoever they belong to: without them the teller writes "the bird", "the woman".
    const named = ["Poi Brumotto dorme vicino al timbro.", "Sul molo Brumotto guarda il timbro.", "Il timbro cade, e Brumotto si sveglia."];
    expect(wornWords(named, "")).toEqual(["timbro"]);
  });

  it("finds the phrases that come back, the latest first, and never a name alone", () => {
    const m = [
      "Il canto si sente dove finisce e dove ricomincia. Mirta tace.",
      "Mirta si passa il fazzoletto sulla fronte. La porta è chiusa.",
      "Prima i dadi, poi il racconto. Si passa il fazzoletto sulla guancia.",
      "Ormai si sente dove finisce e dove ricomincia, e cresce. Mirta si passa il fazzoletto sulla fronte.",
    ];
    expect(wornPhrases(m, "Mirta")).toEqual(["mirta si passa il fazzoletto sulla fronte", "si sente dove finisce e dove ricomincia"]);
    expect(wornPhrases(m.slice(0, 2), "Mirta")).toEqual([]);
    expect(wornPhrases(["Ada Ferri e Bruno Neri escono.", "Ada Ferri e Bruno Neri tornano."], "Ada Ferri Bruno Neri")).toEqual([]);
    expect(wornText(["timbro"], ["la porta è ancora chiusa"])).toBe("timbro, «la porta è ancora chiusa»");
  });

  it("old details and beats leave the plan, new ones stay", () => {
    const p = plan({
      dettagli: ["La persiana rotta che sbatte al vento", "Una macchia di olio fresco sul gradino"],
      battute: [{ testo: "«Il faro resta chiuso fino a domani.»", condizione: "sempre" }, { testo: "Il guardiano lascia cadere un mazzo di chiavi.", condizione: "sempre" }],
    });
    expect(dropRepeats(p, past, [])).toHaveLength(2);
    expect(p.dettagli).toEqual(["Una macchia di olio fresco sul gradino"]);
    expect(p.battute).toHaveLength(1);
  });
});

describe("every play changes the scene", () => {
  const ada = ["Ada Ferri"];
  it("asks for what each player who acted changes, unless a roll is still to come", () => {
    expect(nothingNew(plan({}), past, false, ada)).toContain("manca Ada Ferri");
    expect(nothingNew(plan({ giocate: [{ chi: "Ada", cosa_cambia: "Il guardiano ripete che è chiuso" }] }), past, false, ada)).toContain("lascia la scena com'era");
    expect(nothingNew(plan({ giocate: [{ chi: "Ada", cosa_cambia: "Il faro resta chiuso fino a domani, con un permesso" }] }), past, false, ada)).toContain("lascia la scena com'era");
    expect(nothingNew(plan({ giocate: [{ chi: "Ada", cosa_cambia: "Il guardiano ammette di aver visto una barca nella nebbia" }] }), past, false, ada)).toBeNull();
    expect(nothingNew(plan({ richieste_tiro: [{ chi: "Ada Ferri", prova: "Persuade" }] }), past, false, ada)).toBeNull();
    expect(nothingNew(plan({ valutazione: { esito: "rifiuta" } }), past, false, ada)).toBeNull();
  });

  it("a roll never leaves things as they were", () => {
    const rolled = (cosa_cambia: string) => nothingNew(plan({ esiti_tiri: [{ chi: "Ada", esito: "successo", cosa_cambia }] }), past, true, []);
    expect(nothingNew(plan({}), past, true, [])).toContain("esiti_tiri");
    expect(rolled("Il guardiano risponde e non aggiunge altro")).toContain("i giocatori lo sanno già");
    expect(rolled("Il guardiano le consegna la chiave della cisterna")).toBeNull();
  });

  it("the answer a roll is after is not given before it, even with words already heard", () => {
    const p = plan({
      richieste_tiro: [{ chi: "Ada", prova: "Persuade", scopo: "per farsi dire chi accende la lanterna", scoperta: "Il guardiano ammette che la lanterna la accende suo fratello ogni notte" }],
      battute: [{ testo: "«La lanterna la accende mio fratello, ogni notte» dice il guardiano.", condizione: "sempre" }, { testo: "Fuori passa un carro.", condizione: "sempre" }],
    });
    withholdSpoilers(p, "Il guardiano parla del fratello, della lanterna che si accende ogni notte e ammette poco.");
    expect(p.battute.map((b) => b.testo)).toEqual(["Fuori passa un carro."]);
  });
});

describe("the rhythm of a scene", () => {
  const t = (over = {}) => ({ moved: false, repeats: 0, asked: false, ...over });
  it("is stuck after ten turns, or sooner when it repeats itself; asked again only after five", () => {
    expect(sceneRhythm(Array(9).fill(t())).stuck).toBe(false);
    expect(sceneRhythm(Array(10).fill(t())).stuck).toBe(true);
    expect(sceneRhythm(Array(5).fill(t({ repeats: 3 }))).stuck).toBe(true);
    expect(sceneRhythm([t(), t({ asked: true }), ...Array(10).fill(t())])).toMatchObject({ stuck: false, askedAgo: 2 });
    expect(sceneRhythm([t(), t({ moved: true }), ...Array(10).fill(t())]).turns).toBe(1);
  });

  it("scenery already told goes even at the start of a paragraph, when asked; who is there stays", () => {
    const past = told(["Il mare batte sugli scogli, ritmico, e la schiuma arriva fino ai gradini."]);
    const text = "Il mare batte sugli scogli, ritmico. Orsola tira la barca a riva e lega la cima.";
    expect(cutRepeats(text, past).text).toBe(text);
    expect(cutRepeats(text, past, true).text).toBe("Orsola tira la barca a riva e lega la cima.");
  });
});
