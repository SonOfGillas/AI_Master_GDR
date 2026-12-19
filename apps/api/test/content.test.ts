import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

const ADMIN = "test-admin-key";
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

async function call(method: string, path: string, body?: unknown, admin: string | null = ADMIN) {
  const headers: Record<string, string> = {};
  if (admin !== null) headers["x-admin-key"] = admin;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await exports.default.fetch(
    new Request("https://api.test" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function newCampaign() {
  const res = await call("POST", "/admin/campaigns", { title: "CoC" });
  return res.data.campaign.id as string;
}

/** Mocks the OpenAI-compatible LLM endpoint: `answer` maps the system prompt to the reply. */
function mockLlm(answer: (system: string, user: string) => string) {
  const calls: { system: string; user: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.endsWith("/chat/completions")) throw new Error(`unexpected fetch ${url}`);
    const body = JSON.parse(String(init?.body));
    const system = body.messages[0].content as string;
    const user = body.messages[1].content as string;
    calls.push({ system, user, body });
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: answer(system, user) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.00001, completion_tokens_details: { reasoning_tokens: 0 } },
      }),
      { headers: { "content-type": "application/json" } },
    );
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

const RULES = [
  { heading_path: "5. Game System › Skill Rolls", page: 82, text: "To make a skill roll, roll percentile dice and compare with the skill value. A result equal to or below the value is a Regular success; half the value is a Hard success; one fifth is an Extreme success." },
  { heading_path: "5. Game System › Bonus and Penalty Dice", page: 91, text: "A bonus die adds an extra tens die: keep the better tens result. A penalty die keeps the worse tens result." },
  { heading_path: "4. Skills › Stealth", page: 76, text: "Stealth is the art of moving quietly and hiding without being seen or heard by enemies." },
  { heading_path: "8. Sanity › Sanity Points and SAN Rolls", page: 154, text: "When confronted with horror the investigator makes a Sanity roll. On a failure lose the larger amount of Sanity points." },
];

async function loadRules(campaignId: string) {
  const doc = await call("POST", `/admin/campaigns/${campaignId}/documents`, {
    kind: "rules", title: "Core Rulebook", sha256: await sha("core"), lang: "en", pages: 448,
  });
  expect(doc.status).toBe(201);
  const docId = doc.data.document.id as string;
  const chunks = RULES.map((r, i) => ({ ord: i, heading_path: r.heading_path, page_from: r.page, page_to: r.page, text: r.text }));
  const up = await call("POST", `/admin/campaigns/${campaignId}/rules/chunks`, { doc_id: docId, chunks });
  expect(up.data).toMatchObject({ inserted: 4, skipped: 0, embedded: 4 });
  return docId;
}

describe("documents and rules chunks", () => {
  it("is idempotent on document sha256 and on chunk content", async () => {
    const c = await newCampaign();
    const docId = await loadRules(c);
    const again = await call("POST", `/admin/campaigns/${c}/documents`, {
      kind: "rules", title: "Core Rulebook", sha256: await sha("core"), lang: "en",
    });
    expect(again.status).toBe(200);
    expect(again.data.existing).toBe(true);
    const dup = await call("POST", `/admin/campaigns/${c}/rules/chunks`, {
      doc_id: docId,
      chunks: [{ ord: 0, heading_path: RULES[0]!.heading_path, page_from: 82, page_to: 82, text: RULES[0]!.text }],
    });
    expect(dup.data).toMatchObject({ inserted: 0, skipped: 1 });
    const hashes = await call("GET", `/admin/campaigns/${c}/documents/${docId}/chunk-hashes`);
    expect(hashes.data.hashes).toHaveLength(4);
    const docs = await call("GET", `/admin/campaigns/${c}/documents`);
    expect(docs.data.documents[0]).toMatchObject({ chunks: 4, embedded: 4, lang: "en" });
  });

  it("rejects batches larger than 10 and requires the admin key", async () => {
    const c = await newCampaign();
    const chunks = Array.from({ length: 11 }, (_, i) => ({ ord: i, heading_path: "x", text: "y" }));
    expect((await call("POST", `/admin/campaigns/${c}/rules/chunks`, { doc_id: "abcdefgh", chunks })).status).toBe(400);
    expect((await call("GET", `/admin/campaigns/${c}/documents`, undefined, null)).status).toBe(401);
  });
});

