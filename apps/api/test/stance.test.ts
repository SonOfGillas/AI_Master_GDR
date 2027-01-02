import { describe, expect, it } from "vitest";

import { PlanSchema } from "../src/games/pokerole/plan";
import { storyToIds } from "../src/games/pokerole/ids";
import { narratorPlan, parseTurnPlan } from "../src/match/planner";
import { AttitudesSchema, beforeDice, forgotten, holdStances, owning, reopened, stanceLines, stancesForPrep, stancesText, steadied, toldBy, turnedRound, withStances, type Attitude, type Stance } from "../src/match/stance";

const at = (chi: string, over: Partial<Attitude> = {}): Attitude => ({ chi, si_pone: "", cambia: "", prima: "", se_diverso: "", quindi: "", ...over });
const nobody = () => false;
const DAY1 = "2026-01-01T09:00", DAY2 = "2026-01-02T09:00", say = (x: string) => `giorno ${Number(x.slice(8, 10))}`;
const COLD = "fredda e sospettosa, vuole che se ne vadano presto";
const met = withStances([], [at("Ortensia", { si_pone: COLD, quindi: "non ha mai visto quel simbolo in vita sua" })], 3, DAY1, nobody);

describe("how somebody stands", () => {
  it("is read as it can be, one for each", () => {
    expect(AttitudesSchema.parse([{ chi: "Ortensia", si_pone: COLD, cambia: "Niente di nuovo davanti a lei", se_diverso: "va d'accordo" }, { chi: "ortensia", si_pone: "altro" }, { si_pone: "x" }, 3])).toEqual([at("Ortensia", { si_pone: COLD })]);
    expect(AttitudesSchema.parse(undefined)).toEqual([]);
  });
  it("does not change without a cause, whatever the plan says", () => {
    expect(holdStances([at("Ortensia", { si_pone: "calorosa, li abbraccia" })], met)[0]!.si_pone).toBe(COLD);
    const same = withStances(met, [at("Ortensia", { si_pone: "calorosa" })], 4, DAY1, nobody);
    expect(same[0]).toMatchObject({ how: COLD, since: 3, turn: 4 });
  });
  it("changes with one, and remembers how it was", () => {
    const after = withStances(met, [at("Ortensia", { si_pone: "grata, vuole aiutarli", cambia: "Teo le ha riportato il figlio" })], 9, DAY1, nobody);
    expect(after[0]).toMatchObject({ how: "grata, vuole aiutarli", since: 9, was: COLD, why: "Teo le ha riportato il figlio" });
    expect(stancesText(after, ["Ortensia"], "", DAY1, say).join("\n")).toContain("Prima: fredda e sospettosa, vuole che se ne vadano presto; poi Teo le ha riportato il figlio.");
    // The first time there is nothing to change from.
    expect(holdStances([at("Silas", { si_pone: "cupo", cambia: "è arrivata Edith" })], met)[0]!.cambia).toBe("");
  });
  it("keeps what was said, once, a few things each, and never of a player's character", () => {
    let s = withStances(met, [at("Ortensia", { quindi: "non ha mai visto quel simbolo" }), at("Teo", { si_pone: "allegro" })], 4, DAY1, (n) => n === "Teo");
    expect(s).toHaveLength(1);
    expect(s[0]!.said).toHaveLength(1);
    for (const [i, x] of ["il figlio lavora alla miniera", "il ponte vecchio non regge nessuno", "stasera cucina zuppa di castagne", "odia i mercanti della costa", "il sindaco le deve dei soldi"].entries()) s = withStances(s, [at("Ortensia", { quindi: x })], 5 + i, DAY1, nobody);
    expect(s[0]!.said).toHaveLength(5);
  });
  it("keeps what they own up to, next to what they had said", () => {
    const s = withStances(met, [at("Ortensia", { se_diverso: "ammette che ha mentito per paura", quindi: "quel simbolo l'ha già visto, in vita sua" })], 9, DAY1, nobody);
    expect(s[0]!.said).toHaveLength(2);
    expect(stancesText(s, ["Ortensia"], "", DAY1, say)[0]).toContain("VALE PIÙ DELLA TAPPA");
    const plan = [at("Ortensia", { si_pone: COLD, se_diverso: "ammette che ha mentito per paura", quindi: "l'ha già visto" })];
    expect(stanceLines(plan).join("\n")).toMatch(/PRIMA AVEVA DETTO ALTRO[\s\S]*ha mentito per paura/);
    // Not while the dice have to say whether they do.
    expect(stanceLines(beforeDice(plan)).join("\n")).not.toContain("mentito");
    expect(withStances(met, beforeDice(plan), 10, DAY1, nobody)[0]!.said).toHaveLength(1);
  });
  it("comes back when they are here or spoken of, long after, with the day it was said", () => {
    expect(stancesText(met, [], "Chiediamo di nuovo a Ortensia del simbolo", DAY2, say).join("\n")).toContain("non ha mai visto quel simbolo in vita sua (giorno 1)");
    expect(stancesText(met, ["Ortensia Bianchi"], "", DAY1, say).join("\n")).not.toContain("giorno 1");
    expect(stancesText(met, ["Silas"], "andiamo via", DAY1, say)).toEqual([]);
    expect(stancesForPrep(met, DAY2, say).join("\n")).toContain(COLD);
    expect(stancesForPrep([], DAY2, say)).toEqual([]);
  });
  it("is thought again when the admin writes again who they are", () => {
    const again = reopened(met, (n) => n === "Ortensia");
    expect(again[0]).toMatchObject({ how: "", said: met[0]!.said });
    expect(holdStances([at("Ortensia", { si_pone: "gentile" })], again)[0]!.si_pone).toBe("gentile");
    expect(withStances(again, [at("Ortensia", { si_pone: "gentile" })], 8, DAY1, nobody)[0]).toMatchObject({ how: "gentile", since: 8 });
  });
  it("reaches who tells, in both games, and follows a new name", () => {
    const r = parseTurnPlan({ valutazione: { esito: "procedi" }, battute: [{ testo: "La porta cede.", condizione: "sempre" }], stile: {}, atteggiamenti: [at("Silas", { si_pone: "cupo e stanco" })] });
    expect(r.ok && narratorPlan(r.value, {})).toContain("COME SI PONE Silas: cupo e stanco");
    expect(PlanSchema.parse({ atteggiamenti: [at("Ortensia", { si_pone: COLD })] }).atteggiamenti).toHaveLength(1);
    expect(stanceLines(undefined)).toEqual([]);
    expect(storyToIds("stances", met, { name: (n) => (n === "Ortensia" ? "npc_1" : undefined), owner: () => undefined })).toMatchObject([{ name: "npc_1" }] satisfies Partial<Stance>[]);
  });
});

