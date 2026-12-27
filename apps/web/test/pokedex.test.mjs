import assert from "node:assert/strict";

import { fold, movesByRank, search } from "../src/pages/pokerole/data.js";
import { versus } from "../src/pages/pokerole/versus.js";

// Invented creatures (docs/PIANO_POKEROLE.md, 6.3).
const list = [
  { id: "a", num: 1, name: "Brumotto", types: ["fuoco", "volante"], region: "Nord" },
  { id: "b", num: 12, name: "Càlidor", types: ["fuoco"], region: "Sud", edited: true },
];
const ids = (...a) => search(list, ...a).map((x) => x.id);

assert.equal(fold("Càlidor"), "calidor");
assert.deepEqual(ids(""), ["a", "b"]);
assert.deepEqual(ids("CALI"), ["b"]);
assert.deepEqual(ids("#12"), ["b"]);
assert.deepEqual(ids("1"), ["a"]); // the whole number, not a piece of it
assert.deepEqual(ids("", { types: "volante" }), ["a"]);
assert.deepEqual(ids("", { types: "fuoco", region: "Sud" }), ["b"]);
assert.deepEqual(ids("", { types: "", edited: true }), ["b"]);
assert.deepEqual(movesByRank([["x", "asso"], ["y", "iniziale"], ["z", "asso"]], ["iniziale", "standard", "asso"]), [["iniziale", ["y"]], ["asso", ["x", "z"]]]);

// Weaknesses and resistances: the strongest first on both sides, the ordinary ones apart.
const v = versus({ weak: [{ type: "acqua", double: false }, { type: "roccia", double: true }], resists: [{ type: "erba", double: true }, { type: "acciaio", double: false }], immune: ["terra"] });
assert.deepEqual(v.bad.map((g) => [g.id, g.by, g.types]), [["awful", "+2", ["roccia"]], ["weak", "+1", ["acqua"]]]);
assert.deepEqual(v.fine.map((g) => [g.id, g.types]), [["immune", ["terra"]], ["great", ["erba"]], ["good", ["acciaio"]]]);
assert.equal(v.plain.length, 13);
assert.ok(!v.plain.includes("terra"));
assert.deepEqual(versus({ weak: [], resists: [], immune: [] }).bad, []);
console.log("pokedex: ok");
