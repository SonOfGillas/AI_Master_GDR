import { describe, expect, it } from "vitest";

import { agendaMovers, agendasDue, agendasToWorld, beatActed, initiativeLines, invites, isIdle, nextNpcPlans, nobodyActs, NPC_PLAN_PREFIX, renderCharacters, renderNpcPlans, safeInvite, samePerson, withInvite } from "../src/match/npcs";
import { ThreadsSchema } from "../src/match/threads";
import { narratorPlan, parseTurnPlan, type TurnPlan } from "../src/match/planner";
import { told } from "../src/match/repeats";
import { withholdSpoilers } from "../src/match/spoilers";

// Riccardo, 23/12/2026: NPCs have plans and act on them; every answer ends inviting the players. All invented.
const plan = (over: object): TurnPlan => {
  const r = parseTurnPlan({ valutazione: { esito: "procedi" }, battute: [{ testo: "Il guardiano apre un cassetto.", condizione: "sempre" }], stile: {}, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const lever = { chi: "Bruno", ruolo: "aiuta", vuole: "uscire vivo dal faro", fa: "Infila il remo nella botola e fa leva", cosa_cambia: "La botola si apre di un palmo", prossimo_passo: "scendere per primo" };

describe("NPCs with a plan of their own", () => {
  it("tells a gesture from an initiative", () => {
    for (const w of ["Guarda l'orologio e lo richiude", "Resta sulla porta, le spalle al muro", "tiene d'occhio la strada", "Si volta verso la finestra", "Annuisce", "Riapre l'orologio, legge l'ora e lo richiude", ""]) expect(isIdle(w), w).toBe(true);
    for (const w of ["Distrae il guardiano con una domanda sulle maree", "Si alza e va alla botola", "Infila il remo nella botola e fa leva", "Si ferma e apre la porta della cisterna", "Traduce la riga incisa"]) expect(isIdle(w), w).toBe(false);
  });

  it("refuses a plan where nobody does anything, but not when the players must roll or nobody is there", () => {
    const here = ["Bruno Neri"];
    expect(nobodyActs(plan({}), here, [], [])).toContain("Bruno Neri");
    expect(nobodyActs(plan({ iniziative: [{ ...lever, fa: "Guarda l'orologio" }] }), here, [], [])).toContain("non fa niente di utile");
    expect(nobodyActs(plan({ iniziative: [lever] }), here, [], [])).toBeNull();
    // The same thing again.
    expect(nobodyActs(plan({ iniziative: [lever] }), here, told([lever.fa]), [])).not.toBeNull();
    // What it changes is already known.
    expect(nobodyActs(plan({ iniziative: [lever] }), here, [], told(["La botola si apre di un palmo."]))).not.toBeNull();
    expect(nobodyActs(plan({ richieste_tiro: [{ chi: "Ada", prova: "Persuade" }] }), here, [], [])).toBeNull();
    expect(nobodyActs(plan({}), [], [], [])).toBeNull();
    expect(nobodyActs(plan({ png: [{ nome: "Orsola" }] }), [], [], [])).toContain("Orsola");
  });

  it("remembers aims and what was done, and says who has been still", () => {
    const party = ["Bruno Neri", "Carla Blu"];
    const first = nextNpcPlans({}, plan({ iniziative: [{ ...lever, prova: "n1" }] }), { n1: false }, party, 4);
    const bruno = first[`${NPC_PLAN_PREFIX}bruno_neri`]!;
    expect(bruno).toMatchObject({ nome: "Bruno Neri", vuole: "uscire vivo dal faro", prossimo: "scendere per primo", turno: 4 });
    expect(bruno.fatto[0]).toContain("(non riuscito)");
    const text = renderNpcPlans(first, party, 8);
    expect(text).toContain("FERMO DA 4 TURNI");
    expect(text).toContain("Carla Blu (PNG del party): non ha ancora uno scopo suo");
    // An aim left out stays; only the last three things are kept; a stranger is forgotten in time.
    let world: Record<string, unknown> = { ...first, [`${NPC_PLAN_PREFIX}orsola`]: { nome: "Orsola", vuole: "x", prossimo: "", fatto: [], turno: 1 } };
    for (let t = 5; t < 9; t++) world = { ...world, ...nextNpcPlans(world, plan({ iniziative: [{ chi: "Bruno", fa: `fa la cosa ${t}` }] }), {}, party, t) };
    expect(world[`${NPC_PLAN_PREFIX}bruno_neri`]).toMatchObject({ vuole: "uscire vivo dal faro", fatto: ["fa la cosa 6", "fa la cosa 7", "fa la cosa 8"] });
    expect(nextNpcPlans(world, plan({}), {}, party, 20)).toEqual({ [`${NPC_PLAN_PREFIX}orsola`]: null });
  });

  it("the narrator reads the branch that happened; a bad item does not spoil the plan", () => {
    const p = plan({ iniziative: [{ ...lever, prova: "n1", se_fallisce: "il remo si spezza" }, { chi: "" }, "x"], invito: "La botola è aperta. Che cosa fa Ada?" });
    expect(p.iniziative).toHaveLength(1);
    expect(initiativeLines(p, { n1: true })[0]).toContain("La botola si apre di un palmo");
    expect(initiativeLines(p, { n1: false })[0]).toContain("NON RIESCE: il remo si spezza");
    expect(narratorPlan(p, { n1: false })).not.toContain("si apre di un palmo");
    expect(narratorPlan(p, {})).toContain("INVITO A GIOCARE");
    // With a roll to make, the roll is the invitation; and an initiative does not give away its answer.
    const q = plan({ invito: "Che cosa fa Ada?", richieste_tiro: [{ chi: "Ada", prova: "Spot Hidden", scopo: "per guardare la botola", scoperta: "sotto la botola dorme il fratello del guardiano" }], iniziative: [{ ...lever, fa: "Chiama il fratello del guardiano che dorme sotto la botola" }] });
    withholdSpoilers(q, "Ada guarda la botola.");
    expect(q.iniziative).toHaveLength(0);
    expect(narratorPlan(q, {})).not.toContain("INVITO A GIOCARE");
  });
});

describe("the answer ends inviting to play", () => {
  it("adds the invitation only when it is missing", () => {
    expect(invites("«Vieni o no?»")).toBe(true);
    expect(withInvite("Bruno tende la mano. Che cosa fai?", ["Ada"])).toBe("Bruno tende la mano. Che cosa fai?");
    expect(withInvite("Il vento cala.", ["ADA FERRI"])).toBe("Il vento cala.\n\nChe cosa fa Ada Ferri?");
    expect(withInvite("Il vento cala.", ["Ada", "Bruno"])).toBe("Il vento cala.\n\nChe cosa fate?");
    // Cut by the limit: whole sentences only.
    expect(safeInvite("Le chiavi sono sul banco. Il guardiano torna e vi met…", [], "", ["Ada"])).toBe("Le chiavi sono sul banco. Che cosa fa Ada?");
  });

  it("never tells what the players do not know", () => {
    const secrets = ["Il guardiano nasconde il fratello nella cisterna"];
    const known = "Il guardiano posa le chiavi sul banco.";
    expect(safeInvite("Le chiavi sono sul banco. Che cosa fa Ada?", secrets, known, ["Ada"])).toBe("Le chiavi sono sul banco. Che cosa fa Ada?");
    expect(safeInvite("Il fratello è nella cisterna: scendete?", secrets, known, ["Ada"])).toBe("Che cosa fa Ada?");
    expect(safeInvite("Le chiavi sono sul banco.", secrets, known, ["Ada"])).toBe("Le chiavi sono sul banco. Che cosa fa Ada?");
  });
});

describe("agendas: every character plays to win", () => {
  const party = ["Bruno Neri"];
  const step = (passo: string, entro = "", traccia = "") => ({ passo, entro, traccia });
  const plot = agendasToWorld({ agende: [
    { nome: "Orsola, la custode", carattere: "Parla piano", obiettivo: "Far sparire il registro", dove: "in cantina", piano: [step("Brucia il registro", "1931-03-03T18:00", "odore di carta bruciata"), step("Scappa con la barca", "1931-03-03T21:00", "la barca non c'è più")] },
    { nome: "Bruno Neri", obiettivo: "non è dei suoi", piano: [step("x")] }, { nome: "senza piano", obiettivo: "y", piano: [] },
  ] }, "trama", {}, party, 5, "1931-03-03T17:00") as Record<string, any>;

  it("keeps only valid agendas of the right people", () => {
    expect(Object.keys(plot)).toEqual(["piani_png.orsola_la_custode"]);
    const mine = agendasToWorld({ agende: [{ nome: "Bruno", carattere: "Burbero", obiettivo: "Ritrovare la barca", contrasto: "terrebbe per sé la mappa", piano: [step("Cerca la mappa"), step("Va al molo")] }] }, "party", {}, party, 5);
    expect(mine["piani_png.bruno_neri"]).toMatchObject({ nome: "Bruno Neri", tipo: "party", vuole: "Ritrovare la barca" });
    const text = renderNpcPlans({ ...plot, ...mine }, party, 6, { short: true, present: [] });
    expect(text).toContain("ADESSO: Cerca la mappa");
    expect(text).toContain("Contro i PG: terrebbe per sé la mappa");
    expect(text).not.toContain("Orsola"); // in a fight elsewhere
    expect(renderNpcPlans({ ...plot, ...mine }, party, 6)).toContain("Orsola, la custode (PNG della trama)");
    // The narrator gets the voice, not the aim.
    expect(renderCharacters({ ...plot, ...mine }, ["Orsola"])).toBe("- Orsola, la custode: Parla piano");
  });

  it("goes on by itself when its time is over, unless the players stop it or are there", () => {
    const go = (w: object, p: TurnPlan, now: string, present: string[] = []) => ({ ...w, ...nextNpcPlans(w as Record<string, unknown>, p, {}, party, 6, { now: `1931-03-03T${now}`, present }) }) as Record<string, any>;
    const k = "piani_png.orsola_la_custode";
    expect(renderNpcPlans(plot, party, 6)).toContain("ADESSO: Brucia il registro, finisce martedì 3 marzo 1931, ore 18:00");
    expect(go(plot, plan({}), "17:59")[k].agenda.piano[0].fatto).toBe(false);
    expect(go(plot, plan({}), "18:30", ["Orsola"])[k].agenda.piano[0].fatto).toBe(false);
    const w = go(plot, plan({}), "18:00");
    expect(w[k].agenda.piano.map((x: any) => x.fatto)).toEqual([true, false]);
    expect(w[k].fatto[0]).toContain("odore di carta bruciata");
    expect(renderNpcPlans(w, party, 7)).toContain("ADESSO: Scappa con la barca");
    // The players slept: everything has happened.
    expect(go(plot, plan({}), "23:00")[k].agenda.piano.every((x: any) => x.fatto)).toBe(true);
    const stopped = go(w, plan({ fuori_scena: [{ chi: "Orsola", fa: "Trova il molo sorvegliato", bloccato: "Ada le ha preso i remi" }] }), "19:00");
    expect(stopped[k].blocco).toBe("Ada le ha preso i remi");
    expect(agendasDue(stopped, [], 7, true)).toEqual(["trama"]);
    expect(go(w, plan({ fuori_scena: [{ chi: "Orsola", fa: "Prende la barca e salpa", passo_compiuto: true }] }), "19:00")[k].agenda.piano[1].fatto).toBe(true);
    // The Master's secret does not reach the narrator.
    expect(narratorPlan(plan({ fuori_scena: [{ chi: "Orsola", fa: "Salpa di nascosto" }] }), {})).not.toContain("Salpa");
  });

  it("gives the minor ones a small agenda, read only when they are there or talked about", () => {
    const w = agendasToWorld({ agende: [], secondari: [{ nome: "Il venditore di pesce", carattere: "Chiacchierone", vuole: "Vendere le ultime sardine", reazione: "se comprano racconta, se lo pressano chiude il banco" }, { nome: "Bruno", vuole: "x" }] }, "trama", plot, party, 6, "1931-03-03T17:00") as Record<string, any>;
    expect(Object.keys(w)).toEqual(["piani_png.il_venditore_di_pesce"]); // and Orsola's agenda is not lost
    expect(renderNpcPlans(w, [], 7)).toBe("");
    expect(renderNpcPlans(w, [], 7, { named: ["venditore di pesce"] })).toContain("(PNG secondario): vuole Vendere le ultime sardine. Carattere: Chiacchierone Con i PG: se comprano racconta");
    expect(renderNpcPlans(w, [], 7, { short: true, present: ["Il venditore di pesce"] })).toContain("chiude il banco");
    expect(renderCharacters(w, ["Il venditore di pesce"])).toBe("- Il venditore di pesce: Chiacchierone");
    expect(agendasDue({ ...plot, ...w }, [], 6, true)).toEqual([]);
    // Someone invented in play keeps the first aim given.
    const met = nextNpcPlans({}, plan({ png: [{ nome: "Tilde", obiettivo: "finire il turno", tono: "secca", reazione: "se insistono chiama il padrone" }] }), {}, party, 7);
    expect(met["piani_png.tilde"]).toMatchObject({ vuole: "finire il turno", mini: { reazione: "se insistono chiama il padrone" } });
    expect(nextNpcPlans(met, plan({ png: [{ nome: "Tilde", obiettivo: "altro" }] }), {}, party, 30)).toEqual({});
  });

  it("asks for new agendas when missing, over or old, without paying at every turn", () => {
    expect(agendasDue({}, party, 5, true)).toEqual(["party", "trama"]);
    expect(agendasDue({}, party, 6, false, { party: 5 })).toEqual([]);
    expect(agendasDue({}, party, 8, false, { party: 5 })).toEqual(["party"]);
    expect(agendasDue(plot, [], 6, true)).toEqual([]);
    expect(agendasDue(plot, [], 13, true)).toEqual(["trama"]);
  });

  it("moves for the threads of the story, and never ahead of them", () => {
    const threads = ThreadsSchema.parse([{ id: "f1", ruolo: "principale", nome: "Il registro", tappe: [
      { tipo: "indizio", cosa: "Nel registro della dogana manca una pagina" }, { tipo: "climax", cosa: "Orsola affonda la barca con il registro a bordo, davanti al molo" }, { tipo: "conseguenza", cosa: "Il porto sa tutto" },
    ] }, { id: "f2", nome: "La lanterna", tappe: [{ cosa: "La lanterna del molo è rotta" }] }]);
    const k = "piani_png.orsola", hour = (h: string) => `1931-03-03T${h}`;
    const said = { nome: "Orsola", obiettivo: "Far sparire il registro", filone: "f1", piano: [
      { passo: "Nota che nel registro della dogana manca una pagina", entro: hour("17:30") },
      { passo: "Carica il registro sulla barca", entro: hour("18:00") }, { passo: "Affonda la barca con il registro", entro: hour("19:00"), tappa: "t2" }, { passo: "Scappa dai campi", entro: hour("20:00") }] };
    const w0 = { steps: [{ thread: "f1", beat: "t1", turn: 4 }] };
    const write = (x: object) => agendasToWorld({ agende: [x] }, "trama", {}, [], 5, hour("17:00"), undefined, { threads, w: w0 }) as Record<string, any>;
    const plot = write(said);
    // What has already happened is nobody's next step.
    expect(plot[k].agenda.piano.map((x: any) => x.passo)).toEqual(["Carica il registro sulla barca", "Affonda la barca con il registro", "Scappa dai campi"]);
    expect([write({ ...said, filone: "" })[k].agenda.filone, write({ ...said, filone: "sfondo" })[k].agenda.filone]).toEqual(["f1", ""]);
    const go = (w: object, p: TurnPlan, at: string, o: object = {}) => ({ ...w, ...nextNpcPlans(w as Record<string, unknown>, p, {}, [], 6, { now: hour(at), weave: { threads, w: w0 }, ...o }) }) as Record<string, any>;
    const done = (w: Record<string, any>) => w[k].agenda.piano.map((x: any) => x.fatto);
    // The hours go by: the step that is a beat waits for it, and so does what comes after.
    const night = go(plot, plan({}), "23:00");
    expect(done(night)).toEqual([true, false, false]);
    expect(renderNpcPlans(night, [], 7, { weave: { threads, w: w0 } })).toMatch(/per il filone \[f1\].*Affonda la barca.*È LA TAPPA \[t2\]/);
    expect(agendaMovers(night, { threads, w: w0 })).toEqual([{ name: "Orsola", thread: "f1", beat: "t2" }]);
    // Nor is it done because the plan says so, off stage; on stage the beat happens with it.
    expect(done(go(night, plan({ fuori_scena: [{ chi: "Orsola", fa: "Affonda la barca con il registro", passo_compiuto: true }] }), "23:00"))).toEqual([true, false, false]);
    const acted = plan({ iniziative: [{ chi: "Orsola", fa: "Affonda la barca con il registro", cosa_cambia: "Il registro è in fondo al porto", passo_compiuto: true }] });
    expect(beatActed(acted, night, { threads, w: w0 })).toMatchObject({ id: "t2", filone: "f1" });
    expect(beatActed(acted, plot, { threads, w: w0 })).toBeNull(); // it was not that step yet
    // The beat has come by another way: the steps that led to it are behind.
    expect(done(go(plot, plan({}), "17:10", { weave: { threads, w: { steps: [...w0.steps, { thread: "f1", beat: "t2", turn: 6 }] } } }))).toEqual([true, true, false]);
    // On stage for another thread, the agenda goes there too.
    expect(go(plot, plan({}), "17:10", { stage: [{ nome: "Orsola", thread: "f2" }] })[k].agenda).toMatchObject({ filone: "f2", piano: [{ tappa: "" }, { tappa: "" }, { tappa: "" }] });
  });

  it("takes a step as done when it is what they do, and does not write the same thing twice", () => {
    const k = "piani_png.orsola_la_custode";
    const away = (fa: string, w: object = plot) => nextNpcPlans(w as Record<string, unknown>, plan({ fuori_scena: [{ chi: "Orsola", fa, passo_compiuto: true }] }), {}, party, 6, { now: "1931-03-03T17:10" }) as Record<string, any>;
    const first = away("Scrive una lettera a sua sorella");
    expect(first[k].agenda.piano[0].fatto).toBe(false);
    expect(away("Scrive una lettera a sua sorella.", first)[k].fatto).toHaveLength(1);
    expect(away("Brucia il registro nella stufa")[k].agenda.piano[0].fatto).toBe(true);
  });

  it("is written again when the threads have new beats", () => {
    expect([agendasDue(plot, [], 6, true, {}, true), agendasDue(plot, [], 6, true, { trama: 5 }, true), agendasDue(plot, [], 6, false, {}, true)]).toEqual([["trama"], [], []]);
  });

  it("wants a companion to act, not only the people they meet", () => {
    const p = plan({ iniziative: [{ chi: "Orsola", fa: "Chiude la porta a chiave", cosa_cambia: "Siete dentro" }] });
    expect(nobodyActs(p, party, [], [])).toContain("agisce solo Orsola");
    expect(nobodyActs(p, [], [], [])).toBeNull();
  });

  it("does not take two people for one", () => {
    expect(samePerson("Dr. Bruno Neri", "Neri")).toBe(true);
    expect(samePerson("L'uomo del porto", "L'uomo in nero")).toBe(false);
    expect(samePerson("Dottor Verdi", "Dottor Neri")).toBe(false);
  });
});
