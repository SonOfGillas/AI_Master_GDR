import assert from "node:assert/strict";

import { fold, movesByRank, search } from "../src/pages/pokerole/data.js";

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
console.log("pokedex: ok");
