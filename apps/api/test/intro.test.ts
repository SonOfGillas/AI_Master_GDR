import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { afterCut, givenAway, IntroSchema, SheetSchema, sheetLines, startText } from "../src/match/intro";

describe("the talk before playing", () => {
  it("a sentence that gives a secret away is found, one on something else is not", () => {
    const secrets = ["Il guardiano ha affondato la barca per l'assicurazione", "Orsola"];
    const known = "Punta Nera, un porto con un vecchio guardiano del faro.";
    expect(givenAway("Il porto è tranquillo. Si dice che il guardiano abbia affondato la barca per l'assicurazione! Tu dove sei?", secrets, known)).toEqual(["Si dice che il guardiano abbia affondato la barca per l'assicurazione!"]);
    expect(givenAway("Il guardiano del faro ti conosce da anni. Una barca rientra.", secrets, known)).toEqual([]);
  });
  it("who has something to hide is not on the sheet, nor in any line that names them", () => {
    const v = SheetSchema.parse({
      contesto: "Punta Nera è un porto. Comanda il Dr. Neri. Orsola tiene il faro.", luoghi: [{ nome: "Il faro", pubblico: "Bianco, sullo scoglio." }],
      persone: [{ nome: "Orsola Vento", pubblico: "guardiana", nascosto: "Spegne il faro di notte" }, { nome: "Dr. Neri", pubblico: "sindaco", nascosto: "Niente." }], ingressi: ["Chi porta la posta a Orsola.", "Chi lavora al porto."],
    });
    expect(sheetLines(v).map((l) => l.text)).toEqual(["Punta Nera è un porto.", "Comanda il Dr. Neri.", "Il faro: Bianco, sullo scoglio.", "Dr. Neri: sindaco", "Chi lavora al porto."]);
  });
  it("a reply that lost a sentence does not go out with a hole in it", () => {
    const v = IntroSchema.parse({ risposta: "Il guardiano spegne il faro. Ma non è di lui che parliamo.", inizio: { luogo: "Molo", situazione: "Aspetta." } });
    const cut = { ...v, risposta: "Ma non è di lui che parliamo." };
    expect(afterCut(v, v, false)).toBe(v.risposta);
    expect(afterCut(v, cut, false)).toMatch(/^Questo lo scoprirai giocando\. Intanto ti propongo questo inizio/);
    expect(afterCut(v, { ...cut, inizio: null }, false)).toContain("Dimmi del tuo personaggio");
  });
  it("the start is told without what only the Master knows", () => {
    const { inizio } = IntroSchema.parse({ risposta: "Allora parti dal molo, va bene?", inizio: { luogo: "Molo", situazione: "Ada aspetta la barca.", trama: "SEGRETO" } });
    expect(startText(inizio!, false)).toBe("Molo. Ada aspetta la barca.");
    expect(startText(inizio!, true)).toContain("SEGRETO");
  });
  it("the table is there", async () => {
    await runInDurableObject(env.MATCH.get(env.MATCH.idFromName("intro")), (_i, s) => expect(s.storage.sql.exec("SELECT count(*) AS n FROM intros").one().n).toBe(0));
  });
});
