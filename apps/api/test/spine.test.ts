import { describe, expect, it } from "vitest";

import { astray, redone } from "../src/match/busy";
import { afterDates, datesText, DatesSchema, lostBy, overrun, unkept, type Appointment } from "../src/match/dates";
import { lightAt, onlyWeather, wrongLight } from "../src/match/light";
import { offStage } from "../src/match/onstage";
import { noEcho, wornPhrases } from "../src/match/repeats";
import { chapterNow, chaptersOf, keptChapters, moments, onSpine, sameSpot, spineText, stayed, stepsByEvents, trimmed } from "../src/match/spine";
import { updatePurposes } from "../src/match/stakes";
import { askedIn, badLead, dutyOf, ending, leadText, rewoven, sideDuty, stepsIn, ThreadsSchema, undiced, woven, type Thread, type Woven } from "../src/match/threads";
import { unveil, veiled, veilText } from "../src/match/veil";

// What two whole trial games went wrong on (1/1/2027), at its root. Every person, place and fact here is invented.

const PLAN = { capitoli: [
  { id: "c1", titolo: "Il mulino", domanda: "Chi lo ha fermato?", finisce_quando: "la ruota riparte", stato: "in_corso" },
  { id: "c2", titolo: "La fiera", domanda: "Chi vince?", finisce_quando: "si consegna il premio", stato: "dopo" },
  { id: "c3", titolo: "Il ritorno", domanda: "", finisce_quando: "", stato: "dopo" },
] };
const beat = (id: string, tipo: string, cosa: string, more: object = {}) => ({ id, tipo, cosa, ...more });
const thread = (id: string, capitolo: string, ruolo = "principale", tappe: object[] = [beat("t1", "aggancio", "Orsola chiede aiuto"), beat("t2", "climax", "La ruota riparte nel buio")]) => ({ id, ruolo, nome: `Filone ${id}`, capitolo, domanda: "?", posta: "!", tappe });
const read = (...xs: object[]): Thread[] => ThreadsSchema.parse(xs);

describe("the chapters, in order", () => {
  it("come from the long-term plan, or from the scenario, and one that was lived stays", () => {
    const chapters = chaptersOf(PLAN);
    expect(chapters.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(chaptersOf({}, [{ titolo: "Il faro", passaggio: "trovano la grotta" }])).toMatchObject([{ id: "c1", title: "Il faro", ends: "trovano la grotta" }]);
    expect(chapterNow(chapters, { chapters: ["c1"] })?.id).toBe("c2");
    // The new plan forgets the first chapter, which has been played, and gives its id to another.
    const next = keptChapters(PLAN, { capitoli: [{ id: "c1", titolo: "Un'altra cosa" }, { id: "c2", titolo: "La fiera d'inverno" }] }, ["c1"]);
    expect(chaptersOf(next).map((c) => [c.id, c.title, !!c.done])).toEqual([["c1", "Il mulino", true], ["c2", "La fiera d'inverno", false]]);
    expect(chaptersOf(keptChapters(PLAN, {}, []))).toHaveLength(3);
    expect(spineText(chapters, { chapters: ["c1"] }, [])).toEqual([expect.stringContaining("[c1] FATTO"), expect.stringContaining("[c2] IN CORSO"), expect.stringContaining("[c3] DOPO")]);
  });
  it("the main thread tells the one in progress: written as secondary, it goes back to the front", () => {
    const chapters = chaptersOf(PLAN);
    expect(onSpine(read(thread("f1", "")), chapters, {})[0]).toMatchObject({ capitolo: "c1" });
    const swapped = onSpine(read(thread("f2", "c3"), thread("f1", "c2", "secondario")), chapters, { chapters: ["c1"] });
    expect(swapped.map((t) => [t.id, t.ruolo])).toEqual([["f1", "principale"], ["f2", "secondario"]]);
  });
  it("one beat is one moment, and a thread has an end", () => {
    const two = moments([{ id: "t1", tipo: "indizio", cosa: "La diga perde acqua da una crepa. La mattina dopo la crepa è larga un braccio" }] as Thread["tappe"]);
    expect(two.map((b) => b.cosa)).toEqual(["La diga perde acqua da una crepa", "La mattina dopo la crepa è larga un braccio"]);
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `t${i + 1}`, tipo: i === 0 ? "aggancio" : i === 8 ? "climax" : i === 9 ? "conseguenza" : "ostacolo", cosa: `fatto ${i}`, dove: ["mulino", "fiera", "ponte", "bosco", "grotta", "porto", "scuola", "torre", "diga", "piazza"][i] })) as never[];
    const kept = trimmed(many, 7) as { tipo: string }[];
    expect([kept.length, kept.at(-2)!.tipo, kept.at(-1)!.tipo]).toEqual([7, "climax", "conseguenza"]);
  });
  it("is prepared while the last one is ending, and the one ending is not written again", () => {
    const now = read(thread("f1", "c1"));
    const w: Woven = { steps: [{ thread: "f1", beat: "t1", turn: 1 }] };
    expect([ending(now, {}), ending(now, { steps: [...w.steps!, { thread: "f1", beat: "t2", turn: 2 }] })]).toEqual([false, false]);
    const last = read(thread("f1", "c1", "principale", [beat("t1", "climax", "La ruota riparte"), beat("t2", "conseguenza", "Il paese ringrazia")]));
    expect(ending(last, w)).toBe(true);
    expect(rewoven(last, read(thread("f2", "c2")), w).map((t) => t.id)).toEqual(["f1", "f2"]);
  });
  it("a battle or an arrival closes its beat, whatever the plan says", () => {
    const t = read(thread("f1", "c1", "principale", [beat("t1", "ostacolo", "Mirta li aspetta al ponte", { si_compie: "lotta: Mirta" }), beat("t2", "indizio", "Si arriva alla fiera", { si_compie: "arrivo: Fiera di Borgo Alto" })]));
    const fought = stepsByEvents(t, {}, { fought: [{ who: "Mirta, la barcaiola", text: "Ada ha battuto Mirta." }] }, 4);
    expect(fought).toEqual([{ thread: "f1", beat: "t1", turn: 4, fact: "Ada ha battuto Mirta." }]);
    expect(stepsByEvents(t, { steps: fought }, { place: "La fiera di Borgo Alto, ingresso" }, 5).map((s) => s.beat)).toEqual(["t2"]);
    expect(stepsByEvents(t, {}, { fought: [{ who: "Elio", text: "Ada ha battuto Elio." }] }, 4)).toEqual([]);
  });
  it("a thread nobody has seen for long comes back", () => {
    const t = read(thread("f1", "c1"), thread("f2", "", "secondario"));
    expect(sideDuty(t, {})).toBeNull();
    expect(sideDuty(t, { side: 8 })?.thread.id).toBe("f2");
  });
});