describe("hybrid search across languages (16.5)", () => {
  it("finds English rules from an Italian query through the glossary", async () => {
    const c = await newCampaign();
    await loadRules(c);
    // Without glossary the Italian words do not match the English text lexically.
    const before = await call("GET", `/admin/campaigns/${c}/search?q=${encodeURIComponent("provo a muovermi in Furtività")}&k=3`);
    expect(before.status).toBe(200);
    await call("PUT", `/admin/campaigns/${c}/glossary`, { term_play: "Furtività", term_source: "Stealth", status: "approved" });
    const after = await call("GET", `/admin/campaigns/${c}/search?q=${encodeURIComponent("provo a muovermi in Furtività")}&k=3`);
    expect(after.data.bridged.en).toContain("Stealth");
    expect(after.data.results[0].heading_path).toBe("4. Skills › Stealth");
    expect(after.data.results[0].lexical_rank).toBe(1);
    expect(after.data.results[0].page_from).toBe(76);
  });

  it("ignores inactive documents", async () => {
    const c = await newCampaign();
    const docId = await loadRules(c);
    await call("PATCH", `/admin/campaigns/${c}/documents/${docId}`, { active: false });
    const res = await call("GET", `/admin/campaigns/${c}/search?q=Stealth`);
    expect(res.data.results).toHaveLength(0);
  });
});

type Section = { ord: number; heading_path: string; page_from: number; page_to: number; text: string };

/** Same rule as the server and the CLI: sha256 of "<ord>\t<sha256(heading\ntext)>" lines. */
async function contentSha(sections: Section[]) {
  const lines: string[] = [];
  for (const s of sections) lines.push(`${s.ord}\t${await sha(`${s.heading_path}\n${s.text}`)}`);
  return sha(lines.join("\n"));
}

async function uploadScenario(c: string, title: string, sections: Section[]) {
  const created = await call("POST", `/admin/campaigns/${c}/scenarios`, {
    title, page_from: sections[0]!.page_from, page_to: sections.at(-1)!.page_to, lang: "en",
    content_sha256: await contentSha(sections), expected_sections: sections.length,
  });
  expect(created.status).toBe(201);
  const sid = created.data.scenario.id as string;
  let last;
  for (let i = 0; i < sections.length; i += 10) {
    last = await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, { version: 1, sections: sections.slice(i, i + 10) });
    expect(last.status).toBe(200);
  }
  expect(last!.data.complete).toBe(true);
  return sid;
}

const filler = (key: string, n: number) =>
  `${key}. ` + Array.from({ length: n }, (_, i) => `The investigators notice detail ${i} near the ${key}.`).join(" ");

