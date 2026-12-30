import assert from "node:assert/strict";
import { test } from "node:test";

import { chance, luckyChance, rerolled, sealText } from "../src/pages/pokerole/battle.js";
import { canBuy, merge, statusText } from "../src/pages/pokerole/story.js";

test("messages: the new ones are added, those taken back go away", () => {
  const old = [{ id: 1 }, { id: 2 }, { id: 3 }];
  assert.deepEqual(merge(old, { messages: [{ id: 3 }, { id: 5 }], hidden: [2] }).map((m) => m.id), [1, 3, 5]);
  assert.equal(merge(old, { messages: [], hidden: [9] }), old);
});

test("who the story waits for", () => {
  const v = (phase, waiting, me, declared = []) => ({ turn: { status: "done" }, round: { phase, waiting, me, declared } });
  assert.equal(statusText(v("giocate", ["Ada"], true)), "Tocca a te: che cosa fai?");
  assert.equal(statusText(v("giocate", ["Ada", "Bruno"], true, ["Carla"])), "Tocca a te. Hanno già scritto: Carla.");
  assert.equal(statusText(v("giocate", ["Bruno", "Carla"], false, ["Ada"])), "Hai già scritto. Si aspetta Bruno e Carla.");
  const away = v("giocate", ["Bruno"], false);
  away.round.spoken = false;
  assert.equal(statusText(away), "Adesso tocca a Bruno.");
  assert.equal(statusText({ ...away, busy: { what: "leggere" } }), "Si aspetta Bruno.");
  assert.equal(statusText(v("lotta", ["Bruno"], false)), "La storia aspetta la lotta di Bruno.");
  assert.equal(statusText({ turn: { status: "running" }, step: "narrate" }), "Il Master racconta…");
});

test("the odds of a Ball are told before throwing it", () => {
  assert.equal(chance(2, 1), 0.75);
  assert.equal(chance(3, 5), 0);
  assert.equal(chance(4, 0), 1);
  assert.equal(sealText({ seal: 4, wants: 4, bonus: 2 }), "Sigillo: 4 dadi, +2 perché è indebolito, servono 4 successi · circa 69%");
  assert.equal(sealText({ seal: 4, wants: 8, bonus: 0 }), "Sigillo: 4 dadi, servono 8 successi · impossibile così");
  assert.equal(sealText({ seal: null }), "Sigillo: non fallisce mai");
  assert.deepEqual([canBuy(200, 500), canBuy(700, 500), canBuy(0, 500)], [2, 0, 0]);
});

test("the die rolled again takes the place of the first that failed", () => {
  assert.deepEqual(rerolled([5, 2, 1, 6], 3), { rolled: [5, 6, 1], swap: { at: 1, was: 2 } });
  assert.deepEqual(rerolled([5, 2, 1], 3), { rolled: [5, 2, 1], swap: null });
});

test("tempting fate: a failed die rolled again, once", () => {
  assert.equal(luckyChance(2, 2), 0.5);
  assert.equal(luckyChance(1, 1), 0.75);
  // There is no failed die to roll again when more successes than dice are needed.
  assert.equal(luckyChance(2, 3), 0);
  assert.equal(luckyChance(3, 0), 1);
});

test("a contest holds the story, and says who is missing", () => {
  const round = { phase: "concorso", waiting: ["Ada"], declared: [], me: false };
  assert.match(statusText({ round }), /concorso: manca Ada/);
  assert.equal(statusText({ round: { ...round, me: true } }), "");
});
