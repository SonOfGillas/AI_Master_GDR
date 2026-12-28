import assert from "node:assert/strict";

import { aheadText, aimOf, bookedText, chat, entry, byRound, choiceOf, effect, extraText, field, groupOptions, latest, rollText, unbooked } from "../src/pages/pokerole/battle.js";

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

// One target picked for all the moves; allies and moves on several have their own choice.
assert.deepEqual(aimOf({}, "f1"), { targets: [], pick: null, at: null });
const two = [{ id: "f1" }, { id: "f2" }];
assert.deepEqual([aimOf({ targets: two }, "f2").at, aimOf({ targets: two }, "f2").pick], [["f2"], null]);
assert.deepEqual([aimOf({ targets: [{ id: "a", ally: true }] }, "f2").at, aimOf({ targets: [{ id: "a", ally: true }] }, "f2").pick], [["a"], "one"]);
assert.deepEqual([aimOf({ targets: [...two, { id: "a", ally: true }], max: 3 }, "f1").at, aimOf({ targets: two, max: 2 }, "f1").pick], [["f1", "f2"], "many"]);
assert.equal(aimOf({ category: "fisica", targets: [...two, { id: "a", ally: true }], max: 1 }, "f1").pick, null);
assert.equal(aimOf({ category: "supporto", targets: [...two, { id: "a", ally: true }], max: 1 }, "f1").pick, "one");
// A view of before the group battles still opens.
const old = field({ me: { active: "x", mons: [{ id: "x" }, { id: "y" }] }, foe: { active: { id: "f" } } });
assert.deepEqual([old.mine.length, old.foes.length, old.allies.length, old.human], [1, 1, 0, null]);
assert.deepEqual(choiceOf({ type: "step", way: "in" }), { type: "step", way: "in" });
assert.equal(extraText({ type: "help", dice: 3 }, "Fumo")[0], "Aiuta Fumo");
assert.deepEqual(latest(log, 1).length, 2);
console.log("battle: ok");

// A change of shape has its own button, and only the picked mode is sent.
const forms = groupOptions({ options: [{ type: "form", modes: [{ id: "tipo:acqua", text: "Acqua" }] }, { type: "grab", targets: ["f1"] }] });
assert.deepEqual([forms.forms.length, forms.extras.length, forms.moves.length], [1, 1, 0]);
assert.deepEqual(choiceOf(forms.forms[0], { mode: "tipo:acqua" }), { type: "form", mode: "tipo:acqua" });

// Choices made ahead: named for the page, sent back bare.
assert.deepEqual(unbooked({ type: "move", move: "a", at: ["f1"], name: "Spallata" }), { type: "move", move: "a", at: ["f1"] });
const called = (id) => ({ f1: "Granchione", b: "Cenere" })[id];
assert.deepEqual([{ type: "move", move: "a", at: ["f1"], name: "Spallata" }, { type: "move", move: "a", name: "Spallata", hits: 2 }, { type: "finish" }, { type: "switch", to: "b", when: "end" }, { type: "help", target: "b" }].map((c) => bookedText(c, called)), ["Spallata su Granchione", "Spallata, 2 colpi", "Finisce il round", "Lascia il posto a Cenere a fine round", "Aiuta Cenere"]);
assert.equal(aheadText({ choices: [], round: 3 }, 2, "Fumo"), "Scegli in anticipo per Fumo, per il prossimo round");

// The chat: words apart from facts, the last two rounds, each with its telling.
assert.deepEqual(entry({ kind: "said", side: 0, by: 2, text: "Ada: Resisti: ci sono io!" }, 2), { look: "words", from: "me", who: "Ada", text: "Resisti: ci sono io!" });
assert.deepEqual([entry({ kind: "said", side: 0, by: 0, text: "Ada: Via!" }, 2).from, entry({ kind: "said", side: 1, text: "Orsola: «No.»" }, 2).from, entry({ kind: "said", side: 0, text: "Orsola abbassa gli occhi: ha capito." }, 2).look, entry({ kind: "hit", text: "Spallata: 2 danni" }, 2).look], ["ally", "foe", "deed", "fact"]);
const talked = chat({ round: 3, log: [{ round: 1, kind: "hit", text: "a" }, { round: 2, kind: "hit", text: "b" }, { round: 3, kind: "round", text: "Round 3" }], tells: [{ round: 1, text: "uno" }, { round: 2, text: "due" }] });
assert.deepEqual(talked.map((r) => [r.round, r.lines.length, r.tell]), [[2, 1, "due"]]);
