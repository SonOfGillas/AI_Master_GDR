import assert from "node:assert/strict";
import { test } from "node:test";

import { battleWeather, blows, placeClass, weatherOf } from "../src/pages/pokerole/scene.js";

test("a place, its hour and its weather", () => {
  assert.equal(placeClass({ habitat: "foresta", moment: "notte" }), "hab-foresta night");
  assert.equal(placeClass({ habitat: "pianura", moment: "mattina" }), "hab-pianura");
  assert.equal(placeClass({ habitat: "grotta", moment: "notte" }), "hab-grotta");
  assert.deepEqual([placeClass(null), placeClass({ habitat: null, moment: "tramonto" })], ["hab-arena", "hab-arena dusk"]);
  assert.deepEqual(["temporale, pioggia forte e vento", "Nevica fitto", "nebbia bassa", "sole pieno", "vento, cielo coperto", "", null].map(weatherOf), ["rain", "snow", "fog", "sun", null, null, null]);
  assert.deepEqual([battleWeather({ kind: "bufera" }), battleWeather(null)], ["storm", null]);
});

test("what has just happened to one of them", () => {
  const news = [{ kind: "hit", mon: "a", n: 2, type: "fuoco" }, { kind: "hit", mon: "a", n: 1 }, { kind: "hit", mon: "b", n: 4, type: "acqua" }, { kind: "heal", mon: "a", n: 0 }, { kind: "heal", mon: "b", n: 1 }, { kind: "roll", mon: "a" }];
  assert.deepEqual(blows(news, "a"), { lost: 3, healed: 0, type: "fuoco" });
  assert.deepEqual(blows(news, "b"), { lost: 4, healed: 1, type: "acqua" });
  assert.deepEqual(blows([], "a"), { lost: 0, healed: 0, type: null });
});
