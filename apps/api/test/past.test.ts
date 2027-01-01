import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { insertFact, undoFacts, undoSummaries, type FactRow } from "../src/match/memory";
import { addSummary, bringIn, chapters, conclude, recall, remember, synopsis, tidy, TidyOp, toTidy, turningPoints, wholePast, withdraw } from "../src/match/past";

// What has happened, the same in both games. Everything here is invented.
const inside = <T>(f: (sql: SqlStorage) => T) => runInDurableObject(env.MATCH.get(env.MATCH.newUniqueId()), (_i, st) => f(st.storage.sql));
const wanted = (query: string, over = {}) => ({ query, vec: null, model: null, turn: 100, about: [] as string[], party: ["Ada Ferri"], secrets: true, ...over });
const ROOM = { turning: 800, facts: 1_400, most: 40 };
const fact = (sql: SqlStorage, id: number) => sql.exec<FactRow>("SELECT * FROM facts WHERE id = ?", id).one();
const noise = (sql: SqlStorage, n: number, turn = 50) => { for (let i = 0; i < n; i++) remember(sql, { text: `Al mercato si parla del raccolto numero ${i}.`, weight: 2 }, turn + i); };

describe("the past of a match (match/past.ts)", () => {
  it("an open turning point is always there, whatever the scene and however old; the rest comes when it is called", () => inside((sql) => {
    remember(sql, { text: "Orsola tradì il gruppo e vendette la mappa.", about: ["Orsola"], weight: 5 }, 1);
    remember(sql, { text: "Mirta promise una barca ad Ada Ferri.", about: ["Mirta", "Ada Ferri"], weight: 3 }, 2);
    noise(sql, 90);
    const far = recall(sql, wanted("Compro del pane"), ROOM);
    expect(far.turning).toBe("- Orsola tradì il gruppo e vendette la mappa.");
    expect(far.facts).not.toContain("tradì");
    expect(far.facts).not.toContain("barca");
    expect(recall(sql, wanted("Chiedo della barca", { about: ["Mirta"] }), ROOM).facts).toContain("Mirta promise una barca");
  }));

  it("what is over leaves the turning points and can still be found; undoing the turn opens it again", () => inside((sql) => {
    const id = remember(sql, { text: "Orsola giurò vendetta al faro.", about: ["Orsola"], weight: 5 }, 1);
    expect(conclude(sql, [id, 999], 7)).toBe(1);
    noise(sql, 60);
    expect(recall(sql, wanted("Compro del pane"), ROOM).turning).toBe("");
    expect(recall(sql, wanted("Cerco Orsola", { about: ["Orsola"] }), ROOM).facts).toContain("vendetta al faro. (concluso)");
    undoFacts(sql, 7);
    expect(turningPoints(sql).map((f) => f.id)).toEqual([id]);
  }));

  it("too many turning points: the closest to the scene keep their place, in the order they happened", () => inside((sql) => {
    for (let i = 0; i < 40; i++) remember(sql, { text: `La città numero ${i} cadde in mano ai corsari di ponente dopo un lungo assedio.`, weight: 5 }, i + 1);
    remember(sql, { text: "Il sindaco Elio Conti affondò la flotta.", about: ["Elio Conti"], weight: 5 }, 3);
    const r = recall(sql, wanted("Parlo della flotta", { about: ["Elio Conti"] }), { turning: 200, facts: 200, most: 40 }, { ids: true });
    expect(r.turning).toContain("affondò la flotta");
    const ids = [...r.turning.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids.length).toBeGreaterThan(3);
  }));

  it("secrets only for the Master", () => inside((sql) => {
    remember(sql, { text: "Il guardiano è vivo.", weight: 5, secret: true }, 1);
    expect(recall(sql, wanted("guardiano", { secrets: false }), ROOM)).toMatchObject({ turning: "", facts: "" });
    expect(recall(sql, wanted("guardiano"), ROOM).turning).toContain("[segreto del Master]");
  }));

  it("the same thing twice is one fact, with the greater weight; undone, it weighs as before", () => inside((sql) => {
    const id = remember(sql, { text: "Mirta ha perso la lettera.", weight: 2 }, 1);
    expect(remember(sql, { text: "mirta ha perso la lettera", weight: 4 }, 5)).toBe(id);
    expect(fact(sql, id).importance).toBe(4);
    undoFacts(sql, 5);
    expect([fact(sql, id).importance, fact(sql, id).retracted]).toEqual([2, 0]);
    undoFacts(sql, 1);
    expect(fact(sql, id).retracted).toBe(1);
  }));

  it("closing a chapter weighs the facts again: only those shown, never the admin's; undone with its turn", () => inside((sql) => {
    const [a, b, c] = ["Il faro si spense.", "Ada trovò la chiave.", "Trovata la chiave da Ada."].map((text) => remember(sql, { text, weight: 3 }, 2)) as [number, number, number];
    const mine = insertFact(sql, { turn_id: 2, text: "Il porto è chiuso.", entities: [], keywords: [], importance: 5, visibility: "party", source: "admin" }, "it");
    const old = remember(sql, { text: "Piovve tutta la notte.", weight: 1 }, 1);
    const shown = toTidy(sql, 2, 4_000);
    expect(shown.text).toContain(`#${a} Il faro si spense. (importanza 3)`);
    expect(shown.ids.has(old)).toBe(false);
    const ops = [{ id: `#${a}`, importanza: 5 }, { id: b, concluso: true }, { id: c, doppione: true }, { id: mine, importanza: 1 }, { id: old, importanza: 5 }].map((x) => TidyOp.parse(x));
    tidy(sql, ops, shown.ids, 9);
    const now = () => [a, b, c, mine, old].map((id) => { const f = fact(sql, id); return [f.importance, f.closed_turn, f.retracted]; });
    expect(now()).toEqual([[5, null, 0], [3, 9, 0], [3, null, 1], [5, null, 0], [1, null, 0]]);
    undoFacts(sql, 9);
    expect(now()).toEqual([[3, null, 0], [3, null, 0], [3, null, 0], [5, null, 0], [1, null, 0]]);
  }));

  it("chapters: in order, the newest first to fit, and the old one the scene calls back", () => inside((sql) => {
    addSummary(sql, "chapter", "Nella grotta delle lampade il gruppo incontrò Mirta.", 1, 10);
    for (let i = 1; i < 12; i++) addSummary(sql, "chapter", `Il gruppo attraversò la valle numero ${i} e dormì in una locanda lungo la strada maestra.`, i * 10 + 1, i * 10 + 10);
    const some = chapters(sql, 150, { query: "torno alla grotta delle lampade" });
    expect(some.split("\n")[0]).toContain("Turni 1–10: Nella grotta");
    expect(some.split("\n").at(-1)).toContain("numero 11");
    expect(chapters(sql, 150)).not.toContain("grotta");
    expect(chapters(sql, 9_999, { skipLast: true }).split("\n")).toHaveLength(11);
    undoSummaries(sql, 120);
    expect(chapters(sql, 9_999)).not.toContain("numero 11");
  }));

  it("a memory of before comes in once; gone back to, it keeps what it already had", () => inside((sql) => {
    const old = { summary: "Ada cerca le lampade.", episodes: ["Ada ha perlustrato il molo."], facts: ["Le lampade sono sparite", "Orsola mente"] };
    bringIn(sql, old);
    const shown = toTidy(sql, 99, 4_000);
    expect(shown.ids.size).toBe(2);
    tidy(sql, [TidyOp.parse({ id: [...shown.ids][1], importanza: 5 })], shown.ids, 9);
    expect(toTidy(sql, 99, 4_000).ids.size).toBe(1);
    remember(sql, { text: "Mirta è partita.", weight: 3 }, 10);
    addSummary(sql, "synopsis", "Un'altra storia.", 1, 10);
    bringIn(sql, old);
    expect(sql.exec("SELECT text, importance FROM facts WHERE retracted = 0 ORDER BY id").toArray()).toEqual([{ text: "Le lampade sono sparite", importance: 3 }, { text: "Orsola mente", importance: 5 }]);
    expect([synopsis(sql), chapters(sql, 900)]).toEqual(["Ada cerca le lampade.", "- Ada ha perlustrato il molo."]);
  }));

  it("the wide calls get the heaviest first; the admin's withdrawal is undone with its turn", () => inside((sql) => {
    const id = remember(sql, { text: "Il ponte crollò.", weight: 4 }, 1);
    noise(sql, 30);
    expect(wholePast(sql, { turning: 100, facts: 30, most: 400, chapters: 0, relations: 0 }).facts).toContain("Il ponte crollò");
    expect(withdraw(sql, id, 80)!.text).toBe("Il ponte crollò.");
    expect(withdraw(sql, id, 80)).toBeNull();
    undoFacts(sql, 80);
    expect(fact(sql, id).retracted).toBe(0);
  }));
});
