import { describe, expect, it } from "vitest";

import { PrepSchema } from "../src/match/prep";
import { TurnPlanSchema } from "../src/match/planner";
import { updatePurposes, type Purpose } from "../src/match/stakes";
import { agendaThread, beatMissing, clockMost, clocksMoved, decided, dutyOf, moversOf, MoversSchema, GuideSchema, forked, leadText, paceForTelling, rewoven, rolledAgain, spun, StepSchema, stepsIn, scriptText, threadForTurn, threadsForPrep, ThreadsSchema, threadsNow, tiedMovers, threadsView, tied, touchedIn, touchedText, undecided, unthreaded, woven, type Thread, type Woven } from "../src/match/threads";

// The threads of the story (match/threads.ts): beats, room and nudges, twists, background once touched. All invented.

const threads = ThreadsSchema.parse([
  { id: "f2", ruolo: "secondario", nome: "Il debito di Bruno", domanda: "Chi ha pagato il debito?", posta: "La bottega", tappe: [{ tipo: "indizio", cosa: "La ricevuta ha una firma che Bruno conosce" }] },
  { id: "f1", ruolo: "principale", nome: "Il mulino fermo", domanda: "Chi ha fermato il mulino?", posta: "Il paese resta senza pane", orologio: "La fame", tappe: [
    { tipo: "aggancio", cosa: "La mugnaia Mirta chiede aiuto davanti a tutti: la macina si è fermata di notte" },
    { tipo: "indizio", cosa: "Nella ruota c'è un cuneo di ferro con un marchio", come: "Lo trova chi guarda la ruota, o lo porta il garzone" },
    { tipo: "ostacolo", cosa: "Il fabbro Elio sbarra la strada del mulino con il carro" },
    { tipo: "svolta", cosa: "Il cuneo l'ha messo Mirta, per salvare chi dormiva sotto la ruota", credono: "che il fabbro voglia rovinare Mirta", segnali: "Mirta ha le mani sporche di ruggine" },
    { tipo: "climax", cosa: "La diga cede e la ruota riparte con qualcuno sotto" },
    { tipo: "conseguenza", cosa: "Il paese decide che cosa fare di Mirta" }, "storta", { tipo: "svolta" },
  ] },
]);
const main = threads[1]!;
const turnsOf = (n: number, w: Woven = {}) => Array.from({ length: n }).reduce<Woven>((x) => woven(x, threads, []), w);
const lived = (...ids: string[]): Woven => ({ steps: ids.map((beat, i) => ({ thread: "f1", beat, turn: i + 1 })), quiet: 0 });