describe("somebody who knew nothing of it", () => {
  const known = withStances([], [at("Ortensia", { si_pone: COLD, quindi: "non ha mai visto il segno del cerchio spezzato e non sa che cosa sia" })], 3, DAY1, nobody);
  const check = (said: string, over: Partial<Attitude> = {}, more: Attitude[] = []) => forgotten([at("Ortensia", over), ...more], known, [`Ortensia alza gli occhi. «${said}»`]);
  it("cannot speak of it as if they had never said so", () => {
    expect(check("Il cerchio spezzato era il segno dei vecchi proprietari.")).toContain("come se niente fosse");
    expect(check("Il cerchio sul muro. Me l'hai chiesto l'altro giorno. Era il segno dei vecchi padroni.")).toContain("come se niente fosse");
    expect(check("Quel cerchio sul muro. Non è roba mia. Era dei vecchi proprietari.")).toContain("come se niente fosse");
  });
  it("may own up to it, ask, deny again, or speak of something else", () => {
    expect(check("Ti ho mentito. Il cerchio spezzato era il segno dei vecchi proprietari.")).toBeNull();
    expect(check("Il cerchio spezzato era il segno dei vecchi proprietari.", { se_diverso: "ammette che ha mentito" })).toBeNull();
    expect(check("Il cerchio spezzato, quel segno, dove l'hai visto?")).toBeNull();
    expect(check("Di quel segno, il cerchio spezzato, non so niente.")).toBeNull();
    expect(check("La zuppa è pronta a mezzogiorno.")).toBeNull();
    expect(check("Lo conosco, quel cerchio. Non l'ho mai detto perché non è affare di chi passa.")).toBeNull();
  });
  it("is made to own up by the server, if it is still there", () => {
    const say = ["«Il cerchio spezzato era il segno dei vecchi proprietari.»"];
    expect(owning([at("Ortensia")], known, say)[0]!.se_diverso).toContain("ammette che prima aveva detto che non ha mai visto il segno");
    expect(owning([at("Ortensia")], known, ["«La zuppa è pronta.»"])[0]!.se_diverso).toBe("");
  });
  it("leaves it to somebody else to say", () => {
    expect(forgotten([at("Ortensia"), at("Silas")], known, ["Silas si fa avanti. «Il cerchio spezzato era il segno dei vecchi proprietari.»"])).toBeNull();
  });
});