describe("a place, and how they leave it", () => {
  it("is the same with other words", () => {
    expect([sameSpot("Porta del corridoio, stadio", "Corridoio dello stadio"), sameSpot("Mulino, cortile", "Mulino, soffitta")]).toEqual([true, false]);
    expect(stayed(["La bottega", "Mulino, cortile", "Mulino, soffitta"], "Il mulino, cantina")).toBe(2);
  });
  const t = read(thread("f1", "c1"));
  const at = (n: number, over: Woven = {}): Woven => ({ places: Array.from({ length: n }, () => "Mulino, cortile"), quiet: 4, led: ["aperto"], ...over });
  const lead = (w: Woven, over: object = {}) => badLead(w, { invito: "Che cosa fai?", before: "", names: ["Ada", "Bruno"], here: "Mulino, cortile", moves: false, guide: "aperto", duty: dutyOf(t, w), how: "«scena»", ...over });
  it("after long, the story proposes to go on, and then goes", () => {
    expect([lead(at(3)), lead(at(6)) === null, lead(at(6), { guide: "cambio_scena" }), lead(at(10), { moves: true })]).toEqual([null, false, null, null]);
    expect(lead(at(10), { guide: "cambio_scena" })).toContain("si sposta davvero");
  });
  it("no two forks in a row, and not always the same player", () => {
    expect(lead({}, { before: "Ada, resti o scendi?", invito: "Paghi o scappi?" })).toContain("bivio");
    expect([askedIn("Elio aspetta. Ada, che cosa fai?", ["Ada", "Bruno"]), askedIn("Che cosa fate?", ["Ada", "Bruno"])]).toEqual(["Ada", ""]);
    const w: Woven = { asked: ["Ada", "Ada", "Ada"] };
    expect(lead(w, { invito: "Ada, apri la porta?" })).toContain("tocca a Bruno");
    expect(leadText(w, "", "", ["Ada", "Bruno"]).join()).toContain("tocca a Bruno");
  });
  it("something long that is over is not asked again: they are there", () => {
    const done = [{ who: "Ada Ferri", what: "andare a Borgo Alto a piedi", where: "Borgo Alto", turn: 7 }];
    const ask = [{ id: "a", name: "Ada Ferri", what: "raggiungere Borgo Alto", where: "Borgo Alto", minutes: 240 }] as never[];
    expect(redone(ask, done, (n) => 9 - n)).toContain("adesso è qui: Borgo Alto");
    expect([redone(ask, done, () => 6), redone([{ name: "Ada Ferri", what: "dormire", where: "" }] as never[], done, () => 1)]).toEqual([null, null]);
    expect(astray([{ name: "Ada", what: "andare", where: "Borgo Alto" }], "Strada del bosco", sameSpot)).toContain("arriva");
    expect(astray([{ name: "Ada", what: "andare", where: "Borgo Alto" }], "Piazza di Borgo Alto", sameSpot)).toBeNull();
    expect(woven({ done: done as never }, t, [], { done: [{ who: "Bruno", what: "x", where: "", turn: 8 }] }).done).toHaveLength(2);
  });
  it("what nobody can see is not told", () => {
    expect(offStage(["Intanto, nella casa di Orsola, qualcuno fruga nei cassetti."], "Mulino, cortile")).toContain("dove i giocatori non sono");
    expect(offStage(["Intanto, nel cortile, Elio chiude il carro.", "Intanto, al porto, si sente una sirena."], "Mulino, cortile")).toBeNull();
  });
});

