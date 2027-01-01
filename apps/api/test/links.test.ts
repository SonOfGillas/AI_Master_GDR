import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { afterTurn, hooksForPrep, hooksForTurn, NO_DRIFT, PlotSchema, rescued, RescueSchema } from "../src/match/hooks";
import { beatsToFacts, forTheLongTerm, livedNow, livedText, threadOfText } from "../src/match/links";
import { quantize } from "../src/retrieval/vectors";
import { searchFacts, undoFacts, type FactRow } from "../src/match/memory";
import { remember, turningPoints } from "../src/match/past";
import { PrepSchema, renderPrepForTurn } from "../src/match/prep";
import { MasterPlanSchema, renderLongTermForTurn } from "../src/match/turn";
import { rewoven, StepSchema, stepsIn, ThreadsSchema, tiedMovers, tiedRefs, woven, type Woven } from "../src/match/threads";
import type { WorldMap } from "../src/games/pokerole/map";
import { errandsText } from "../src/games/pokerole/roads";

// One story, whoever keeps it (match/links.ts): a beat of the threads reaches every other mechanic. All invented.

const inside = <T>(f: (sql: SqlStorage) => T) => runInDurableObject(env.MATCH.get(env.MATCH.newUniqueId()), (_i, st) => f(st.storage.sql));
const threads = ThreadsSchema.parse([{ id: "f1", ruolo: "principale", nome: "Il mulino fermo", tappe: [
  { tipo: "indizio", cosa: "Nella ruota del mulino c'è un cuneo di ferro con un marchio" },
  { tipo: "svolta", cosa: "Il cuneo l'ha messo Mirta, per salvare chi dormiva sotto la ruota" },
  { tipo: "climax", cosa: "La diga cede e la ruota riparte con qualcuno sotto" },
] }]);
const step = (id: string, fatto: string, w: Woven, turn: number) => stepsIn(StepSchema.parse({ filone: "f1", id, fatto }), threads, w, fatto, turn);
const all = (sql: SqlStorage) => sql.exec<FactRow>("SELECT * FROM facts WHERE retracted = 0 ORDER BY id").toArray();

describe("a long match", () => {
  it("looks among more facts than the database takes variables", () => inside((sql) => {
    for (let i = 0; i < 130; i++) remember(sql, { text: i < 50 ? `Ada conta le barche al molo numero ${i}x` : i < 100 ? `Bruno lucida la lanterna del faro numero ${i}x` : `Carla pesa il pane numero ${i}x`, weight: 2 }, i + 1);
    const vec = [1, ...Array.from({ length: 7 }, () => 0)];
    sql.exec("UPDATE facts SET emb = ?, emb_model = 'prova' WHERE id <= 50", new Int8Array(quantize(vec).q).buffer);
    expect(all(sql)).toHaveLength(130);
    expect(searchFacts(sql, { query: "lanterna faro", queryVec: vec, model: "prova", lang: "it", currentTurn: 131, entities: [], includeGm: true })).toHaveLength(30);
  }));
});