describe("the agendas and the threads are one story", () => {
  const said = MoversSchema.parse([{ nome: "Elio", filone: "f1 t3", tappa: "t1", vuole: "comprare il mulino per poco.", adesso: "conta i sacchi vuoti" }, { nome: "La maestra", filone: "sfondo", vuole: "finire i registri" }, { filone: "f1" }]);

  it("each serves a thread or is background, on the beats as they are kept", () => {
    expect([agendaThread("f2", threads), agendaThread("", threads), agendaThread("sfondo", threads), agendaThread("f1", [])]).toEqual(["f2", "f1", "", ""]);
    // Written again with its own count: "t1" of the answer is the fourth beat.
    const next = ThreadsSchema.parse([{ id: "f1", nome: "Il mulino fermo", tappe: [{ id: "t1", tipo: "ostacolo", cosa: "Elio compra il ponte e lo chiude" }, { id: "t2", tipo: "climax", cosa: "La ruota riparte nel buio" }] }]);
    const now = rewoven(threads, next, lived("t1", "t2", "t3"));
    expect(tiedMovers(said, now).map((m) => [m.nome, m.filone, m.tappa])).toEqual([["Elio", "f1", "t4"], ["La maestra", "", ""]]);
    expect(JSON.stringify(now)).not.toContain("detta");
  });

  it("are read under their thread, and give theirs to who comes on stage", () => {
    const movers = moversOf(tiedMovers(said, threads).map((m) => ({ ...m, tappa: m.filone && "t3" })));
    const read = (w: Woven, present: string[] = []) => scriptText({ threads, w, list: [], present, age: () => 0, told: [], movers }).join("\n");
    expect(read(lived("t1"))).toContain("SI MUOVONO PER [f1]:\n- Elio (fuori scena, verso t3): vuole comprare il mulino per poco; adesso conta i sacchi vuoti");
    expect(read(lived("t1", "t2", "t3"), ["Elio"])).toContain("- Elio (in scena, la sua tappa è avvenuta");
    expect(read(lived("t1"))).not.toContain("maestra");
    expect(scriptText({ threads, w: {}, list: [], present: [], age: () => 0, told: [], movers: [{ name: "Elio", thread: "f1", beat: "t3" }] }).join("\n")).toContain("SI MUOVONO PER [f1], con i passi di <piani_png>: Elio (fuori scena, verso t3).");
    const elio = { nome: "Elio", stato: "aperto", ruolo: "trama" as const, porta_a: "ferma il carro" };
    expect(tied([elio], threads, lived("t1"), [], "", movers)[0]).toMatchObject({ thread: "f1", beat: "t3" });
    expect([unthreaded([elio], threads, []), unthreaded([elio], threads, [], movers)].map((x) => x === null)).toEqual([false, true]);
  });

  it("the clock of a thread does not strike before its climax", () => {
    const hunger = { id: "la_fame", nome: "La fame", passi_totali: 4 };
    expect([clockMost(threads, lived("t1"), hunger), clockMost(threads, lived("t1", "t2", "t3", "t4", "t5"), hunger), clockMost(threads, {}, { ...hunger, id: "x", nome: "Altro" })]).toEqual([3, 4, 4]);
  });
});

describe("the threads of a preparation", () => {
  it("reads them with one main thread and beats in order, whatever is missing", () => {
    expect(threads.map((t) => [t.id, t.ruolo, t.tappe.length])).toEqual([["f2", "secondario", 1], ["f1", "principale", 6]]);
    expect(main.tappe.map((b) => b.id)).toEqual(["t1", "t2", "t3", "t4", "t5", "t6"]);
    expect(ThreadsSchema.parse(undefined)).toEqual([]);
    expect(ThreadsSchema.parse([{ nome: "Uno", tappe: [{ cosa: "x" }] }, { nome: "Due", tappe: [{ cosa: "y" }] }]).map((t) => [t.id, t.ruolo])).toEqual([["f1", "principale"], ["f2", "secondario"]]);
    const scene = { id: "s1", titolo: "a", uscite: [] };
    expect(PrepSchema.parse({ dove_siamo: "qui", scene: [scene, { ...scene, id: "s2" }], scena_corrente: "s1" }).filoni).toEqual([]);
  });

  it("keeps what has happened when it is written again, and does not live it twice", () => {
    const next = ThreadsSchema.parse([{ id: "f1", nome: "Il mulino fermo", tappe: [
      { tipo: "aggancio", cosa: "La mugnaia Mirta chiede aiuto davanti a tutti: la macina si è fermata di notte" },
      { tipo: "ostacolo", cosa: "Il ponte è chiuso e Elio fa la guardia con due cani" }, { tipo: "climax", cosa: "La ruota riparte nel buio" },
    ] }]);
    const now = rewoven(threads, next, lived("t1", "t2"));
    expect(now[0]!.tappe.map((b) => [b.id, b.tipo])).toEqual([["t1", "aggancio"], ["t2", "indizio"], ["t3", "ostacolo"], ["t4", "climax"]]);
    expect(dutyOf(now, lived("t1", "t2"))!.beat.cosa).toContain("ponte");
    expect(threadsForPrep(threads, lived("t1")).join("\n")).toMatch(/FATTA, aggancio[\s\S]*da fare, indizio/);
  });
});