describe("scenarios (16.1) kept whole or almost whole (16.7)", () => {
  it("a short scenario enters the planner prompt whole, in its original text", async () => {
    const c = await newCampaign();
    const sections: Section[] = [
      { ord: 0, heading_path: "Introduction", page_from: 15, page_to: 15, text: "Rick and Kim Tanner moved into the house in Providence." },
      { ord: 1, heading_path: "Keeper Information", page_from: 16, page_to: 16, text: "The cellar hides a tunnel to the chapel of the cult." },
      { ord: 2, heading_path: "Keeper Information › The Cult", page_from: 17, page_to: 17, text: "Brother Ezra leads the cult from the chapel." },
    ];
    const created = await call("POST", `/admin/campaigns/${c}/scenarios`, {
      title: "Darkness Beneath the Hill", page_from: 15, page_to: 17, lang: "en",
      content_sha256: await contentSha(sections), expected_sections: 3,
    });
    const sid = created.data.scenario.id as string;
    const first = await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, { version: 1, sections: sections.slice(0, 2) });
    expect(first.data).toMatchObject({ inserted: 2, complete: false });
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/versions/1/ords`)).data.ords).toEqual([0, 1]);
    // Same ord with different text is refused; resending the same section is a no-op.
    const changed = await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, {
      version: 1, sections: [{ ...sections[0]!, text: "something else" }],
    });
    expect(changed.status).toBe(400);
    const rest = await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, { version: 1, sections: sections.slice(1) });
    expect(rest.data).toMatchObject({ inserted: 1, skipped: 1, complete: true });

    let detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data).toMatchObject({ mode: "full", playable: false });
    expect(detail.data.chapters).toHaveLength(2); // Introduction, Keeper Information

    const calls = mockLlm(() => "Tono cupo, voci sussurrate.");
    expect((await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/prepare`)).status).toBe(202);
    await drainJobs(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)));
    expect(calls).toHaveLength(1); // only the narrator excerpt: nothing is summarized
    expect(calls[0]!.body.reasoning_effort).toBe("none");
    expect(calls[0]!.user).toContain("Brother Ezra leads the cult");
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "excerpt" });
    detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data.playable).toBe(true);

    const preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("scendo in cantina")}`);
    expect(preview.data.mode).toBe("full");
    const scenarioBlock = preview.data.blocks.find((b: { name: string }) => b.name === "scenario");
    for (const s of sections) expect(scenarioBlock.text).toContain(s.text);
    expect(scenarioBlock.text).toContain("### Keeper Information › The Cult [p. 17]");

    // Editing the excerpt removes the approval.
    await call("PUT", `/admin/campaigns/${c}/scenarios/${sid}/excerpt`, { text: "Altro tono." });
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`)).data.playable).toBe(false);
  });

  it("refuses a version whose sections do not match content_sha256", async () => {
    const c = await newCampaign();
    const sections: Section[] = [{ ord: 0, heading_path: "A", page_from: 1, page_to: 1, text: "one" }];
    const created = await call("POST", `/admin/campaigns/${c}/scenarios`, {
      title: "X", lang: "en", content_sha256: await sha("wrong"), expected_sections: 1,
    });
    const res = await call("POST", `/admin/campaigns/${c}/scenarios/${created.data.scenario.id}/sections`, { version: 1, sections });
    expect(res.status).toBe(400);
    expect(res.data.message).toContain("content_sha256");
  });

  it("a long campaign gets index + sheets per chapter, the current chapter in original text, a window if too long", async () => {
    const c = await newCampaign();
    const sections: Section[] = [];
    const add = (chapter: string, n: number, page: number) => {
      for (let i = 0; i < n; i++) {
        sections.push({
          ord: sections.length, heading_path: `${chapter} › Part ${i}`, page_from: page + i, page_to: page + i,
          text: filler(`${chapter} clue ${i}`, 36), // ~600 tokens each
        });
      }
    };
    add("Arrival", 6, 10);
    add("The Asylum", 30, 20); // ~18k tokens: more than the 15k chapter budget
    add("Finale", 6, 60);
    const sid = await uploadScenario(c, "Long Campaign", sections);
    let detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data.mode).toBe("long");
    expect(detail.data.chapters.map((x: { title: string }) => x.title)).toEqual(["Arrival", "The Asylum", "Finale"]);

    const calls = mockLlm((system, user) => {
      if (system.startsWith("In <capitolo>")) {
        const title = /<capitolo titolo="([^"]+)"/.exec(user)![1];
        return JSON.stringify({
          indice: [{ sezione: `${title} › Part 0`, pagina: 1, righe: `Cosa accade in ${title}.` }],
          schede: [
            { tipo: "npc", nome: `Doctor of ${title}`, pagina: 2, testo: `Original words about the doctor of ${title}.` },
            { tipo: "bogus", nome: `Thing of ${title}`, pagina: 3, testo: "An odd thing." },
          ],
        });
      }
      return "Tono e voci.";
    });
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/prepare`);
    await drainJobs(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)));
    expect(calls.filter((x) => x.system.startsWith("In <capitolo>"))).toHaveLength(3);
    expect(calls).toHaveLength(4); // + excerpt
    // JOB_SLICE_MS=0: one chapter per alarm, and a slice is not a failed attempt.
    const prepJob = (await call("GET", `/admin/campaigns/${c}/jobs`)).data.jobs[0];
    expect(prepJob).toMatchObject({ kind: "scenario_prepare", status: "done", attempts: 1 });

    detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data.references).toHaveLength(6);
    expect(detail.data.references.find((r: { name: string }) => r.name === "Thing of Finale").kind).toBe("other");
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "excerpt" });
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "chapter", chapter: 0 });
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`)).data.playable).toBe(false);
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "all_chapters" });
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`)).data.playable).toBe(true);

    // Editing a sheet removes the approval of its chapter only.
    const ref = detail.data.references.find((r: { name: string }) => r.name === "Doctor of Finale");
    await call("PATCH", `/admin/campaigns/${c}/scenarios/${sid}/reference/${ref.id}`, { text: "Corrected words." });
    detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data.playable).toBe(false);
    expect(detail.data.chapters.map((x: { approved_at: string | null }) => x.approved_at !== null)).toEqual([true, true, false]);
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "chapter", chapter: 2 });

    // Chapter 0: whole, original text; sheets of chapter 0 plus those named in the action.
    const q = encodeURIComponent("parlo con Doctor of Finale degli indizi");
    let preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=0&q=${q}`);
    const get = (name: string) => preview.data.blocks.find((b: { name: string }) => b.name === name);
    expect(preview.data.mode).toBe("long");
    for (const s of sections.slice(0, 6)) expect(get("capitolo_in_corso").text).toContain(s.text);
    expect(get("indice_campagna").text).toContain("▶ 1. Arrival");
    expect(get("indice_campagna").text).toContain("Cosa accade in The Asylum.");
    expect(get("schede_scenario").text).toContain("Doctor of Arrival");
    expect(get("schede_scenario").text).toContain("Corrected words."); // named in the action
    expect(get("schede_scenario").text).not.toContain("Doctor of The Asylum");
    expect(get("passi_scenario").tokens).toBeLessThanOrEqual(3000);
    for (const s of sections.slice(0, 6)) expect(get("passi_scenario").text).not.toContain(s.text);

    // Chapter 1 is longer than 15k tokens: a window around the focus section, original text.
    // Forward to the end of the chapter first (30..35), then backward while it fits.
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=1&focus=30&q=${q}`);
    const chapterBlock = get("capitolo_in_corso");
    expect(chapterBlock.tokens).toBeLessThanOrEqual(15_000);
    expect(chapterBlock.tokens).toBeGreaterThan(14_000);
    for (const i of [15, 30, 35]) expect(chapterBlock.text).toContain(sections[i]!.text);
    expect(chapterBlock.text).not.toContain(sections[6]!.text);
    const scenarioTokens = ["indice_campagna", "capitolo_in_corso", "schede_scenario", "passi_scenario"]
      .reduce((n, name) => n + get(name).tokens, 0);
    expect(scenarioTokens).toBeLessThanOrEqual(25_000);

    // Huge indexes (Orient Express: ~39k tokens): titles of every chapter, the current chapter's
    // lines first (cut if needed), the others only while they fit.
    const lines = (tag: string) => Array.from({ length: 300 }, (_, i) => `- ${tag} section ${i}: something happens here in many words.`).join("\n");
    for (const ord of [0, 1, 2]) await call("PUT", `/admin/campaigns/${c}/scenarios/${sid}/chapters/${ord}`, { index_text: lines(`C${ord}`) });
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=2&q=${q}`);
    const index = get("indice_campagna");
    expect(index.tokens).toBeLessThanOrEqual(4_000);
    expect(index.text).toContain("1. Arrival");
    expect(index.text).toMatch(/▶ 3\. Finale \(pp\. [^)]*\)\n- C2 section 0:/);
    expect(index.text).not.toContain("C0 section");
  });
});

