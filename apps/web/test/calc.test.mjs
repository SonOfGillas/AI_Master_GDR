import assert from "node:assert/strict";
import { test } from "node:test";
import { row, verdict } from "../src/pages/pokerole/calc.js";

test("the pieces of a roll as units: what is taken away is crossed out at the end", () => {
  const r = row([{ text: "Forza", by: 3 }, { text: "Potenza della mossa", by: 2 }, { text: "Difesa del bersaglio", by: -2, hidden: true }, { text: "Meteo", by: -1 }]);
  assert.equal(r.total, 2);
  assert.deepEqual(r.units.map((u) => u.out), [false, false, true, true, true]);
  assert.deepEqual(r.pieces.map((p) => p.look), ["c0", "c1", "hidden", "less"]);
  // One die is always left: the piece that brings it back counts like the others.
  assert.equal(row([{ text: "Forza", by: 1 }, { text: "Difesa", by: -4 }, { text: "Almeno 1 dado", by: 4 }]).units.filter((u) => !u.out).length, 1);
});

test("what the result means", () => {
  assert.deepEqual(verdict({ kind: "roll", calc: { need: 2 } }, 1), { text: "successo, ne servivano 2: non basta", ok: false });
  assert.equal(verdict({ kind: "roll", calc: { need: 1 } }, 3).ok, true);
  assert.equal(verdict({ kind: "roll", calc: {} }, 3).ok, null);
  assert.equal(verdict({ kind: "hit", calc: {} }, 0).text, "danni");
});