describe("room, then a nudge, then the world moves", () => {
  it("grows with the turns without a beat, and an idle turn counts twice", () => {
    const after = (n: number) => dutyOf(threads, turnsOf(n, lived("t1")))!.push;
    expect([0, 1, 2, 3, 4].map(after)).toEqual(["room", "room", "draw", "draw", "due"]);
    expect(woven(lived("t1"), threads, [], { idle: true }).quiet).toBe(2);
    // A step in a small plot is time well spent.
    expect(woven({ quiet: 2 }, threads, [{ thread: "f2", beat: "t1", turn: 3 }]).quiet).toBe(2);
    expect(woven({ quiet: 4 }, threads, [{ thread: "f1", beat: "t1", turn: 3 }]).quiet).toBe(0);
  });

  it("tells the planner what to do, and never the teller what is coming", () => {
    const text = (n: number, open: string[] = []) => threadForTurn(threads, turnsOf(n, lived("t1")), open).join("\n");
    expect(text(0)).toMatch(/PROSSIMA TAPPA \[t2\], indizio[\s\S]*SPAZIO AI GIOCATORI/);
    expect(text(3)).toMatch(/SERVE UNO STIMOLO[\s\S]*"stimolo"/);
    expect(text(5)).toContain("IL MONDO SI MUOVE DA SOLO");
    expect(text(0, ["a", "b", "c", "d"])).toContain("niente e nessuno di nuovo");
    const telling = paceForTelling(threads, lived("t1"));
    for (const secret of ["cuneo", "Mirta", "Elio", "diga"]) expect(telling).not.toContain(secret);
    expect(paceForTelling(threads, lived("t1", "t2", "t3", "t4"))).toContain("frasi brevi");
    expect([threadForTurn([], {}, []), paceForTelling([], {})]).toEqual([[], ""]);
  });

  it("prepares a twist without giving it away, and turns over what they believed", () => {
    const text = (...ids: string[]) => threadForTurn(threads, lived(...ids), []).join("\n");
    expect(text("t1")).toMatch(/SI PREPARA UNA SVOLTA[\s\S]*che il fabbro voglia rovinare Mirta[\s\S]*ruggine/);
    expect(text("t1")).not.toContain("per salvare chi dormiva");
    expect(text("t1", "t2", "t3")).toMatch(/IL COLPO DI SCENA ribalta/);
    expect(text("t1", "t2", "t3", "t4")).not.toContain("che il fabbro voglia");
  });

  it("keeps a climax open until it is known how it ends, and ends it soon, without the dice", () => {
    const at = (n: number) => turnsOf(n, lived("t1", "t2", "t3", "t4", "t5"));
    expect(dutyOf(threads, at(0))).toMatchObject({ open: true, push: "room" });
    expect(threadForTurn(threads, at(0), []).join("\n")).toMatch(/IL CLIMAX È APERTO[\s\S]*RITMO: climax/);
    expect(paceForTelling(threads, at(0))).toContain("frasi brevi");
    expect(threadForTurn(threads, at(2), []).join("\n")).toContain("SI CHIUDE IN QUESTO TURNO, senza altri tiri");
    const roll = [{ chi: "Ada", scopo: "per tenere ferma la ruota" }];
    expect(rolledAgain(roll, at(2), () => 9, dutyOf(threads, at(2)))).toContain("niente tiri in questo turno");
    expect(rolledAgain(roll, at(1), () => 9, dutyOf(threads, at(1)))).toBeNull();
    expect(dutyOf(threads, lived("t1", "t2", "t3", "t4"))!.open).toBe(false);
  });

  it("does not roll twice for what the dice have refused", () => {
    const w = woven(lived("t1"), threads, [], { lost: [{ who: "Ada Ferri", aim: "per nuotare contro corrente e prendere il garzone", turn: 5 }] });
    const go = (chi: string, scopo: string, ago: number) => rolledAgain([{ chi, scopo }], w, () => ago);
    expect(go("Ada", "nuotare ancora contro corrente fino al garzone", 3)).toContain("non si ritira");
    expect(go("Ada", "nuotare ancora contro corrente fino al garzone", 5)).toBeNull();
    // Somebody else, just after: the same wall. Later on, or for something else, they may.
    expect(go("Bruno Neri", "prendere il garzone contro corrente", 1)).toContain("Ada Ferri");
    expect(go("Bruno Neri", "prendere il garzone contro corrente", 3)).toBeNull();
    expect(go("Ada", "convincere Elio a lanciare una corda", 1)).toBeNull();
    expect(rolledAgain([], w, () => 1)).toBeNull();
  });

  it("does not make them wait in the scene for a beat of another hour", () => {
    const night = ThreadsSchema.parse([{ id: "f1", nome: "Il ballo", tappe: [{ tipo: "indizio", cosa: "Stanotte la campana suona da sola" }] }]);
    expect(threadForTurn(night, { quiet: 1 }, []).join("\n")).toContain('"guida" è "salto"');
    expect(threadForTurn(night, {}, []).join("\n")).not.toContain('"salto"');
  });

  it("asks for what is missing: the beat when it is due, the cause of what comes in when it is a nudge", () => {
    const said = (x: object) => StepSchema.parse(x);
    const duty = (n: number) => dutyOf(threads, turnsOf(n, lived("t1")));
    expect(beatMissing(duty(0), [], said({}))).toBeNull();
    expect(beatMissing(duty(3), [], said({ stimolo: "il garzone corre al mulino" }))).toContain("coerenza");
    expect(beatMissing(duty(3), [], said({ stimolo: "il garzone corre al mulino" }), [{ nome: "Il garzone", stato: "aperto", coerenza: "porta la cena alla mugnaia ogni sera" }])).toBeNull();
    expect(beatMissing(duty(3), [], said({ stimolo: "il garzone" }), [], [{ name: "Il garzone", why: "ha paura", leads: "il cuneo", since: 1 }])).toBeNull();
    expect(beatMissing(duty(5), [], said({}))).toContain("[t2]");
    expect(beatMissing(duty(5), [{ thread: "f1", beat: "t2", turn: 9 }], said({ id: "t2" }))).toBeNull();
    expect(beatMissing(null, [], said({}))).toBeNull();
  });
});

