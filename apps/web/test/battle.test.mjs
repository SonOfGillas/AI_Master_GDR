import assert from "node:assert/strict";

import { byRound, choiceOf, effect, groupOptions, latest, rollText } from "../src/pages/pokerole/battle.js";

assert.equal(rollText({ dice: 5, need: 1, minus: 0 }), "5 dadi · serve 1 successo");
assert.equal(rollText({ dice: 1, need: 2, minus: 1 }), "1 dado · servono 2 successi · −1 successo di penalità");
assert.equal(effect(null).text, "Non ha effetto");
assert.equal(effect(1).kind, "good");
assert.equal(effect(-1).text, "Poco efficace");
assert.equal(effect(0).text, "");

const g = groupOptions({ options: [{ type: "move", move: "a" }, { type: "hold" }, { type: "switch", to: "x" }, { type: "leave" }, { type: "take" }] });
assert.deepEqual([g.moves.length, g.pace.length, g.switches.length, g.exits.length, g.simple.length, g.items.length], [1, 1, 1, 1, 1, 0]);

// Only what the server reads leaves the page.
assert.deepEqual(choiceOf({ type: "move", move: "a", dice: 4, need: 1, name: "A" }, { hits: 2 }), { type: "move", move: "a", hits: 2 });
assert.deepEqual(choiceOf({ type: "item", item: "i", targets: ["a"], max: 3 }, { target: "a", qty: 1 }), { type: "item", item: "i", target: "a", qty: 1 });

const log = [{ round: 1, kind: "round", step: 1 }, { round: 1, kind: "roll", text: "x", step: 1 }, { round: 1, kind: "hit", text: "y", step: 2 }, { round: 2, kind: "round", step: 2 }];
assert.deepEqual(byRound(log).map((r) => [r.round, r.lines.length]), [[2, 0], [1, 2]]);
assert.deepEqual(latest(log, 2).map((x) => x.text), ["y"]);
console.log("battle: ok");
