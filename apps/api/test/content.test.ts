import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drainJobs } from "./helpers/jobs";
import type { CampaignDO } from "../src/do/campaign";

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
  it("finds a spell's rules by its heading, or its family's (Call Hastur → Call Deity)", async () => {
    const c = await newCampaign();
    const doc = await call("POST", `/admin/campaigns/${c}/documents`, { kind: "rules", title: "Core Rulebook", sha256: await sha("grimoire"), lang: "en", pages: 448 });
    const spells = [
      { heading_path: "12. Grimoire › Spells › Bless Blade", text: "Cost: 5 POW; 1D4 Sanity points. Casting time: 1 hour. The blade can harm creatures." },
      { heading_path: "12. Grimoire › Call and Dismiss Deity Spells › Call Deity", text: "Cost: 1+ magic points per person; 1D10 Sanity points. The total of the magic points spent is the percentage chance." },
      { heading_path: "12. Grimoire › Spells › Cause/Cure Blindness", text: "Cost: 8 magic points. Casting time: 1 day." },
      { heading_path: "12. Grimoire › Spells › Contact Spells", text: "Contact spells in general." },
      { heading_path: "12. Grimoire › Spells › Contact Deity Spells", text: "Cost: 5 POW; 1D6 Sanity points." },
      { heading_path: "6. Combat › The Combat Round", text: "Characters act in DEX order." },
    ];
    await call("POST", `/admin/campaigns/${c}/rules/chunks`, { doc_id: doc.data.document.id, chunks: spells.map((r, i) => ({ ord: i, heading_path: r.heading_path, page_from: 246, page_to: 246, text: r.text })) });
    const stub = env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c));
    await runInDurableObject(stub, async (instance: CampaignDO) => {
      const i = instance as unknown as { headingChunk(n: string): { heading_path: string } | null; rulesContext(...a: unknown[]): Promise<{ name: string; text: string }[]> };
      expect(i.headingChunk("Bless Blade")?.heading_path).toBe("12. Grimoire › Spells › Bless Blade");
      expect(i.headingChunk("Call Hastur")?.heading_path).toBe("12. Grimoire › Call and Dismiss Deity Spells › Call Deity");
      expect(i.headingChunk("Cure Blindness")?.heading_path).toBe("12. Grimoire › Spells › Cause/Cure Blindness");
      expect(i.headingChunk("Cause/Cure Blindness")?.heading_path).toBe("12. Grimoire › Spells › Cause/Cure Blindness");
      expect(i.headingChunk("Contact Deity (Nodens)")?.heading_path).toBe("12. Grimoire › Spells › Contact Deity Spells");
      expect(i.headingChunk("Contact Ghoul")?.heading_path).toBe("12. Grimoire › Spells › Contact Spells");
      expect(i.headingChunk("Mindblast")).toBeNull();
      const blocks = await i.rulesContext("un'azione qualsiasi", "", "en", undefined, ["Call Hastur"]);
      expect(blocks.find((b) => b.name === "regole")!.text).toContain("1D10 Sanity points");
    });
  });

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

    // Narrative turns read wider (Riccardo, 22/12/2026: ~100k planner, ~20k of pure scenario): the current
    // chapter, then the other chapters whole while they fit, in story order (The Asylum, ~18k, does not).
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=0&q=${q}&wide=1`);
    for (const s of sections.slice(0, 6)) expect(get("capitolo_in_corso").text).toContain(s.text);
    const others = get("altri_capitoli").text as string;
    expect(others).toContain("## Capitolo 3: Finale");
    for (const s of sections.slice(36)) expect(others).toContain(s.text);
    expect(others).not.toContain("The Asylum clue");
    expect(get("schede_scenario").text).toContain("Doctor of Arrival");
    expect(get("schede_scenario").text).toContain("Corrected words."); // Finale is in the prompt: its sheets too
    expect(get("schede_scenario").text).not.toContain("Doctor of The Asylum");
    expect(get("capitolo_in_corso").tokens + get("altri_capitoli").tokens).toBeLessThanOrEqual(20_000);
    expect(get("indice_campagna").tokens).toBeLessThanOrEqual(3_000);
  });
});

describe("handouts, maps and images (16.8)", () => {
  it("links handouts to the chapter that cites them; the planner sees only approved player handouts of that chapter", async () => {
    const c = await newCampaign();
    const sections: Section[] = [];
    const add = (chapter: string, n: number, page: number, extra = "") => {
      for (let i = 0; i < n; i++) {
        sections.push({
          ord: sections.length, heading_path: `${chapter} › Part ${i}`, page_from: page + i, page_to: page + i,
          text: (i === 1 ? extra + " " : "") + filler(`${chapter} clue ${i}`, 36),
        });
      }
    };
    add("London", 20, 10, "When they read the paper, give the players London Handout #10. Then they go home.");
    add("Paris", 20, 40, "The diary is in the desk. Give them London Handout #1, the newspaper clipping about Makryat. They gasp.");
    const sid = await uploadScenario(c, "Orient", sections);
    const img = (label: string | null, kind: string, page: number, byte: number) => ({
      source_name: "Handouts.pdf", page, ord: 0, kind, label, scenario_id: sid, mime: "image/jpeg", width: 300, height: 400,
      data_base64: btoa(String.fromCharCode(0xff, 0xd8, byte, byte, 0xff, 0xd9)),
    });

    const h1 = await call("POST", `/admin/campaigns/${c}/images`, img("London Handout #1", "player", 11, 1));
    expect(h1.status).toBe(201);
    expect(h1.data.image).toMatchObject({ chapters: [1], category: "handout", approved_at: null }); // "#1" is not "#10"
    expect(h1.data.image.description).toBe("Give them London Handout #1, the newspaper clipping about Makryat.");
    expect((await call("POST", `/admin/campaigns/${c}/images`, img("London Handout #1", "player", 11, 1))).status).toBe(200); // same bytes
    const h10 = (await call("POST", `/admin/campaigns/${c}/images`, img("London Handout #10", "player", 12, 2))).data.image;
    expect(h10.chapters).toEqual([0]);
    const keeper = (await call("POST", `/admin/campaigns/${c}/images`, img("Paris Keeper Map", "keeper", 90, 3))).data.image;

    // The bytes, only with the admin key.
    const file = await exports.default.fetch(new Request(`https://api.test/admin/campaigns/${c}/images/${h1.data.image.id}/file`, { headers: { "x-admin-key": ADMIN } }));
    expect(file.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 1, 1, 0xff, 0xd9]));
    expect((await exports.default.fetch(new Request(`https://api.test/admin/campaigns/${c}/images/${h1.data.image.id}/file`))).status).toBe(401);

    const handouts = async (chapter: number) => {
      const p = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=${chapter}&q=${encodeURIComponent("leggo il giornale")}`);
      return p.data.blocks.find((b: { name: string }) => b.name === "handout").text as string;
    };
    expect(await handouts(1)).toBe(""); // nothing approved: nothing showable
    await call("POST", `/admin/campaigns/${c}/images/approve`, { ids: [h1.data.image.id, h10.id, keeper.id] });
    expect(await handouts(1)).toBe("- «London Handout #1»: Give them London Handout #1, the newspaper clipping about Makryat.");
    expect(await handouts(0)).toContain("London Handout #10");
    expect(await handouts(0)).not.toContain("Keeper Map"); // keeper material is never showable

    // Labels are what the planner writes in `mostra`: unique within the scenario.
    expect((await call("PATCH", `/admin/campaigns/${c}/images/${h10.id}`, { label: "london handout #1" })).status).toBe(400);
    // An edit removes the approval; a new label links the image again.
    const edited = await call("PATCH", `/admin/campaigns/${c}/images/${h10.id}`, { label: "London Handout #1b" });
    expect(edited.data).toMatchObject({ approved_at: null, chapters: [0] }); // not cited: keeps its chapter
    expect(await handouts(0)).toBe("");
    const list = await call("GET", `/admin/campaigns/${c}/images?status=approved`);
    expect(list.data.images.map((x: { label: string }) => x.label).sort()).toEqual(["London Handout #1", "Paris Keeper Map"]);
    expect(list.data.images[0].data).toBeUndefined();
    expect((await call("DELETE", `/admin/campaigns/${c}/images/${keeper.id}`)).status).toBe(200);
    expect((await call("GET", `/admin/campaigns/${c}/images`)).data.totals.n).toBe(2);
  });
});

describe("maps as places (16.8)", () => {
  it("links a map to its chapter and place through the book page it refers to; whole-campaign maps show everywhere", async () => {
    const c = await newCampaign();
    const sections: Section[] = [];
    const add = (chapter: string, n: number, page: number, heading = "") => {
      for (let i = 0; i < n; i++) {
        sections.push({
          ord: sections.length, heading_path: `II · ${chapter} › ${i === 1 && heading ? heading : `Part ${i}`}`, page_from: page + i, page_to: page + i,
          text: filler(`${chapter} clue ${i}`, 36),
        });
      }
    };
    add("Dancers: London 1923", 20, 10, "London 1923 Map");
    add("Les Fleurs Du Mal: Paris 1923", 20, 100);
    const sid = await uploadScenario(c, "Orient", sections);
    const img = (extra: Record<string, unknown>, byte: number) => ({
      source_name: "Handouts.pdf", page: 55, kind: "player", scenario_id: sid, mime: "image/jpeg", width: 900, height: 1200,
      data_base64: btoa(String.fromCharCode(0xff, 0xd8, byte, 0xff, 0xd9)), ...extra,
    });
    // "BOOK II, PAGE 9" printed = PDF page 11 of Book II: the "London 1923 Map" section.
    // No category given: an unlabelled image pointing at a "… Map" page is a map.
    const london = (await call("POST", `/admin/campaigns/${c}/images`, img({ refs: [{ part: "II", page: 11 }] }, 1))).data.image;
    expect(london).toMatchObject({ category: "map", place: "London 1923", chapters: [0], label: null });
    const train = (await call("POST", `/admin/campaigns/${c}/images`, img({ category: "map", label: "Pianta del treno: vagone letto", place: "Orient Express" }, 2))).data.image;
    expect(train.chapters).toBeNull(); // no reference: the whole campaign

    // Names for the table: the admin labels the map; it can serve more than one chapter.
    await call("PATCH", `/admin/campaigns/${c}/images/${london.id}`, { label: "Mappa di Londra (1923)", description: "Le zone della città e i luoghi numerati." });
    expect((await call("PATCH", `/admin/campaigns/${c}/images/${london.id}`, { chapters: [0, 7] })).status).toBe(400); // only 2 chapters
    const both = await call("PATCH", `/admin/campaigns/${c}/images/${london.id}`, { chapters: [1, 0] });
    expect(both.data).toMatchObject({ chapters: [0, 1], place: "London 1923", label: "Mappa di Londra (1923)" });
    await call("POST", `/admin/campaigns/${c}/images/approve`, { ids: [london.id, train.id] });

    const maps = async (chapter: number) => {
      const p = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?chapter=${chapter}&q=${encodeURIComponent("dove siamo?")}`);
      return p.data.blocks.find((b: { name: string }) => b.name === "mappe").text as string;
    };
    expect(await maps(1)).toBe(
      "- «Mappa di Londra (1923)» — luogo: London 1923: Le zone della città e i luoghi numerati.\n" +
      "- «Pianta del treno: vagone letto» — luogo: Orient Express",
    );
    await call("PATCH", `/admin/campaigns/${c}/images/${london.id}`, { chapters: [0] });
    await call("POST", `/admin/campaigns/${c}/images/approve`, { ids: [london.id] });
    expect(await maps(1)).toBe("- «Pianta del treno: vagone letto» — luogo: Orient Express");
    expect((await call("GET", `/admin/campaigns/${c}/images?category=map`)).data.images).toHaveLength(2);
  });
});