describe("the invitation that leads", () => {
  it("reads how the word is given back, whatever is written", () => {
    expect(["cambio scena", "SALTO", "boh", undefined].map((x) => GuideSchema.parse(x))).toEqual(["cambio_scena", "salto", "aperto", "aperto"]);
  });
  it("follows the answer to a proposal, changes way, and sees when they have been long in a place", () => {
    const go = (...guides: ("aperto" | "avanti" | "salto")[]) => guides.reduce<Woven>((w, guide) => woven(w, threads, [], { guide, place: "Mulino, sala della macina" }), {});
    expect(leadText({}, "Mulino")).toEqual([]);
    expect(leadText(go("aperto", "salto"), "Mulino").join()).toMatch(/HAI PROPOSTO un salto nel tempo[\s\S]*se hanno detto di sì/);
    expect(leadText(go("aperto", "aperto", "aperto"), "Mulino").join()).toContain("in un altro modo");
    expect(leadText(go("aperto", "avanti", "aperto", "avanti", "aperto"), "Il mulino, cortile").join()).toContain("da 5 turni");
    expect(leadText(go("aperto", "avanti", "aperto", "avanti", "aperto"), "La bottega")).toEqual([]);
    // Two roads, and then two roads again: this time a question that leaves everything open.
    expect(["Resti qui o scendi?", "«Il conto,» dice. Ada: paghi, o scappi?", "Che cosa fai?", "Scendi o no. Che cosa porti?", "Sali sul ponte?"].map(forked)).toEqual([true, true, false, false, false]);
    expect(leadText({}, "", "Ada, resti qui o scendi?").join()).toContain("ERA UN BIVIO");
    // Proposed a little ago: not again.
    expect(leadText(go("aperto", "avanti", "salto", "avanti", "aperto"), "Mulino")).toEqual([]);
  });
});

