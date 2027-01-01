import assert from "node:assert/strict";
import { test } from "node:test";

import { serves } from "../src/pages/scene-document.js";

const threads = { list: [{ id: "f1", name: "Il mulino fermo", beats: [{ id: "t1", what: "Mirta chiede aiuto", done: true }, { id: "t2", what: "Il cuneo nella ruota", done: false }] }] };

test("what is on stage says the thread it serves, and background none", () => {
  assert.deepEqual(serves({ name: "Il garzone", thread: "f1", beat: "t2" }, threads), { thread: "Il mulino fermo", beat: "Il cuneo nella ruota" });
  assert.deepEqual(serves({ name: "Mirta", thread: "f1", beat: "t1" }, threads), { thread: "Il mulino fermo", beat: "" });
  assert.deepEqual(serves({ name: "Mirta", thread: "f1", beat: "t2", end: "servito" }, threads), { thread: "Il mulino fermo", beat: "" });
  assert.equal(serves({ name: "La folla", role: "sfondo", thread: "f1" }, threads), null);
  assert.equal(serves({ name: "Elio", thread: "f9" }, threads), null);
  assert.equal(serves({ name: "Elio" }, null), null);
});
