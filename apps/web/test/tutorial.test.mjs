import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The Pokérole tutorial (public/pokerole-tutorial.html): a page of its own for anyone, that calls no server.
const html = readFileSync(new URL("../public/pokerole-tutorial.html", import.meta.url), "utf8");
const script = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));

test("nothing comes from outside, and the browser is told to refuse it", () => {
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /https?:\/\/|connect-src|src=|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|import\(/);
});

test("every step of every lesson can be drawn, played and left", () => {
  const nodes = {};
  const node = () => ({ innerHTML: "", textContent: "", style: {}, value: "2", offsetTop: 0 });
  const on = {};
  const document = { querySelector: (s) => (s === "#alog" || s === "#pvchk" ? null : (nodes[s] ??= node())), addEventListener: (k, f) => { on[k] = f; }, querySelectorAll: () => [] };
  // Someone who had left off in a lesson that is no longer there.
  const store = new Map([["pokerole-master-v1", JSON.stringify({ L: 13, st: 4, id: "concorsi", rev: 2, done: { dadi: 1, concorsi: 1 }, v: {} })]]);
  const env = { document, window: { scrollTo() {} }, location: { hash: "" }, addEventListener() {}, MutationObserver: class { observe() {} }, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, setTimeout: () => 0 };
  const body = `${script.trimEnd().replace(/\}$/, "")}\nreturn { L, S, render };\n}`;
  const { L, S, render } = new Function(...Object.keys(env), body)(...Object.values(env));
  assert.equal(L.length, 14);
  assert.deepEqual([S.L, S.st, S.done], [0, 0, { dadi: 1 }]);
  assert.ok(!L.some((l) => ["icone", "concorsi"].includes(l.id)));
  const press = (a, v = "") => { const b = { dataset: { a, v } }; on.click({ target: { closest: () => b } }); };
  let steps = 0;
  L.forEach((l, i) => {
    l.steps.forEach((s, k) => {
      Object.assign(S, { L: i, st: k });
      render();
      const stage = () => nodes["#stage"].innerHTML;
      assert.ok(stage().length > 200, `${l.id}:${k}`);
      if (s.t === "roll") press("roll");
      if (s.t === "quiz") press("pick", String(s.a));
      if (s.t === "num") { nodes["#ans"] = { value: String(s.a()) }; press("check"); }
      assert.doesNotMatch(stage(), /undefined|NaN|\[object/, `${l.id}:${k}`);
      steps++;
    });
    Object.assign(S, { L: i, st: l.steps.length });
    render();
  });
  assert.ok(steps > 100);
  assert.match(nodes["#pt"].textContent, /su 14$/);
});