describe("the beats of a plan", () => {
  const say = (id: string, fatto = "", filone = "") => StepSchema.parse({ id, fatto, filone });
  it("counts one only if it can be read in what happens", () => {
    const seen = "Ada infila la mano nella ruota.\nTira fuori un cuneo di ferro con un marchio.";
    expect(stepsIn(say("t2", "Tira fuori un cuneo di ferro con un marchio"), threads, lived("t1"), seen, 7)).toEqual([{ thread: "f1", beat: "t2", turn: 7, fact: "Tira fuori un cuneo di ferro con un marchio" }]);
    expect(stepsIn(say("t2", "Il cuneo viene alla luce"), threads, lived("t1"), "Il vento muove le foglie del cortile.", 7)).toEqual([]);
    // Something else, even if it is there to be read, is not that beat.
    expect(stepsIn(say("t2", "Il vento muove le foglie del cortile"), threads, lived("t1"), "Il vento muove le foglie del cortile.", 7)).toEqual([]);
    expect(stepsIn(say("t2", seen, "Il mulino fermo"), threads, lived("t1"), seen, 7)).toHaveLength(1);
    expect(stepsIn(say("t1"), threads, lived("t1"), seen, 7)).toEqual([]);
    expect(stepsIn(say(""), threads, lived("t1"), seen, 7)).toEqual([]);
    expect(stepsIn(say("t1", "La ricevuta ha una firma", "f2"), threads, {}, "La ricevuta ha una firma che Bruno conosce bene.", 7)).toEqual([{ thread: "f2", beat: "t1", turn: 7, fact: "La ricevuta ha una firma" }]);
    // Copied from the script and never told: it did not happen, or it would be remembered as if it had.
    expect(stepsIn(say("t2", "Nella ruota c'è un cuneo di ferro con un marchio"), threads, lived("t1"), "Elio si siede sul muretto e accende la pipa.", 7)).toEqual([]);
  });
  it("leaves behind what the players have jumped over, moves its clock and ends", () => {
    const steps = stepsIn(say("t3", "Elio sbarra la strada con il carro"), threads, lived("t1"), "Elio sbarra la strada del mulino con il carro.", 7);
    expect(steps.map((s) => s.beat)).toEqual(["t2", "t3"]);
    const fronts = [{ id: "fronte.la_fame", nome: "La fame" }, { id: "fronte.altro", nome: "Altro" }];
    expect(clocksMoved(threads, steps, fronts)).toEqual(["fronte.la_fame"]);
    expect(clocksMoved(threads, [steps[0]!], fronts)).toEqual([]);
    const all = lived("t1", "t2", "t3", "t4", "t5", "t6");
    expect([spun(threads, lived("t1")), spun(threads, all), spun([], {})]).toEqual([false, true, false]);
    // The other thread leads meanwhile; with none left, the next one is to be written.
    expect(threadForTurn(threads, all, []).join("")).toContain("ADESSO CONDUCE IL FILONE");
    expect(threadForTurn(threads, { steps: [...all.steps!, { thread: "f2", beat: "t1", turn: 9 }] }, []).join("")).toContain("filone principale è finito");
  });
});

