import { describe, expect, it } from "vitest";
import { afterPlay, readDeadline, sayStamp, stamp, withDeadlines, type Agendas } from "../src/games/pokerole/agendas";
import { storyToIds } from "../src/games/pokerole/ids";

describe("the hours of the agendas in Pokérole", () => {
  const now = stamp(1_440 + 14 * 60); // day 2, 14:00
  it("days are counted, and read back as they are written", () => {
    expect(sayStamp(now)).toBe("Giorno 2, ore 14:00");
    expect(sayStamp(readDeadline("Giorno 2, ore 21:30", now))).toBe("Giorno 2, ore 21:30");
    expect(sayStamp(readDeadline("giorno 12 alle 7:05", now))).toBe("Giorno 12, ore 07:05");
  });
  it("an hour alone is the next one; nonsense is no hour", () => {
    expect(sayStamp(readDeadline("18:00", now))).toBe("Giorno 2, ore 18:00");
    expect(sayStamp(readDeadline("ore 09:00", now))).toBe("Giorno 3, ore 09:00");
    expect([readDeadline("presto", now), readDeadline(null, now)]).toEqual(["", ""]);
    expect(withDeadlines({ agende: [{ nome: "Orsola", piano: [{ passo: "Parte", entro: "18:00" }, "x"] }, null] }, now)).toEqual({ agende: [{ nome: "Orsola", piano: [{ passo: "Parte", entro: stamp(1_440 + 18 * 60) }, "x"] }, null] });
    expect(withDeadlines(null, now)).toBeNull();
  });
  it("whose agenda it is, is kept by id when somebody is known", () => {
    const f = { name: (said: string) => (said === "Orsola" ? "npc_1" : undefined), owner: () => undefined };
    expect(storyToIds("agendas", { "piani_png.orsola": { nome: "Orsola", vuole: "x" }, "piani_png.branco": { nome: "Il branco" } }, f)).toEqual({ "piani_png.orsola": { nome: "npc_1", vuole: "x" }, "piani_png.branco": { nome: "Il branco" } });
  });
  it("a step done in other words counts when its hour has come, not before; with the party divided nobody runs ahead", () => {
    const all = { "piani_png.mirta": { nome: "Mirta", vuole: "x", prossimo: "", fatto: [], turno: 1, tipo: "trama", agenda: { filone: "f1", carattere: "", obiettivo: "x", crede: "", dove: "", se_va_male: "", contrasto: "", limite: "", turno: 1,
      piano: [{ passo: "Avvicina Bruno e gli propone un affare", come: "", entro: stamp(600), traccia: "", fatto: false, tappa: "" }, { passo: "Torna a casa", come: "", entro: stamp(900), traccia: "", fatto: false, tappa: "" }] } } } as unknown as Agendas;
    const done = (now: number, present: string[], said = [{ chi: "Mirta", fa: "Accetta il panino e racconta della barca", passo_compiuto: true, bloccato: "" }]) =>
      afterPlay(all, said, 2, { now, present, called: (n) => n, weave: { threads: [], w: {} }, stage: [] })["piani_png.mirta"]!.agenda!.piano.map((x) => x.fatto);
    expect(done(500, ["Mirta"])).toEqual([false, false]);
    expect(done(610, ["Mirta"])).toEqual([true, false]);
    expect(done(610, ["Mirta"], [])).toEqual([false, false]);
    expect(done(950, [], [])).toEqual([true, true]);
  });
  it("what somebody does is known for their step, also the next one; the same deed twice is not two steps", () => {
    const step = (passo: string, h: number, tappa = "") => ({ passo, come: "", entro: stamp(h * 60), traccia: "", fatto: false, tappa });
    const plan = (...piano: object[]) => ({ "piani_png.elio": { nome: "Elio", vuole: "x", prossimo: "", fatto: [], turno: 1, tipo: "trama", agenda: { filone: "f1", carattere: "", obiettivo: "x", crede: "", dove: "", se_va_male: "", contrasto: "", limite: "", turno: 1, piano } } }) as unknown as Agendas;
    const does = (all: Agendas, fa: string, threads: any[] = []) => afterPlay(all, [{ chi: "Elio", fa, passo_compiuto: true, bloccato: "" }], 2, { now: 420, present: [], called: (n) => n, weave: { threads, w: {} }, stage: [] });
    const done = (all: Agendas) => all["piani_png.elio"]!.agenda!.piano.map((x) => x.fatto);
    const two = plan(step("Offrire da bere e spargere la voce della maledizione tra i pescatori", 8), step("Scrivere alla compagnia dei traghetti che il faro è pronto per la perizia", 10));
    const once = does(two, "Offre un altro bicchiere al pescatore e sussurra che è l'aria a portare sventura");
    expect(done(once)).toEqual([true, false]);
    expect(done(does(once, "Offre un altro bicchiere al pescatore e sussurra che è l'aria a portare sventura"))).toEqual([true, false]);
    expect(done(does(two, "Si chiude in ufficio e scrive alla compagnia dei traghetti che il faro è pronto per la perizia"))).toEqual([true, true]);
    // A beat of the story is not jumped over.
    const threads = [{ id: "f1", nome: "Il faro", ruolo: "principale", domanda: "", posta: "", orologio: "", tappe: [{ id: "t1", tipo: "svolta", cosa: "Elio confessa di avere venduto la lente", come: "", credono: "", segnali: "" }] }];
    const beat = plan(step("Confessa di avere venduto la lente", 8, "t1"), step("Scrivere alla compagnia dei traghetti che il faro è pronto per la perizia", 10));
    expect(done(does(beat, "Scrive alla compagnia dei traghetti che il faro è pronto per la perizia", threads))).toEqual([false, false]);
  });
});