describe("a beat that happens is known everywhere", () => {
  it("memory: it becomes a fact with its weight, and one already written only takes the weight", () => inside((sql) => {
    let w: Woven = {};
    const go = (id: string, fact: string, turn: number, said?: string) => {
      const steps = step(id, fact, w, turn);
      w = woven(w, threads, steps);
      if (said) remember(sql, { text: said, weight: 2 }, turn);
      beatsToFacts(sql, { threads, w }, turn, ["Mirta", "ELIO CONTI"]);
      return steps;
    };
    go("t1", "Ada sfila dalla ruota del mulino un cuneo di ferro con un marchio.", 1);
    expect(all(sql).map((f) => [f.importance, f.source])).toEqual([[4, "filo:f1 t1"]]);
    const turn = go("t2", "Mirta confessa: il cuneo l'ha messo lei, per salvare chi dormiva sotto la ruota.", 2, "Mirta ha messo il cuneo per salvare chi dormiva sotto la ruota.");
    expect(all(sql)).toHaveLength(2);
    expect(turningPoints(sql).map((f) => f.source)).toEqual(["filo:f1 t2"]);
    expect(livedText(sql)).toEqual(["- [f1] Ada sfila dalla ruota del mulino un cuneo di ferro con un marchio.", "- [f1] Mirta ha messo il cuneo per salvare chi dormiva sotto la ruota."]);
    // The long term had planned this one; the climax, and what nobody had planned, make it think again.
    expect([forTheLongTerm(turn, threads, true), forTheLongTerm([], threads, true), forTheLongTerm([], threads, false)]).toEqual([null, "unforeseen", null]);
    const last = go("t3", "La diga cede e la ruota riparte con Elio sotto.", 3);
    expect(forTheLongTerm(last, threads, false)).toBe("climax");
    // The thread is over: its turning point is still true, and no longer in front at every turn. Undone, all as before.
    expect(turningPoints(sql).map((f) => f.source)).toEqual(["filo:f1 t3"]);
    expect(JSON.parse(all(sql).at(-1)!.entities_json)).toEqual(["ELIO CONTI"]);
    undoFacts(sql, 3);
    expect(turningPoints(sql).map((f) => f.source)).toEqual(["filo:f1 t2"]);
  }));

  it("memory: what the players have jumped over leaves no fact", () => inside((sql) => {
    const steps = step("t3", "La diga cede e la ruota riparte con Elio sotto.", {}, 1);
    beatsToFacts(sql, { threads, w: woven({}, threads, steps) }, 1);
    expect(steps).toHaveLength(3);
    expect(all(sql).map((f) => f.source)).toEqual(["filo:f1 t3"]);
  }));

  it("missed hooks: a beat is a step forward whatever the plan says, and brings back what had been missed", () => {
    const d = afterTurn({ ...NO_DRIFT, still: 3 }, PlotSchema.parse({ passo: "fermo", perso: "Il cuneo di ferro nella ruota" }), 1);
    expect(hooksForPrep(d, (x) => threadOfText(x, threads)).join()).toContain("[a1] (filone f1)");
    const back = rescued(d, RescueSchema.parse({ agganci: [{ id: "a1", decisione: "recupera", come: "Lo porta il garzone" }], evento: "Il garzone corre da loro con il cuneo", tappa: "f1 t1" }));
    expect(hooksForTurn(back).join("\n")).toContain("È il modo in cui arriva la tappa [f1 t1]");
    const steps = step("t1", "Il garzone porta il cuneo di ferro con un marchio, era nella ruota del mulino.", {}, 2);
    const after = afterTurn(back, PlotSchema.parse({ passo: "fermo", perso: "Il cuneo di ferro nella ruota" }), 2, livedNow(steps, threads));
    expect([after.still, after.push, after.hooks.map((h) => h.state)]).toEqual([0, null, ["recuperato"]]);
  });

  it("scenes: a secret is closed until its beat, and the ids follow the beats when they are counted again", () => {
    const w: Woven = { steps: [{ thread: "f1", beat: "t1", turn: 1 }] };
    const raw = { id: "s1", titolo: "Il mulino", segreti: ["f1 t1: chi ha messo il cuneo", "f1 t9: un nome", "il resto"], tappe: ["f1 t1", "f9 t1"], uscite: [] };
    const prep = PrepSchema.parse({ dove_siamo: "Al mulino", scene: [raw, { id: "s2", titolo: "La diga" }], scena_corrente: "s1", aggancio: { evento: "x", tappa: "[f1 t2]" },
      filoni: [{ id: "f1", nome: "Il mulino fermo", tappe: [{ id: "t1", tipo: "svolta", cosa: "Mirta confessa davanti al fabbro" }, { id: "t2", tipo: "climax", cosa: "La diga cede nel buio" }] }] });
    prep.filoni = rewoven(threads, prep.filoni, w);
    tiedRefs(prep, prep.filoni);
    tiedMovers([], prep.filoni);
    expect(prep.scene[0]!.segreti).toEqual(["f1 t2: chi ha messo il cuneo", "un nome", "il resto"]);
    expect([prep.scene[0]!.tappe, prep.aggancio?.tappa]).toEqual([["f1 t2"], "f1 t3"]);
    const read = (x: Woven) => renderPrepForTurn(prep, prep.scene[0]!, { woven: x });
    expect(read(w)).toContain("Segreti da non rivelare ancora:\n- f1 t2: chi ha messo il cuneo");
    expect(read(w)).toContain("Tappe che possono succedere qui: [f1 t2]");
    const open = read({ steps: [...w.steps!, { thread: "f1", beat: "t2", turn: 2 }] });
    expect(open).toContain("Non più segreto, è già venuto fuori:\n- f1 t2: chi ha messo il cuneo");
    expect(open).not.toContain("Tappe che possono");
  });

  it("the long term says which thread each player's own story feeds; an errand says which it serves", () => {
    const plan = MasterPlanSchema.parse({ fili_pg: [{ pg: "Ada", filone: "f1", filo: "x", prossimo_aggancio: "La zia conosceva Mirta" }] });
    expect(renderLongTermForTurn(plan, ["Ada"])).toContain("Aggancio per Ada [f1]: La zia");
    const road: WorldMap = { here: 1, links: [], areas: [{ id: 1, name: "Sentiero alto", habitat: "bosco" as never, x: 0, y: 0, seen: true, spots: [], people: [], wild: [], road: { wild: [], people: [], secret: null, mission: { title: "La macina", who: "Elio", ask: "portare una macina", done: "la macina è al mulino", item: null, state: "nascosta", thread: "f1" } } }] };
    expect(errandsText(road).join()).toContain("Serve il filone [f1]");
  });
});
