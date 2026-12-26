import assert from "node:assert/strict";
import { test } from "node:test";

import { drawing, HABITATS, HIGH, layout, standing, TILE, WIDE } from "../src/pages/pokerole/mapart.js";

const area = (id, x, y, habitat = "pianura", over = {}) => ({ id, name: `Via ${id}`, x, y, habitat, seen: true, spots: [], people: [], wild: [], ...over });
const inside = (d) => d.ops.every(([sx, sy, sw, sh, dx, dy]) => [sx, sy, dx, dy].every((n) => Number.isInteger(n) && n >= 0) && sx + sw <= 256 && sy + sh <= 400 && dx + sw <= d.w && dy + sh <= d.h);

test("every kind of area is drawn within the sheet and within the map", () => {
  const areas = Object.keys(HABITATS).map((h, i) => area(i + 1, i % 3 - 1, Math.floor(i / 3) - 1, h, { center: i % 2 === 0, shop: i % 3 === 0, gym: i % 4 === 0 }));
  const d = drawing({ areas, links: areas.slice(1).map((a) => [a.id - 1, a.id]) });
  assert.deepEqual([d.w, d.h], [(WIDE * 3 + 6) * TILE, (HIGH * 3 + 6) * TILE]);
  assert.ok(inside(d));
});

test("a road joins two areas, also when they are not one beside the other", () => {
  const areas = [area(1, 0, 0), area(2, 2, 1)];
  const d = drawing({ areas, links: [[1, 2]] });
  const { at } = layout(areas);
  const middle = (a) => (at(a).y + 6) * d.columns + at(a).x + 8;
  const seen = new Set([middle(areas[0])]);
  for (const i of seen) for (const n of [i - 1, i + 1, i - d.columns, i + d.columns]) if (d.road[n]) seen.add(n);
  assert.ok(seen.has(middle(areas[1])));
  assert.ok(!drawing({ areas, links: [] }).road[middle(areas[0]) + 9]);
});

test("a road over the sea is made of planks, with no land under it", () => {
  const areas = [area(1, 0, 0), area(2, 1, 0, "acqua", { road: {} }), area(3, 2, 0, "pianura", { name: "Isola Persa" })];
  const d = drawing({ areas, links: [[1, 2], [2, 3]] });
  assert.ok(inside(d));
  const { at } = layout(areas);
  const [x, y] = [(at(areas[1]).x + 8) * TILE, (at(areas[1]).y + 6) * TILE];
  assert.ok(d.ops.some(([sx, sy, , , dx, dy]) => sx === 13 * TILE && sy === 0 && dx === x && dy === y));
  assert.ok(!d.ops.some(([, sy, sw, , dx, dy]) => sw === TILE && sy === 5 * TILE && dx === x && dy === y));
});

test("the same area is always the same; what was found there is seen", () => {
  assert.deepEqual(standing(area(3, 0, 0, "foresta")), standing(area(3, 5, 5, "foresta")));
  const pieces = (a) => standing(a).map(([p]) => p);
  assert.ok(["center", "shop", "gym"].every((p) => pieces(area(4, 0, 0, "citta", { center: true, shop: true, gym: true })).includes(p)));
  assert.ok(pieces(area(4, 0, 0, "foresta", { center: true })).includes("center"));
  assert.ok(!pieces(area(4, 0, 0, "citta")).includes("center"));
});

test("the sea fills the window and never goes past it: one tile more would call for scrollbars", () => {
  const one = [{ id: "a", name: "Porto Brezza", x: 0, y: 0, habitat: "pianura", seen: true }];
  for (let n = 60; n < 90; n++) assert.deepEqual([layout(one, [n, n + 1]).w, layout(one, [n, n + 1]).h], [n, n + 1]);
  // A map larger than the window keeps its size: that one is scrolled.
  assert.equal(layout(one, [1, 1]).w, layout(one).w);
});
