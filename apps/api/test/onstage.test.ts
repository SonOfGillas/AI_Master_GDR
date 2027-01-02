import { describe, expect, it } from "vitest";

import { backgroundOf, groundless, kindOf, outOfNowhere, updateStaged, upstaged } from "../src/match/onstage";
import { purposesText, roleOf, unprompted, updatePurposes } from "../src/match/stakes";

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

  describe("what is only background", () => {
    const CROWD = { nome: "Folla del mercato", tipo: "persona" as const, ruolo: "sfondo" as const, perche: "atmosfera: è giorno di mercato", coerenza: "", porta_a: "", stato: "aperto" };
    const list = updatePurposes([], { scopi: [CROWD, MIRTA] }, 2, "Piazza");

    it("may be there for the mood, as long as it is written", () => {
      expect(groundless([CROWD], [])).toBeNull();
      expect(groundless([{ ...CROWD, perche: "" }], [])).toContain("Folla del mercato");
      expect(list).toMatchObject([{ name: "Folla del mercato", role: "sfondo" }, { name: "Mirta" }]);
      const text = purposesText(list, [], () => 9).join("\n");
      expect(text).toContain("SOLO SFONDO, mai al centro: Folla del mercato (atmosfera: è giorno di mercato).");
      expect(text).not.toMatch(/Folla[^\n]*(DA 9 TURNI|SENZA COERENZA)/);
      expect(backgroundOf([], list)).toEqual(["Folla del mercato"]);
      expect([roleOf("Sfondo"), roleOf("trama"), roleOf(""), roleOf(undefined)]).toEqual(["sfondo", "trama", undefined, undefined]);
    });

    it("never takes the centre, unless a player turns to it", () => {
      const talk = ["La folla si apre e qualcuno dice: «Cercate le lampade?»", "Mirta alza la testa."];
      expect(upstaged([CROWD], [], talk, "", "Guardo Mirta")).toContain("è di sfondo ma parla");
      expect(upstaged([], list, talk, "", "Guardo Mirta")).toContain("parla");
      expect(upstaged([CROWD], [], talk, "", "Chiedo alla folla delle lampade")).toBeNull();
      expect(upstaged([CROWD], [], ["Mirta alza la testa."], "La folla ti guarda. Che cosa fai?", "Guardo Mirta")).toContain("chiude il turno");
      expect(upstaged([CROWD], [], ["La folla spinge.", "La folla ride.", "Mirta tace."], "", "Guardo Mirta")).toContain("quasi tutto");
      expect(upstaged([CROWD], [], ["Tra la folla Mirta alza la testa.", "«Era qui», dice al mercato.", "Conta le lettere."], "Mirta aspetta. Che cosa fai?", "Guardo Mirta")).toBeNull();
      expect(unprompted([CROWD], [], talk)).toBeNull();
    });

    it("reminds the lines already spoken in the scene, once each, not the exclamations", () => {
      const list = updatePurposes([], { scopi: [MIRTA] }, 1);
      const read = ["Mirta si volta. «Una moneta e te lo dico, forestiero.» Poi ride: «Ma davvero!»", "«Una moneta e te lo dico, forestiero.»"];
      const text = purposesText(list, [], () => 1, read);
      expect(text[0]).toMatch(/^GIÀ DETTO in scena: .*: «Una moneta e te lo dico, forestiero\.»$/);
      // Not said again, and not taken back either (2/1/2027).
      expect(text[0]).toContain("RESTA VERO");
      expect(text[1]).toContain("- Mirta: è qui");
      expect(purposesText(list, [], () => 1).join()).not.toContain("GIÀ DETTO");
    });

    it("comes into the story only with the reasons of the story", () => {
      const now = { ...CROWD, ruolo: "trama" as const, perche: "", coerenza: "" };
      expect(groundless([now], list)).toContain("Folla del mercato");
      const real = { ...now, perche: "ha visto passare le lampade", coerenza: "vende qui ogni giovedì mattina", porta_a: "indica la strada del molo" };
      expect(groundless([real], list)).toBeNull();
      const after = updatePurposes(list, { scopi: [real] }, 6).find((p) => p.name === "Folla del mercato")!;
      expect(after).toMatchObject({ why: real.perche, fits: real.coerenza, since: 6 });
      expect(after.role).toBeUndefined();
    });

    it("leads nowhere any more when it goes back to the background", () => {
      const back = updatePurposes(list, { scopi: [{ ...MIRTA, ruolo: "sfondo", porta_a: "" }] }, 5).find((p) => p.name === "Mirta");
      expect(back).toMatchObject({ role: "sfondo", leads: "", since: 2 });
    });

    it("does not push the story out", () => {
      const many = updatePurposes(list, { scopi: ["Reti", "Barche", "Gradini", "Lampioni", "Panche"].map((nome) => ({ ...CROWD, nome })) }, 3);
      expect(many.filter((p) => p.role === "sfondo")).toHaveLength(4);
      expect(many.some((p) => p.name === "Mirta")).toBe(true);
    });
  });

  it("reads the kind however it is written", () => {
    expect([kindOf("Pokémon"), kindOf("PNG"), kindOf("oggetti"), kindOf("Evento"), kindOf(undefined)]).toEqual(["pokemon", "persona", "oggetto", "evento", "persona"]);
  });
});
