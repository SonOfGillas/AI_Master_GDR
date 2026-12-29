import assert from "node:assert/strict";
import test from "node:test";

import { firstShown, groupNames, groupsOf, groupState, lightOf, offStage, ownGroup, RECENT, since, STEP, stillBefore } from "../src/pages/tableNow.js";

test("only the last messages, and never without the Master's last one", () => {
  const list = Array.from({ length: 50 }, (_, i) => ({ id: i, role: i === 20 ? "master" : "player" }));
  assert.equal(firstShown(list), 20);
  assert.equal(firstShown(list.map((m) => ({ ...m, role: "master" }))), 50 - RECENT);
  assert.equal(firstShown(list, 30), 0);
  assert.equal(firstShown(list.slice(0, 5)), 0);
  assert.equal(firstShown([]), 0);
});

test("the old ones come back a few at a time, never all at once", () => {
  const list = Array.from({ length: 123 }, (_, i) => ({ id: i, role: "master" }));
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => firstShown(list, n * STEP)), [108, 78, 48, 18, 0]);
});

test("the page asks only for the last ones, and knows how many are left", () => {
  assert.equal(since(0), `last=${RECENT}`);
  assert.equal(since(40), "after=40");
  const at = (...ids) => ids.map((id) => ({ id }));
  assert.equal(stillBefore(0, [], { messages: at(109, 110), earlier: 108 }), 108);
  assert.equal(stillBefore(108, at(109, 110), { messages: at(79, 80), earlier: 78 }), 78);
  // The usual poll says nothing of it, and a late opening does not bring it back up.
  assert.equal(stillBefore(78, at(79, 110), { messages: at(111) }), 78);
  assert.equal(stillBefore(78, at(79, 110), { messages: at(109, 110), earlier: 108 }), 78);
});

test("the hour gives the light", () => {
  assert.deepEqual(["sabato 13 ottobre 1923, ore 17:45", "x, ore 23:10", "x, ore 06:00", "x, ore 19:00", "", null].map(lightOf), ["day", "night", "dawn", "dusk", "", ""]);
});

test("groups: mine, who is playing and who is busy", () => {
  const groups = groupsOf([{ place: "Faro", who: ["Ada", "Bruno"], playing: false, busy: null }, { place: "Molo", who: ["Carla"], playing: true, busy: null }, { place: "Casa", who: ["Dario"], playing: false, busy: { what: "dormire", until: "alle 12:20" } }], "Bruno");
  assert.equal(ownGroup(groups).place, "Faro");
  assert.equal(ownGroup(groupsOf([{ place: "Molo", who: ["Carla"], playing: true }], null)).place, "Molo");
  assert.equal(ownGroup([]), null);
  assert.equal(groupNames(groups[0]), "Ada e tu");
  assert.deepEqual(groups.map((g) => groupState(g, false)), ["Ha già risposto", "Sta giocando", "Dormire, fino alle 12:20"]);
  assert.match(groupState({ ...groups[0], next: false }, false), /in scena l'altro gruppo/);
  // Not on stage: only out of game. On stage, alone or with no groups at all: free.
  assert.equal(offStage([{ ...groups[0], next: false }, ...groups.slice(1)]), "Adesso è in scena l'altro gruppo (Carla). Puoi scrivere fuori gioco.");
  assert.equal(offStage(groups), null);
  assert.equal(offStage([]), null);
  assert.equal(groupState(groups[1], true), "Il Master risponde");
  assert.equal(groupState({ busy: { what: "", until: "sabato 13 ottobre 1923, ore 12:00" } }, false), "Occupato, fino a sabato 13 ottobre 1923, ore 12:00");
});
