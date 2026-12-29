import { describe, expect, it } from "vitest";

import { cutRepeats, told } from "../src/match/repeats";
import { called, otherId } from "../src/games/pokerole/others";
import { parse, PlanSchema } from "../src/games/pokerole/plan";
import { aimless, idleRoll, mainName, PATIENCE, purposesText, sameOne, settled, updatePurposes } from "../src/match/stakes";

// Rolls that are worth their dice, and people who are there for a reason (docs/PIANO_POKEROLE.md, chapter 24).
const plan = (over: object) => {
  const r = parse(PlanSchema, over);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const roll = (over = {}) => plan({ tiri: [{ chi: "Ada Ferri", attributo: "destrezza", abilita: "furtivita", se_riesce: "Ha in mano la foto del contrabbandiere in faccia", se_fallisce: "Il contrabbandiere la vede e le strappa la macchina fotografica", ...over }] }).tiri;

describe("a roll", () => {
  it("is asked only with something to win and something to lose, decided before", () => {
    expect(idleRoll(roll())).toBeNull();
    expect(idleRoll(roll({ se_fallisce: "" }))).toContain("prima dei dadi");
    for (const t of ["Non succede niente di grave al molo", "Non ci riesce", "La foto è mossa ma può riprovare subito", "Nessuna conseguenza per lei adesso"]) expect(idleRoll(roll({ se_fallisce: t })), t).toContain("non rischia niente");
    expect(idleRoll(roll({ se_riesce: "Tutto resta uguale a prima" }))).toContain("non dà niente");
    expect(roll({ ferita: 9 })[0]!.ferita).toBe(2);
  });
  it("comes to what the plan says, or to what had been decided", () => {
    const s = { why: "", win: "Trova la chiave", lose: "La guardia chiude il cancello", hurt: 0 };
    expect(settled("La guardia le prende la borsa", s, false)).toBe("La guardia le prende la borsa");
    expect(settled("", s, false)).toBe("La guardia chiude il cancello");
    expect(settled("Per fortuna non succede niente di che", s, false)).toBe("La guardia chiude il cancello");
    expect(settled("", s, true)).toBe("Trova la chiave");
  });
});

describe("who is in the scene", () => {
  it("is known by who they are, not by what they carry", () => {
    expect(mainName("Un ragazzo con un Nebulone")).toBe("Un ragazzo");
    expect(sameOne("Il ragazzo con il Nebulone", "Un ragazzo, indeciso")).toBe(true);
    expect(sameOne("Un ragazzo con un Nebulone", "Una donna in giacca grigia con una lanterna")).toBe(false);
    expect(sameOne("Un uomo in giacca grigia", "Un uomo anziano")).toBe(false);
    expect(sameOne("L'uomo", "Un uomo in giacca grigia")).toBe(true);
    expect(otherId("Il ragazzo", "nebulone")).toBe(otherId("Un ragazzo", "nebulone"));
    expect(["Mirta", "Il ragazzo", "L'uomo in grigio", "Una postina", "Ilaria", "Lorenzo"].map((o) => called("Nebulone", o))).toEqual([
      "Nebulone di Mirta", "Nebulone del ragazzo", "Nebulone dell'uomo in grigio", "Nebulone di una postina", "Nebulone di Ilaria", "Nebulone di Lorenzo",
    ]);
  });
  it("has a purpose that ages until it is served; whoever has none is pointed out", () => {
    const one = updatePurposes([], plan({ scopi: [{ nome: "Un ragazzo con un Nebulone", perche: "ha perso i risparmi", porta_a: "sa dove sta il deposito" }] }), 5);
    // Said again, it is as old as before.
    const two = updatePurposes(one, plan({ scopi: [{ nome: "Il ragazzo", coerenza: "dorme dietro il deposito da una settimana", porta_a: "accompagna al deposito" }] }), 8);
    expect(two).toEqual([{ name: "Il ragazzo", why: "ha perso i risparmi", leads: "accompagna al deposito", cue: "", since: 5, kind: "persona", fits: "dorme dietro il deposito da una settimana", place: "" }]);
    const text = purposesText(two, ["Un ragazzo", "La barcaiola"], () => PATIENCE);
    expect(text[0]).toContain("è qui perché ha perso i risparmi. Qui e adesso: dorme dietro il deposito da una settimana. Porta a: accompagna al deposito. DA 4 TURNI");
    expect(text[1]).toContain("Senza uno scopo scritto: La barcaiola");
    expect(purposesText(two, [], () => 1).join()).not.toContain("TURNI");
    expect(aimless(["La barcaiola", "Il ragazzo"], two)).toEqual(["La barcaiola"]);
    expect(updatePurposes(two, plan({ scopi: [{ nome: "Il ragazzo", stato: "servito" }] }), 9)).toEqual([]);
  });
});

describe("what is cut because already read", () => {
  it("a title with its dot is not the end of a sentence", () => {
    const old = told(["Mr. Verdi scivola dietro la porta con il bastone."]);
    expect(cutRepeats("La strada scende verso il porto e Ada cammina mentre Mr. Verdi scivola dietro la porta con il bastone. Il faro si accende.", old).text).toContain("mentre Mr. Verdi scivola");
  });
  it("whoever starts to speak stays with their words", () => {
    const old = told(["Dal molo la barcaiola batte il remo contro la bitta: «Brumotto!"]);
    expect(cutRepeats("La piazza si svuota. Dal molo la barcaiola batte il remo contro la bitta: «Brumotto! Se tocchi ancora le reti ti lascio a riva!»", old).text).toContain("la barcaiola batte");
  });
});
