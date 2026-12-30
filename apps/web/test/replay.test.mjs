import assert from "node:assert/strict";
import { test } from "node:test";

import { after, attacks, begin, castOf, follow, next, script, skip, stay } from "../src/pages/pokerole/replay.js";

const mine = { id: "a", name: "Fumo", hp: { now: 3, max: 6 }, types: [], badges: [], acts: 1 };
const foe = { id: "f1", name: "Granchione", hp: 60, types: [], badges: [], acts: 0 };
const battle = (seq, log, over = {}) => ({
  id: "x", seq, team: 0, round: 1, log, over: null,
  me: { name: "Ada", actives: ["a"], mons: [mine], human: null, field: [], ...over.me }, foe: { name: "Bruno", trainer: true, actives: [foe], ...over.foe }, allies: [],
});
const L = (step, kind, text, more = {}) => ({ step, kind, text, round: 1, ...more });

test("the lines after the last choice are played one by one, and the bars follow", () => {
  const first = battle(1, [L(1, "round", "Round 1")], { me: { mons: [{ ...mine, hp: { now: 6, max: 6 } }] }, foe: { actives: [{ ...foe, hp: 100 }] } });
  let st = begin(first, false);
  assert.equal(st.line, null);
  const b = battle(2, [...first.log, L(2, "roll", "Fumo usa Spallata.", { mon: "a", side: 0 }), L(2, "hit", "Granchione: 2 danni.", { mon: "f1", side: 1, n: 2, hp: 60 }), L(2, "hit", "Fumo: 3 danni.", { mon: "a", side: 0, n: 3, hp: 3 })]);
  st = follow(st, b, true);
  assert.equal(st.line.text, "Fumo usa Spallata.");
  assert.equal(attacks(st.line), "a");
  assert.deepEqual([st.frame.near[0].hp.now, st.frame.far[0].hp], [6, 100]);
  st = next(st);
  assert.deepEqual([st.frame.near[0].hp.now, st.frame.far[0].hp], [6, 60]);
  // A companion chooses meanwhile: its lines wait their turn.
  const later = battle(3, [...b.log, L(3, "info", "Poi.")]);
  st = follow(st, later, true);
  assert.deepEqual([st.line.kind, st.queue.length], ["hit", 2]);
  st = next(next(next(st)));
  assert.equal(st.line, null);
  assert.deepEqual(st.frame, castOf(later));
});

test("not watched, taken back or opened again: nothing is played", () => {
  const b = battle(4, [L(3, "info", "Prima."), L(4, "info", "Dopo.")]);
  assert.equal(begin(b, true).line, null);
  assert.equal(follow(begin(battle(3, b.log.slice(0, 1)), false), b, false).line, null);
  assert.equal(follow(begin(b, true), battle(3, b.log.slice(0, 1)), true).line, null);
});

test("a battle that begins starts from an empty field; who comes in takes the place of who has fallen", () => {
  const b = battle(1, [L(1, "enter", "Granchione entra.", { mon: "f1", side: 1, hp: 60 }), L(1, "enter", "Fumo entra.", { mon: "a", side: 0, hp: 6 })]);
  let st = begin(b, true);
  assert.deepEqual([st.frame.near.length, st.frame.far[0].hp], [0, 60]);
  st = next(st);
  assert.deepEqual(st.frame.near.map((m) => [m.name, m.hp.now]), [["Fumo", 6]]);
  // One that comes in and falls in the same step is no longer in the view: its card is in the line.
  const gone = script(battle(2, [L(2, "enter", "Entra Cenere.", { mon: "f2", side: 1, hp: 100, card: { name: "Cenere", types: [], team: 1 } })]), 1)[0];
  const down = after(st.frame, L(2, "faint", "Granchione è esausto.", { mon: "f1", side: 1, hp: 0 }));
  assert.equal(down.far[0].hp, 0);
  assert.deepEqual(after(down, gone).far.map((m) => m.name), ["Cenere"]);
  assert.deepEqual(after(st.frame, L(2, "info", "Ada richiama Fumo.", { mon: "a", side: 0, back: true })).near, []);
});

test("skipped: how things stand; who has fallen stays there while nobody replaces it", () => {
  const start = begin(battle(1, []), false);
  const end = battle(2, [L(2, "hit", "Colpo.", { mon: "f1", side: 1, n: 3, hp: 0 }), L(2, "faint", "Giù.", { mon: "f1", side: 1, hp: 0 }), L(2, "over", "Finita.")], { foe: { actives: [] } });
  let st = next(follow(start, end, true));
  st = next(next(st));
  assert.equal(st.line, null);
  assert.deepEqual(st.frame.far.map((m) => m.hp), [0]);
  assert.equal(skip(follow(start, end, true)).line, null);
});

test("a line stays as long as it takes to read", () => {
  assert.ok(stay({ kind: "info", text: "Breve." }) < stay({ kind: "info", text: "Una frase molto più lunga, che chiede qualche secondo in più per essere letta." }));
  assert.ok(stay({ kind: "faint", text: "Giù." }) >= 2_000);
});
