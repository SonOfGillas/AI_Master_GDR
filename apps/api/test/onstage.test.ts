import { describe, expect, it } from "vitest";

import { groundless, kindOf, outOfNowhere, updateStaged } from "../src/match/onstage";
import { purposesText, updatePurposes } from "../src/match/stakes";

const MIRTA = { nome: "Mirta", tipo: "persona" as const, perche: "cerca una lettera caduta in acqua", coerenza: "ogni mattina consegna la posta alle barche", porta_a: "ha visto chi portava le lampade", stato: "aperto" };

describe("the Master's document of the scene", () => {
  it("nothing comes on stage without a reason and without fitting here and now", () => {
    expect(groundless([MIRTA], [])).toBeNull();
    expect(groundless([{ ...MIRTA, coerenza: "" }], [])).toContain('Mirta ("coerenza")');
    expect(groundless([{ ...MIRTA, coerenza: "Per creare atmosfera sul molo" }], [])).toContain("coerenza");
    expect(groundless([{ ...MIRTA, coerenza: "passa di lì per puro caso" }], [])).toContain("coerenza");
    expect(groundless([{ ...MIRTA, perche: "", porta_a: "" }], [])).toContain('"perche", "porta_a"');
    // Already written, in the old way or with its reasons: not asked again. Without them, until it has them.
    expect(groundless([{ ...MIRTA, perche: "", coerenza: "" }], [{ name: "Mirta", why: "x", leads: "y", since: 1 }])).toBeNull();
    expect(groundless([{ ...MIRTA, coerenza: "" }], [{ name: "Mirta", why: "x", leads: "y", since: 1, fits: "" }])).toContain("Mirta");
    expect(groundless([{ ...MIRTA, coerenza: "", stato: "via" }], [])).toBeNull();
  });

  it("an event out of nothing is sent back, one that comes from the play or is written is not", () => {
    const bang = "All'improvviso una cassa esplode dietro la dogana.";
    expect(outOfNowhere([bang], [], [], ["Ada parla con la postina"])).toContain("viene dal nulla");
    expect(outOfNowhere([bang], [{ ...MIRTA, nome: "Cassa della dogana", tipo: "oggetto" }], [], [])).toBeNull();
    expect(outOfNowhere([bang], [], [], ["Do fuoco alla cassa"])).toBeNull();
    expect(outOfNowhere(["Mirta annoda la cima e aspetta."], [], [], [])).toBeNull();
    expect(outOfNowhere(["Arriva un corriere con un telegramma."], [], [], ["Aspetto sul molo"])).toContain("corriere");
  });

  it("somebody seen and not named needs an entry of their own, even in a place already known", () => {
    const seen = "Dietro la persiana della casa c'è una figura ferma che si ritira.";
    expect(outOfNowhere([seen], [], [], ["Guardo la casa e la persiana"])).toContain("viene dal nulla");
    expect(outOfNowhere([seen], [{ ...MIRTA, nome: "La figura alla persiana" }], [], [])).toBeNull();
    expect(outOfNowhere(["La porta cigola come un'ombra che respira."], [], [], ["Apro la porta"])).toBeNull();
  });

  it("who has done their part, and what happens in one turn, stay written", () => {
    const list = updatePurposes([], { scopi: [MIRTA] }, 3, "Molo");
    expect(list).toMatchObject([{ name: "Mirta", kind: "persona", fits: MIRTA.coerenza, place: "Molo", since: 3 }]);
    expect(purposesText(list, [], () => 1)[0]).toContain("Qui e adesso: ogni mattina consegna la posta alle barche.");
    expect(purposesText([{ ...list[0]!, fits: "" }], [], () => 1)[0]).toContain("SENZA COERENZA");
    const scopi = [{ ...MIRTA, perche: "", coerenza: "", porta_a: "", stato: "servito" }, { ...MIRTA, nome: "Fischio della nave", tipo: "evento" as const, stato: "servito" }];
    const staged = updateStaged([], list, scopi, 6, "Faro");
    expect(staged).toMatchObject([{ name: "Mirta", why: MIRTA.perche, place: "Molo", since: 3, until: 6, end: "servito" }, { name: "Fischio della nave", kind: "evento", place: "Faro", since: 6 }]);
    expect(updateStaged(staged, [], [{ ...scopi[1]! }], 7, "Faro")).toHaveLength(2);
  });

  it("reads the kind however it is written", () => {
    expect([kindOf("Pokémon"), kindOf("PNG"), kindOf("oggetti"), kindOf("Evento"), kindOf(undefined)]).toEqual(["pokemon", "persona", "oggetto", "evento", "persona"]);
  });
});
