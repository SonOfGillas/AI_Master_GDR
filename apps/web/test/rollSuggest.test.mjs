import assert from "node:assert/strict";
import { suggest } from "../src/rollSuggest.js";
const O = [
  { kind: "caratteristica", label: "Forza (STR)", insert: "Forza", value: 90, check: true, base: false, detail: "" },
  { kind: "abilita", label: "Furtività (Stealth)", insert: "Stealth", value: 30, check: true, base: false, detail: "" },
  { kind: "abilita", label: "Ascoltare (Listen)", insert: "Listen", value: 20, check: true, base: true, detail: "" },
  { kind: "attacco", label: "Brawl", insert: "Brawl", value: 80, check: true, base: false, detail: "" },
  { kind: "danno", label: "Danno: Brawl", insert: "1d3+1d6", value: null, check: false, base: false, detail: "" },
  { kind: "dadi", label: "1d6", insert: "1d6", value: null, check: false, base: false, detail: "" },
];
const M = [{ insert: "difficile" }, { insert: "estrema" }, { insert: "bonus" }, { insert: "bonus 2" }, { insert: "penalità" }, { insert: "penalità 2" }];
const labels = (r) => r.items.map((i) => i.label);
assert.deepEqual(labels(suggest("ciao", O, M, null)), []);
assert.deepEqual(labels(suggest("/", O, M, null)), ["/roll"]);
assert.equal(suggest("/r", O, M, null).items[0].apply("/r"), "/roll ");
assert.deepEqual(labels(suggest("/roll ", O, M, null)), ["Abilità", "Caratteristica", "Attacco", "Danno", "Dadi semplici"]);
assert.deepEqual(labels(suggest("/roll ", O, M, "abilita")), ["Furtività (Stealth)", "Ascoltare (Listen)"]);
assert.deepEqual(labels(suggest("/roll furt", O, M, null)), ["Furtività (Stealth)"]);
assert.deepEqual(labels(suggest("/tira stea", O, M, null)), ["Furtività (Stealth)"]);
assert.equal(suggest("/roll furt", O, M, null).items[0].apply("/roll furt"), "/roll Stealth ");
assert.deepEqual(labels(suggest("/roll Stealth ", O, M, null)), ["difficile", "estrema", "bonus", "bonus 2", "penalità", "penalità 2"]);
assert.deepEqual(labels(suggest("/roll Stealth difficile ", O, M, null)), ["bonus", "bonus 2", "penalità", "penalità 2"]);
assert.deepEqual(labels(suggest("/roll Stealth difficile pen", O, M, null)), ["penalità", "penalità 2"]);
assert.equal(suggest("/roll Stealth difficile pen", O, M, null).items[0].apply("/roll Stealth difficile pen"), "/roll Stealth difficile penalità ");
assert.equal(suggest("/roll brawl", O, M, null).items.length, 2); // attack and its damage
assert.equal(suggest("/roll 1d6", O, M, null).items[0].apply("/roll 1d6"), "/roll 1d6");
assert.equal(suggest("/roll Stealth ", O, M, null).defaultIndex, -1); // Enter sends
assert.equal(suggest("/roll Stealth dif", O, M, null).defaultIndex, 0); // Enter completes
console.log("suggest: ok");