describe("dice where the story has them", () => {
  const t = read(thread("f1", "c1", "principale", [beat("t1", "ostacolo", "Ada cerca di leggere il registro", { prova: { con: "Intuito", per: "leggere tra le righe", riesce: "il nome", fallisce: "la scoprono" } })]));
  it("a beat with a roll does not happen without it", () => {
    const step = [{ thread: "f1", beat: "t1", turn: 3 }];
    expect([undiced(t, step, true), undiced(t, [], false)]).toEqual([null, null]);
    expect(undiced(t, step, false)).toContain("Intuito, leggere tra le righe");
    expect(undiced(t, step, false)).toContain("Se nessuno ci prova");
  });
  it("once its dice are thrown it has happened, even told in other words", () => {
    const said = { filone: "f1", id: "t1", fatto: "Il custode la scopre e chiude a chiave lo studio", stimolo: "" }, seen = `${said.fatto}.`;
    expect(stepsIn(said as any, t, {}, seen, 4)).toEqual([]);
    expect(stepsIn(said as any, t, {}, seen, 4, true)).toMatchObject([{ beat: "t1", turn: 4 }]);
    expect(stepsIn(said as any, t, {}, "Piove.", 4, true)).toEqual([]);
  });
});

describe("appointments", () => {
  const at = (h: string, d = "03") => `1927-05-${d}T${h}`;
  const say = (t: string) => t.slice(11);
  const said = (o: object) => DatesSchema.parse([{ chi: "Mirta", cosa: "incontro al pozzo", dove: "Il pozzo", quando: "1927-05-03 10:00", ...o }]);
  const list: Appointment[] = afterDates([], said({}), at("08:00"));
  it("are kept with their hour, and compared with the clock", () => {
    expect(list).toEqual([{ who: "Mirta", what: "incontro al pozzo", where: "Il pozzo", at: at("10:00") }]);
    // Said again it is the same one, moved; with no hour, or an hour gone by, it is none.
    expect(afterDates(list, said({ quando: "1927-05-03 11:00" }), at("08:30"))).toMatchObject([{ at: at("11:00") }]);
    expect(afterDates([], [...said({ quando: "presto" }), ...said({ quando: "1927-05-02 10:00" })], at("08:00"))).toEqual([]);
    expect(datesText(list, at("09:15"), say).join()).toContain("MANCANO 45 MINUTI");
    expect(datesText(list, at("10:05"), say).join()).toContain("È L'ORA");
    expect(datesText(list, at("13:00"), say).join()).toContain("PASSATO DA 3 ORE");
    expect(lostBy(list, at("09:00"), 180)).toEqual(["incontro al pozzo, con Mirta, Il pozzo"]);
  });
  it("one of the scenario stays hidden until it is said on stage", () => {
    const set = afterDates([], said({}), at("08:00"), undefined, true);
    expect([set[0]!.hidden, lostBy(set, at("09:00"), 180), datesText(set, at("08:00"), say).join().includes("LORO NON LO SANNO")]).toEqual([true, [], true]);
    expect(afterDates(set, said({}), at("08:10"))[0]!.hidden).toBeUndefined();
  });
  it("a turn does not go over one in silence, and one gone by has an end", () => {
    expect([overrun(list, [], at("09:00"), at("10:10"), say), overrun(list, [], at("09:00"), at("14:00"), say) === null, overrun(list, said({ stato: "saltato" }), at("09:00"), at("14:00"), say)]).toEqual([null, false, null]);
    expect(unkept(list, at("12:00"), [])).toContain("incontro al pozzo");
    expect(unkept(list, at("12:00"), said({ stato: "rispettato" }))).toBeNull();
    expect(datesText(afterDates(list, said({ stato: "saltato" }), at("12:00")), at("12:00"), say)).toEqual([]);
  });
});