describe("rules compressed (16.7)", () => {
  it("puts the approved digest, at most 2 relevant chunks and only the glossary terms in use", async () => {
    const c = await newCampaign();
    await loadRules(c);
    await call("PUT", `/admin/campaigns/${c}/glossary`, { term_play: "Furtività", term_source: "Stealth", status: "approved" });
    await call("PUT", `/admin/campaigns/${c}/glossary`, { term_play: "Sanità Mentale", term_source: "Sanity", status: "approved" });
    await call("PUT", `/admin/campaigns/${c}/digest`, { text: "Prove percentuali (Skill Roll)." });
    const sections: Section[] = [{ ord: 0, heading_path: "Start", page_from: 1, page_to: 1, text: "The guard sleeps by the gate." }];
    const sid = await uploadScenario(c, "Tiny", sections);

    let preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("provo Furtività per superare la guardia")}`);
    const get = (name: string) => preview.data.blocks.find((b: { name: string }) => b.name === name);
    expect(get("digest_regole").text).toBe(""); // not approved yet: never in the prompt
    expect(get("glossario").text).toBe("Furtività = Stealth");
    expect(get("regole").text).toContain("Stealth is the art");
    expect((get("regole").text.match(/^### /gm) ?? []).length).toBeLessThanOrEqual(2);

    await call("POST", `/admin/campaigns/${c}/digest/approve`);
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("saluto la guardia")}`);
    expect(get("digest_regole").text).toContain("Skill Roll");
    expect(get("glossario").text).toBe("");
  });

  it("builds the rules digest by chapter (map) then reduce, proposes glossary terms, resumes after failure", async () => {
    const c = await newCampaign();
    await loadRules(c);
    let failOnce = true;
    const calls = mockLlm((system, user) => {
      if (system.startsWith("Hai un capitolo")) {
        if (user.includes("8. Sanity") && failOnce) {
          failOnce = false;
          return "non è json";
        }
        return JSON.stringify({ sintesi: `Sintesi di ${user.slice(20, 40)}`, glossario: [{ it: "Furtività", orig: "Stealth" }] });
      }
      return "Digest finale: prove percentuali (Skill Roll).";
    });
    expect((await call("POST", `/admin/campaigns/${c}/digest`)).status).toBe(202);
    const stub = env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c));
    await drainJobs(stub); // the first attempt fails on chapter 8 and the job is retried
    const jobs = await call("GET", `/admin/campaigns/${c}/jobs`);
    expect(jobs.data.jobs[0]).toMatchObject({ status: "done", attempts: 2 });
    // Resume: chapters already summarized are not sent again, the failed one is.
    const mapCalls = (chapter: string) => calls.filter((x) => x.system.startsWith("Hai un capitolo") && x.user.includes(chapter)).length;
    expect([mapCalls("4. Skills"), mapCalls("5. Game System"), mapCalls("8. Sanity")]).toEqual([1, 1, 2]);
    expect(calls.filter((x) => x.system.startsWith("In <sintesi_capitoli>"))).toHaveLength(1);

    const digest = await call("GET", `/admin/campaigns/${c}/digest`);
    expect(digest.data.digest.text).toContain("Digest finale");
    expect(digest.data.digest.approved_at).toBeNull();
    expect(digest.data.parts).toHaveLength(3); // chapters 4, 5, 8
    await call("POST", `/admin/campaigns/${c}/digest/approve`);
    expect((await call("GET", `/admin/campaigns/${c}/digest`)).data.digest.approved_at).not.toBeNull();

    const glossary = await call("GET", `/admin/campaigns/${c}/glossary?status=proposed`);
    expect(glossary.data.glossary).toEqual([expect.objectContaining({ term_play: "Furtività", term_source: "Stealth" })]);
  });
});

/**
 * Runs queued jobs deterministically: makes them due and fires the alarm, `rounds` times or until
 * the queue is empty. Waits for a job Miniflare may already be running on its own alarm.
 */
async function drainJobs(stub: DurableObjectStub, rounds = 50) {
  for (let i = 0; i < rounds; i++) {
    const pending = await runInDurableObject(stub, async (_i: unknown, state: DurableObjectState) => {
      const n = state.storage.sql
        .exec<{ n: number }>("SELECT count(*) AS n FROM jobs WHERE status IN ('queued','running')")
        .one().n;
      state.storage.sql.exec("UPDATE jobs SET run_after = ? WHERE status = 'queued'", new Date(0).toISOString());
      if (n) await state.storage.setAlarm(Date.now());
      return n;
    });
    if (!pending) return;
    await runDurableObjectAlarm(stub);
    await new Promise((r) => setTimeout(r, 20)); // lets a job started by Miniflare's own alarm finish
  }
}