describe("scenario written for another edition (16.9)", () => {
  it("needs an approved conversion block, built from chosen pages, placed after the digest", async () => {
    const c = await newCampaign();
    const docId = await loadRules(c);
    const sections: Section[] = [
      { ord: 0, heading_path: "Introduction", page_from: 3, page_to: 3, text: "An old scenario with STR 14 cultists." },
    ];
    const created = await call("POST", `/admin/campaigns/${c}/scenarios`, {
      title: "Old One", page_from: 3, page_to: 3, lang: "en", rules_edition: "CoC 5.5",
      content_sha256: await contentSha(sections), expected_sections: 1,
    });
    const sid = created.data.scenario.id as string;
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/sections`, { version: 1, sections });
    const calls = mockLlm((system) => (system.startsWith("Uno scenario") ? "Caratteristiche ×5 (characteristics ×5)." : "Tono cupo."));
    const sources = [{ doc_id: docId, page_from: 80, page_to: 92 }];

    // Same edition as the game, or game edition unknown: nothing to convert.
    expect((await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/conversion`, { sources })).status).toBe(400);
    await call("PUT", `/admin/campaigns/${c}/rules-edition`, { rules_edition: "CoC 7e" });
    let detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data).toMatchObject({ needs_conversion: true, game_rules_edition: "CoC 7e", conversion: null });

    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/prepare`);
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "excerpt" });
    await drainJobs(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)));
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/approve`, { what: "excerpt" });
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`)).data.playable).toBe(false); // conversion missing

    expect((await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/conversion`, { sources })).status).toBe(202);
    await drainJobs(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(c)));
    const conv = calls.find((x) => x.system.startsWith("Uno scenario"))!;
    expect(conv.user).toContain("<edizione_scenario>CoC 5.5</edizione_scenario>");
    expect(conv.user).toContain("Regular success"); // p. 82
    expect(conv.user).toContain("bonus die"); // p. 91
    expect(conv.user).not.toContain("Stealth is the art"); // p. 76, outside the pages chosen
    detail = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`);
    expect(detail.data.conversion.approved_at).toBeNull();
    let preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("attacco")}`);
    const names = () => preview.data.blocks.map((b: { name: string }) => b.name);
    const conversion = () => preview.data.blocks.find((b: { name: string }) => b.name === "conversione");
    expect(conversion().text).toBe(""); // not approved: never in the prompt
    await call("POST", `/admin/campaigns/${c}/scenarios/${sid}/conversion/approve`);
    expect((await call("GET", `/admin/campaigns/${c}/scenarios/${sid}`)).data.playable).toBe(true);
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("attacco")}`);
    expect(conversion().text).toContain("×5");
    expect(names().indexOf("conversione")).toBe(names().indexOf("digest_regole") + 1);

    // Same edition again (corrected by the admin): the block leaves the prompt.
    await call("PUT", `/admin/campaigns/${c}/scenarios/${sid}/rules-edition`, { rules_edition: "coc 7E" });
    preview = await call("GET", `/admin/campaigns/${c}/scenarios/${sid}/context-preview?q=${encodeURIComponent("attacco")}`);
    expect(conversion().text).toBe("");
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


// Copy to production (Riccardo, 21/12/2026): tools/copy_campaign.py does these same calls between two servers.
describe("copying a campaign to another server", () => {
  async function raw(method: string, path: string, body?: string) {
    const res = await exports.default.fetch(new Request("https://api.test" + path, { method, headers: { "x-admin-key": ADMIN }, body }));
    return { status: res.status, text: await res.text() };
  }

  it("copies every table page by page, blobs and search index included, only into an empty campaign", async () => {
    const src = await newCampaign();
    await loadRules(src);
    const img = await call("POST", `/admin/campaigns/${src}/images`, {
      source_name: "Props.pdf", page: 3, ord: 0, kind: "player", label: "Lettera del guardiano", scenario_id: null, mime: "image/jpeg",
      width: 300, height: 400, data_base64: btoa(String.fromCharCode(0xff, 0xd8, 7, 200, 0, 0xff, 0xd9)),
    });
    expect(img.status).toBe(201);

    const manifest = (await call("GET", `/admin/campaigns/${src}/copy`)).data;
    expect(manifest.tables.map((t: { name: string }) => t.name)).not.toContain("jobs");
    expect(manifest.tables.find((t: { name: string }) => t.name === "rules_fts")).toMatchObject({ fts: true, rows: 4 });
    expect((await call("GET", `/admin/campaigns/${src}/copy`, undefined, null)).status).toBe(401);

    const dst = await newCampaign();
    expect((await call("POST", `/admin/campaigns/${dst}/copy/begin`, { schema_version: manifest.schema_version + 1 })).status).toBe(409);
    expect((await call("POST", `/admin/campaigns/${dst}/copy/begin`, { schema_version: manifest.schema_version })).status).toBe(200);
    for (const t of manifest.tables as { name: string; rows: number }[]) {
      let after = 0;
      for (;;) {
        const page = await raw("GET", `/admin/campaigns/${src}/copy/tables/${t.name}?after=${after}`);
        expect(page.status).toBe(200);
        const imp = await raw("POST", `/admin/campaigns/${dst}/copy/tables/${t.name}`, page.text);
        expect(imp.status).toBe(200);
        const next = JSON.parse(page.text).next as number | null;
        if (next === null) break;
        after = next;
      }
    }
    // Repeating a page changes nothing.
    const again = await raw("GET", `/admin/campaigns/${src}/copy/tables/rules_chunks?after=0`);
    expect((await raw("POST", `/admin/campaigns/${dst}/copy/tables/rules_chunks`, again.text)).status).toBe(200);
    expect((await call("POST", `/admin/campaigns/${dst}/copy/end`)).status).toBe(200);
    expect((await raw("POST", `/admin/campaigns/${dst}/copy/tables/rules_chunks`, again.text)).status).toBe(409); // closed

    const copied = (await call("GET", `/admin/campaigns/${dst}/copy`)).data;
    expect(copied.tables).toEqual(manifest.tables);
    const file = await exports.default.fetch(new Request(`https://api.test/admin/campaigns/${dst}/images/${img.data.image.id}/file`, { headers: { "x-admin-key": ADMIN } }));
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 7, 200, 0, 0xff, 0xd9]));
    await runInDurableObject(env.CAMPAIGN.get(env.CAMPAIGN.idFromName(dst)), async (instance: CampaignDO) => {
      const i = instance as unknown as { headingChunk(n: string): { heading_path: string } | null };
      expect(i.headingChunk("Stealth")?.heading_path).toBe("4. Skills › Stealth");
    });
    // A campaign with content never takes a copy.
    expect((await call("POST", `/admin/campaigns/${src}/copy/begin`, { schema_version: manifest.schema_version })).status).toBe(409);
  });
});