describe("who and what is on stage, and the thread it serves", () => {
  const list: Purpose[] = [
    { name: "Il vecchio organetto", why: "dà voce alla piazza", leads: "", since: 1, role: "sfondo" },
    { name: "Folla del mercato", why: "gente", leads: "", since: 1, role: "sfondo" },
    { name: "Orsola", why: "cerca il figlio", leads: "la mappa", since: 1 },
  ];
  const organ = { nome: "Il vecchio organetto", tipo: "oggetto", ruolo: "sottotrama", perche: "suona la musica di casa di Ada", coerenza: "il suonatore viene dal suo paese", porta_a: "Ada scopre chi la suonava",
    sottotrama: { domanda: "Chi la suonava?", posta: "un ricordo", tappe: ["Ada riconosce la melodia", "Il suonatore l'ha imparata da sua madre"] } };
  const read = (...scopi: object[]) => TurnPlanSchema.shape.scopi.parse(scopi);
  const play = "Mi avvicino all'organetto e giro la manovella";

  it("ties each one to a thread and a beat; not said, it stays as it was or it is the main one", () => {
    const go = (x: object, before = list, w = lived("t1")) => tied(read({ nome: "Il garzone", ruolo: "trama", ...x }), threads, w, before, "")[0]!;
    expect([go({ filone: "f2 t1" }), go({ filone: "Il mulino fermo, t3" }), go({ filone: "principale" }), go({})].map((x) => [x.thread, x.beat])).toEqual([["f2", "t1"], ["f1", "t3"], ["f1", "t2"], ["f1", "t2"]]);
    // A beat already lived is not where it leads.
    expect(go({ filone: "f1 t1" }).beat).toBe("t2");
    const before = updatePurposes([], { scopi: [go({ filone: "f2 t1", perche: "ha visto la ricevuta", porta_a: "la mostra a Bruno" })] }, 3);
    expect(before[0]).toMatchObject({ thread: "f2", beat: "t1" });
    expect(go({}, before).thread).toBe("f2");
    expect(updatePurposes(before, { scopi: read({ nome: "Il garzone" }) }, 5)[0]).toMatchObject({ thread: "f2", beat: "t1", since: 3 });
    // The background serves no thread, whatever is written.
    expect(go({ ruolo: "sfondo", filone: "f1 t2" }).thread).toBeUndefined();
    expect(updatePurposes(before, { scopi: read({ nome: "Il garzone", ruolo: "sfondo" }) }, 5)[0]).not.toHaveProperty("thread");
    expect(unthreaded(read({ nome: "Il garzone", ruolo: "trama" }, { nome: "Le reti", ruolo: "sfondo" }, { nome: "Orsola" }), threads, list)).toMatch(/manca il "filone" di Il garzone:/);
    expect([unthreaded(read({ nome: "Il garzone", filone: "f1" }), threads, list), unthreaded(read({ nome: "Il garzone" }), [], list)]).toEqual([null, null]);
  });

  it("is one document: the threads, and under each who is on stage for it", () => {
    const stage: Purpose[] = [...list, { name: "Elio", why: "non vuole nessuno al mulino", leads: "sbarra la strada", since: 4, fits: "abita lì accanto", thread: "f1", beat: "t3" }, { name: "Nota", why: "l'ha scritta Mirta", leads: "chiede aiuto", since: 2, thread: "f1", beat: "t1" }, { name: "Ricevuta", why: "è nel cassetto", leads: "la firma", since: 4, thread: "f2", beat: "t1" }];
    const script = (w: Woven, now: Thread[] = threads) => scriptText({ threads: now, w, list: stage, present: ["Elio", "Carla"], age: (n) => 5 - n, told: ["«Il mulino non riparte da solo, lo sapete.»"], touched: [], here: "Mulino" }).join("\n");
    expect(script(lived("t1"))).toMatch(/PROSSIMA TAPPA \[t2\][\s\S]*IN SCENA PER \[f1\]:\n- Elio: [^\n]*Porta a: sbarra la strada \(tappa t3\)\.\n- Nota: [^\n]*LA SUA TAPPA \[t1\] È AVVENUTA[\s\S]*IN SCENA PER \[f2\] «Il debito di Bruno»:\n- Ricevuta[\s\S]*SENZA FILONE[^\n]*\n- Orsola[\s\S]*SOLO SFONDO, mai al centro: Il vecchio organetto[\s\S]*Senza uno scopo scritto: Carla[\s\S]*GIÀ DETTO/);
    expect(script(lived("t1", "t2", "t3"))).toContain("adesso in disparte");
    expect(script({}, [])).not.toMatch(/FILONE|TAPPA/);
    expect(threadsForPrep(threads, lived("t1"), stage).join("\n")).toContain("In scena per lui: Elio (sbarra la strada)");
    expect(threadsView(threads, lived("t1"), stage).list.map((t) => t.stage)).toEqual([["Ricevuta"], ["Elio", "Nota"]]);
  });

  it("background a player touches is noticed, and its entry must say what it becomes", () => {
    expect(touchedIn(list, play)).toEqual(["Il vecchio organetto"]);
    expect(touchedIn(list, "Chiedo a Orsola del figlio")).toEqual([]);
    const names = ["Il vecchio organetto"];
    expect(undecided(names, [])).toContain("riscrivi la sua voce");
    expect(undecided(names, read({ nome: "Il vecchio organetto", ruolo: "sfondo" }))).toContain("riscrivi la sua voce");
    expect(undecided(names, read({ nome: "Il vecchio organetto", stato: "servito" }))).toBeNull();
    expect(undecided(names, read(organ))).toBeNull();
  });

  it("becomes a small plot with an end, two at most, and only if a player has turned to it", () => {
    expect(tied(read(organ), threads, {}, list, "Chiedo a Orsola del figlio")[0]).toMatchObject({ thread: "f1" });
    const bound = tied(read(organ), threads, {}, list, play);
    expect(bound[0]).toMatchObject({ thread: "f3", beat: "t2" });
    const w = decided({}, bound, touchedIn(list, play), 4);
    expect(w.born).toMatchObject([{ id: "f3", ruolo: "secondario", domanda: "Chi la suonava?", tappe: [{ id: "t1", tipo: "aggancio" }, { id: "t2", tipo: "conseguenza" }] }]);
    expect(w.steps).toEqual([{ thread: "f3", beat: "t1", turn: 4 }]);
    const now = threadsNow(threads, w);
    expect(now.map((t) => t.id)).toEqual(["f2", "f1", "f3"]);
    expect(threadForTurn(now, w, []).join("\n")).toContain("ed è breve");
    // On stage it is of the story now, tied to its own plot.
    const after = updatePurposes(list, { scopi: bound }, 4);
    expect(after.find((p) => p.name === "Il vecchio organetto")).toMatchObject({ thread: "f3", beat: "t2", since: 4, leads: "Ada scopre chi la suonava" });
    expect(after.find((p) => p.name === "Il vecchio organetto")).not.toHaveProperty("role");
    // Written again, it is not born again.
    expect(tied(read(organ), now, w, after, play)[0]).toMatchObject({ thread: "f3", beat: "t2" });
    expect(tied(read(organ), now, w, after, play)[0]).not.toHaveProperty("born");
    const two = decided(w, tied(read({ ...organ, nome: "La fontana" }), now, w, after, "Bevo alla fontana"), [], 5);
    expect(two.born).toHaveLength(2);
    expect(tied(read({ ...organ, nome: "Il pozzo" }), threadsNow(threads, two), two, after, "Guardo nel pozzo")[0]).not.toHaveProperty("born");
    expect(touchedText(["La fontana"], two)[0]).toContain("già abbastanza");
    // Over, it is gone; a preparation that takes it up has the last word.
    expect(threadsNow(threads, woven(w, now, [{ thread: "f3", beat: "t2", turn: 6 }])).map((t) => t.id)).toEqual(["f2", "f1"]);
  });

  it("closed quickly, it matters if they come back to it", () => {
    const w = decided({}, tied(read({ nome: "Il vecchio organetto", stato: "servito" }), threads, {}, list, play), touchedIn(list, play), 4);
    expect(w).toEqual({ closed: ["Il vecchio organetto"] });
    expect(touchedText(["Il vecchio organetto"], {})[0]).toContain("decidi adesso");
    expect(touchedText(["Il vecchio organetto"], w)[0]).toContain("a loro interessa");
  });
});