describe("somebody who turns round", () => {
  const told = ["Ortensia indica la finestra. «Il crinale è a un passo. All'alba, però: a mezzogiorno le rocce scottano.»", "Il custode scuote la testa. «Alla cripta ci si va di giorno, signorina.»"];
  it.each(["Adesso o mai più: poi il vento porta su la polvere.", "Adesso o mai. Alle undici passa la corriera.", "Quando gira così passa di tutto. Se aspetti l'alba, la perdi.", "Il vento tiene giù la foschia: è la tua ora.", "Adesso va bene, la luce tiene.", "Adesso è il momento giusto.", "Adesso, non all'alba. All'alba ci vanno i turisti.", "Se vuoi quella foto, è ora di muoversi.", "Ma vada adesso, che non è ancora buio."])("is sent back: %s", (said) => {
    expect(turnedRound([`Ortensia alza le spalle: «${said}»`], told)).toContain("si contraddice");
  });
  it.each(["Per la foto no, quella è roba da alba. Per vedere il posto, adesso è il momento.", "Adesso trovi il posto, non la foto.", "Se sali adesso, porta l'acqua.", "Se ci tiene proprio, tenga la sinistra.", "Adesso è tardi per la luce. Torna all'alba.", "La foto resta per l'alba. Ma mio fratello è lassù da ieri: vai adesso, ti prego."])("is left alone: %s", (said) => {
    expect(turnedRound([`«${said}»`], told)).toBeNull();
  });
  it("loses only the sentence that turns round, if it is there again", () => {
    expect(steadied("Ortensia alza le spalle. «Adesso è il momento. Alle sette è salito uno con un mantello.» Poi tace.", told)).toBe("Ortensia alza le spalle. «Alle sette è salito uno con un mantello.» Poi tace.");
    // People may send them off, for a reason of their own.
    expect(steadied("«Vada adesso, la prego. Mio fratello non è tornato.»", told)).toContain("Vada adesso");
    expect(steadied("«Adesso o mai più.»", told)).toBe("«Adesso o mai più.»");
    expect(steadied("«Se sali adesso, porta l'acqua.»", told)).toBe("«Se sali adesso, porta l'acqua.»");
  });
  it("is seen also when it was said too long ago to be among the last messages, on the same day", () => {
    const known = withStances([], [at("Ortensia", { si_pone: "burbera", quindi: "la foto al crinale si fa all'alba" })], 2, DAY1, nobody);
    expect(turnedRound(["«Adesso o mai più: poi il vento cambia.»"], toldBy(known, ["Ortensia"], DAY1))).toContain("si contraddice");
    expect(toldBy(known, ["Silas"], DAY1)).toEqual([]);
    expect(toldBy(known, ["Ortensia"], DAY2)).toEqual([]);
  });
  it("needs somebody to have given another hour, and spoken words", () => {
    expect(turnedRound(["«Adesso o mai più.»"], ["«Il crinale è a un passo.»"])).toBeNull();
    expect(turnedRound(["Adesso è il momento giusto per il vento."], told)).toBeNull();
  });
});
