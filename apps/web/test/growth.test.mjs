import assert from "node:assert/strict";
import { test } from "node:test";

import { bestDifficulty, bestPair, bySource, expected, freeRoom, fresh, gains, growBadges, over, plus, tooMany, trainLine, tryChance, unspent } from "../src/pages/pokerole/growth.js";

const had = { attributes: { forza: 1, percezione: 1 }, social: { classe: 2 }, skills: { rissa: 2 } };
const rules = { points: { attributes: 4, social: 4, skills: 6 }, room: { attributes: { forza: 3, percezione: 1, vitalita: 0 }, social: { classe: 4, acume: 4 }, skills: { rissa: 3, natura: 3 } } };

test("a new rank: only its own points move", () => {
  const kinds = fresh(rules, had);
  // Attributes have room for four in all, and two are taken; the full ones have no room left.
  assert.deepEqual(kinds, {
    attributes: { points: 2, room: { forza: 2, percezione: 0, vitalita: 0 } },
    social: { points: 2, room: { classe: 2, acume: 4 } },
    skills: { points: 4, room: { rissa: 1, natura: 3 } },
  });
  const all = { attributes: { forza: 3, percezione: 1 }, social: { classe: 2, acume: 2 }, skills: { rissa: 3, natura: 3 } };
  const more = over(all, had);
  assert.deepEqual(more, { attributes: { forza: 2 }, social: { acume: 2 }, skills: { rissa: 1, natura: 3 } });
  assert.deepEqual(plus(had, more), all);
  assert.deepEqual(unspent(kinds, more), []);
  assert.deepEqual(unspent(kinds, { attributes: { forza: 1 }, social: { acume: 3 }, skills: {} }), ["Attributi: resta 1 punto", "Attributi sociali: 1 punto di troppo", "Abilità: restano 4 punti"]);
  assert.equal(gains(more.skills), "Rissa +1, Natura +3");
});

test("moves: free ones with the rank, those to forget with less Percezione", () => {
  const g = { moves: { base_limit: 4, known: ["a", "b", "c", "d"] }, rank: { free: ["e", "f", "g"] } };
  assert.deepEqual([freeRoom(g, { attributes: {} }), freeRoom(g, { attributes: { percezione: 2 } }), freeRoom(g, { attributes: { percezione: 9 } })], [0, 2, 3]);
  assert.deepEqual([tooMany(g, { attributes: { percezione: 1 } }), tooMany({ moves: { base_limit: 3, known: ["a", "b", "c", "d", "e"] } }, { attributes: { percezione: 1 } })], [0, 1]);
  const why = "Felicità e Lealtà insieme devono arrivare a 7: ora sono 4";
  const list = [{ id: "a", source: "lista", why: null }, { id: "b", source: "limiti", why }, { id: "c", source: "limiti", why }];
  assert.deepEqual(bySource(list).map((x) => [x.title, x.lessons.length, x.closed]), [["Dalla sua lista", 1, null], ["Oltre i suoi limiti", 0, why]]);
  // It trusts enough: what is missing is only the points.
  assert.equal(bySource([{ id: "b", source: "limiti", why: "servono 10 Punti Allenamento, ne ha 2" }])[0].lessons.length, 1);
});

test("training: two tries, and the difficulty that pays most", () => {
  assert.equal(tryChance(1, 0, 1), 0.75);
  assert.equal(tryChance(2, 1, 3), 0);
  assert.deepEqual(bestPair({ forza: { rissa: 3, etichetta: 9 }, classe: { empatia: 5 } }), { attribute: "classe", skill: "empatia", dice: 5 });
  const mon = { minus: 0, gap: 0 };
  assert.equal(expected(mon, 1, 1, 4), 0.75 * 3);
  assert.equal(expected({ minus: 0, gap: 1 }, 1, 1, 4), (0.75 * 3) / 2);
  assert.deepEqual([bestDifficulty([{ mon, dice: 2 }], 4, 5), bestDifficulty([{ mon, dice: 10 }], 4, 5)], [1, 5]);
  assert.equal(trainLine({ ok: true, rolls: [[1], [5]], points: 1 }), "ci riesce al secondo tentativo: +1 punto");
  assert.equal(trainLine({ ok: false, rolls: [[1], [2]], points: 0 }), "non ci riesce, per oggi basta così");
});

test("what a card says", () => {
  assert.deepEqual(growBadges({ grows: { rank: true, evolution: true, retrain: false } }), ["Può evolversi", "Può salire di rango"]);
  assert.deepEqual(growBadges({}), []);
});