describe("the light is the hour's", () => {
  it("the sky keeps only the weather", () => {
    expect([onlyWeather("prima luce a est, aria fredda"), onlyWeather("pioggia fitta, vento"), onlyWeather("notte serena")]).toEqual(["aria fredda", "pioggia fitta, vento", ""]);
    expect([lightAt("1927-05-03T23:00"), lightAt("1927-05-03T12:00")]).toEqual([expect.stringContaining("notte"), expect.stringContaining("mezzogiorno")]);
  });
  it("another part of the day is sent back, unless it is of another day or only said", () => {
    const wrong = (f: string) => wrongLight([f], "1927-05-03T17:00", "1927-05-03T17:20");
    expect(wrong("L'alba tinge di rosa il mulino.")).toContain("17:20");
    expect([wrong("Elio dice: «Partiamo all'alba.»"), wrong("Domani, all'alba, si parte."), wrong("Il pomeriggio è caldo.")]).toEqual([null, null, null]);
  });
});

describe("a name they do not know yet", () => {
  const people = [{ nome: "Bruno Neri", noto_come: "l'uomo col cesto" }, { nome: "Orsola" }];
  const masks = veiled(people, () => []);
  it("gives way to what they call him, until somebody says it", () => {
    expect(masks).toEqual([{ name: "Bruno Neri", as: "l'uomo col cesto" }]);
    expect(unveil("Bruno Neri posa il cappello. Il bastone di Neri batte a terra.", masks)).toBe("L'uomo col cesto posa il cappello. Il bastone dell'uomo col cesto batte a terra.");
    expect(unveil("Neri si ferma. «Mi chiamo Bruno Neri», dice. Neri sorride.", masks)).toBe("L'uomo col cesto si ferma. «Mi chiamo Bruno Neri», dice. Neri sorride.");
    expect(unveil("Sulla targhetta si legge Bruno Neri. Neri annuisce.", masks)).toBe("Sulla targhetta si legge Bruno Neri. Neri annuisce.");
    expect(veilText(masks).join()).toContain("«l'uomo col cesto»");
  });
  it("a description is not a name: its words stay words", () => {
    const told = "Il gesto del custode, il muso del cane di pietra, la porta del faro al Mercato.";
    const who = [{ nome: "Il custode del Faro", noto_come: "l'uomo in bicicletta" }, { nome: "Ada Ferri di Mercato", noto_come: "la donna col cesto" }, { nome: "Rosso", noto_come: "il ragazzo" }];
    const list = veiled(who, () => []);
    expect(list.map((x) => x.name)).toEqual(["Ada Ferri di Mercato", "Rosso"]);
    expect(unveil(told, list)).toBe(told);
    expect(unveil("Un filo rosso. Il cappello di Ferri cade, e Rosso ride.", list)).toBe("Un filo rosso. Il cappello della donna col cesto cade, e il ragazzo ride.");
    // Even one written by hand, or by an older preparation.
    expect(unveil(told, [{ name: "Il custode del Faro", as: "l'uomo in bicicletta" }])).toBe(told);
  });
  it("a name with an accent is known once read", () => expect(veiled([{ nome: "José Neri", noto_come: "l'uomo col cesto" }], (w) => (w === "Jos_" ? ["«Sono José», dice."] : []))).toEqual([]));
  it("once read, it is his", () => expect(veiled(people, (w) => (w === "Neri" ? ["«Sono Neri», dice."] : []))).toEqual([]));
});

describe("things and words", () => {
  it("a thing is in one place, and who has it stays written", () => {
    const first = updatePurposes([], { scopi: [{ nome: "La chiave", tipo: "oggetto", perche: "apre il mulino", porta_a: "la ruota", stato: "aperto", ruolo: "trama", dove: "in tasca a Elio" }], present: [] } as never, 1);
    expect(first[0]).toMatchObject({ at: "in tasca a Elio" });
    expect(updatePurposes(first, { scopi: [{ nome: "La chiave", tipo: "oggetto", perche: "", porta_a: "", stato: "aperto" }], present: [] } as never, 2)[0]).toMatchObject({ at: "in tasca a Elio" });
  });
  it("the invitation does not repeat what was said above it", () => {
    const said = "«Siediti un momento. Ti dico una cosa che ti servirà domani.»\n\nElio fa cenno di sedersi. «Vieni qui. Ti dico una cosa che ti servirà domani.» Che cosa fa Ada?";
    const out = noEcho(said);
    expect([out.match(/servirà domani/g)?.length, out.endsWith("Che cosa fa Ada?")]).toEqual([1, true]);
    expect(noEcho("Una frase sola?")).toBe("Una frase sola?");
  });
  it("what nobody does is not told again and again", () => {
    const texts = ["Elio non si sposta.", "Mirta non si muove.", "Il carro non si sposta.", "Orsola non si volta."];
    expect(wornPhrases(texts, "")).toEqual(["non si sposta", "non si muove", "non si volta"]);
    expect(wornPhrases(texts.slice(0, 2), "")).toEqual([]);
  });
});
