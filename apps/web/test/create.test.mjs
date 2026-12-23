import assert from "node:assert/strict";

import { cost, emptyDraft, left, missing, moveLimit, pokemonRoom, step, toRequest, trainerRoom } from "../src/pages/pokerole/create.js";

// The same tables the server sends; the creature is invented.
const rules = {
  ages: { adolescente: { attributes: 2, social: 2 }, bambino: { attributes: 0, social: 0 } },
  ranks: { principiante: { attributes: 2, social: 2, skills: 3, skill_limit: 2 }, campione: { attributes: 14, social: 14, skills: 25, skill_limit: 5 } },
  human: { start: 1, limit: 5 }, money: 2000, trainer_attributes: ["forza", "vitalita"], social: ["classe", "acume"],
  trainer_skills: { A: ["rissa"], B: ["natura"] }, pokemon_skills: { A: ["rissa", "contrasto"] },
};
const species = { attributes: { forza: [1, 2], destrezza: [1, 1], vitalita: [1, 1], speciale: [1, 1], percezione: [1, 2] } };
const shop = [{ id: "corda", price: 300 }, { id: "tenda", price: 1800 }];

const room = trainerRoom(rules, "principiante", "adolescente");
assert.equal(room.attributes.points, 4);
assert.equal(left(room.attributes, { forza: 1 }), 3);
assert.equal(trainerRoom(rules, "campione", "bambino").attributes.room.forza, 6);

let p = {};
for (let i = 0; i < 9; i++) p = step(room.attributes, p, "forza", 1);
assert.deepEqual(p, { forza: 4 });
assert.equal(step(room.attributes, p, "vitalita", 1), p); // no points left
assert.deepEqual(step(room.skills, { rissa: 2 }, "rissa", 1), { rissa: 2 }); // at its limit
assert.deepEqual(step(room.skills, { rissa: 1 }, "rissa", -1), {});
assert.deepEqual(step(room.skills, {}, "rissa", -1), {});

// Less room than points: what fits is enough.
assert.equal(left({ points: 10, room: { a: 1, b: 2 } }, { a: 1, b: 2 }), 0);
assert.equal(pokemonRoom(rules, "principiante", species).attributes.room.destrezza, 0);
assert.equal(moveLimit(species, { attributes: { percezione: 1 } }, 9), 5);
assert.equal(moveLimit(species, { attributes: {} }, 2), 2);
assert.equal(cost({ corda: 2, tenda: 1 }, shop), 2400);

const d = emptyDraft();
const chosen = { species, moves: [{ id: "x" }, { id: "y" }] };
assert.deepEqual(missing(d, rules, "principiante", null, shop).map((x) => x.length), [3, 2, 1, 1, 0, 0, 0]);
Object.assign(d.trainer, { name: "Ada", idea: "Guardiana", nature: "calma", attributes: { forza: 4 }, social: { classe: 4 }, skills: { rissa: 2, natura: 1 }, goals: [" ", "Vedere il mare "] });
Object.assign(d, { species: "brumotto", purchases: { corda: 1 }, pokemon: { nickname: "", nature: "allegra", attributes: { forza: 1, percezione: 1 }, social: { classe: 2 }, skills: { rissa: 2, contrasto: 1 }, moves: ["x"] } });
assert.deepEqual(missing(d, rules, "principiante", chosen, shop), [[], [], [], [], ["Mosse: ne puoi scegliere ancora una"], [], []]);
d.trainer.age = "bambino"; // fewer points than those already spent
assert.deepEqual(missing(d, rules, "principiante", chosen, shop)[1], ["Attributi: 2 punti di troppo", "Attributi sociali: 2 punti di troppo"]);
assert.deepEqual(toRequest(d).trainer.goals, ["Vedere il mare"]);
assert.deepEqual(toRequest(d).purchases, [{ item: "corda", qty: 1 }]);
console.log("create: ok");
