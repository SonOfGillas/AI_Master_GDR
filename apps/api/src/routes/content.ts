import { z } from "zod";

import { campaignStub, directory, type Env } from "../env";
import { badRequest, json, notFound, parseBody } from "../http";

// Admin routes for documents, rules index, scenarios, digest, glossary (Phase 2).
// The router has already checked the admin key for every /admin/* path.

const ID = /^[A-Za-z0-9_-]{6,64}$/;
const Lang = z.enum(["it", "en"]);
const Sha = z.string().regex(/^[0-9a-f]{64}$/);
const Page = z.number().int().min(1).max(100_000).nullable().optional();

const DocBody = z.object({
  kind: z.enum(["rules", "scenario", "sheet", "other"]),
  title: z.string().trim().min(1).max(200),
  source_name: z.string().max(300).nullable().optional(),
  pages: z.number().int().min(1).max(10_000).nullable().optional(),
  sha256: Sha,
  lang: Lang,
});

const Chunk = z.object({
  ord: z.number().int().min(0).max(1_000_000),
  heading_path: z.string().max(500),
  page_from: Page,
  page_to: Page,
  text: z.string().min(1).max(12_000),
});

/** Plan 8.3: small batches (free-tier row writes and CPU). */
const MAX_BATCH = 10;

const ChunksBody = z.object({ doc_id: z.string().regex(ID), chunks: z.array(Chunk).min(1).max(MAX_BATCH) });
const ScenarioBody = z.object({
  title: z.string().trim().min(1).max(200),
  doc_id: z.string().regex(ID).nullable().optional(),
  page_from: Page,
  page_to: Page,
  lang: Lang,
  content_sha256: Sha,
  expected_sections: z.number().int().min(1).max(20_000),
  scenario_id: z.string().regex(ID).optional(),
  rules_edition: z.string().trim().min(1).max(60).nullable().optional(),
});
const EditionBody = z.object({ rules_edition: z.string().trim().min(1).max(60).nullable() });
const ConversionStart = z.object({
  sources: z
    .array(z.object({ doc_id: z.string().regex(ID), page_from: z.number().int().min(1), page_to: z.number().int().min(1) }))
    .min(1)
    .max(10),
});
const SectionsBody = z.object({ version: z.number().int().min(1), sections: z.array(Chunk).min(1).max(MAX_BATCH) });
const ExcerptBody = z.object({ text: z.string().min(1).max(10_000) });
const ChapterBody = z.object({ index_text: z.string().min(1).max(40_000) });
const ReferencePatch = z
  .object({
    kind: z.enum(["npc", "place", "clue", "secret", "item", "other"]).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    text: z.string().min(1).max(8_000).optional(),
    delete: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "nessun campo");
const ApproveBody = z.object({
  what: z.enum(["excerpt", "chapter", "all_chapters"]),
  chapter: z.number().int().min(0).optional(),
});
const DigestPatch = z.object({ text: z.string().min(1).max(40_000) });
const GlossaryBody = z.object({
  term_play: z.string().trim().min(1).max(80),
  term_source: z.string().trim().min(1).max(80),
  status: z.enum(["proposed", "approved", "rejected"]),
  note: z.string().max(300).nullable().optional(),
});
const DocPatch = z.object({ active: z.boolean() });
const ImageKind = z.enum(["player", "keeper", "illustration"]);
const ImageCategory = z.enum(["handout", "map", "prop"]);
const Place = z.string().trim().min(1).max(120).nullable();
const Chapters = z.array(z.number().int().min(0).max(10_000)).max(200).nullable();
const Label = z.string().trim().min(1).max(120).nullable();
const ImageBody = z.object({
  source_name: z.string().max(300).nullable().optional(),
  page: z.number().int().min(1).max(100_000),
  ord: z.number().int().min(0).max(1000).default(0),
  kind: ImageKind,
  category: ImageCategory.default("handout"),
  label: Label.optional(),
  place: Place.optional(),
  // Pages of the scenario the image belongs to (PDF pages; part = heading prefix of a multi-book campaign).
  refs: z.array(z.object({ part: z.string().max(20).nullable(), page: z.number().int().min(1).max(100_000) })).max(20).default([]),
  caption: z.string().max(2000).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  scenario_id: z.string().regex(ID).nullable().optional(),
  mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  // 1.9 MB of bytes, as base64.
  data_base64: z.string().min(4).max(2_600_000),
});
const ImagePatch = z
  .object({
    kind: ImageKind.optional(),
    category: ImageCategory.optional(),
    label: Label.optional(),
    place: Place.optional(),
    description: z.string().max(1000).nullable().optional(),
    scenario_id: z.string().regex(ID).nullable().optional(),
    chapters: Chapters.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "nessun campo");
const ImageApprove = z.object({ ids: z.array(z.string().regex(ID)).min(1).max(500), approved: z.boolean().default(true) });

export function fromBase64(b64: string): Uint8Array {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    throw badRequest("data_base64 non valido");
  }
}

export async function campaignFor(env: Env, campaignId: string) {
  if (!ID.test(campaignId) || !(await directory(env).getCampaign(campaignId))) throw notFound("Campagna non trovata");
  return campaignStub(env, campaignId);
}

const intParam = (value: string | undefined, what: string) => {
  const n = Number(value);
  if (!value || !Number.isInteger(n) || n < 0) throw notFound(`${what} non trovato`);
  return n;
};

const id = (value: string | undefined, what: string) => {
  if (!value || !ID.test(value)) throw notFound(`${what} non trovato`);
  return value;
};

export type ContentHandler = (request: Request, env: Env, params: string[]) => Promise<Response>;

const RollablesSource = z.object({ doc_id: z.string().regex(ID), page_from: z.number().int().min(1), page_to: z.number().int().min(1) });
const RollablesStart = z.object({ sources: z.array(RollablesSource).min(1).max(6) });

export const contentRoutes: [string, string, ContentHandler][] = [
  ["GET", "rollables", async (_r, env, [c]) => json({ rollables: await (await campaignFor(env, c!)).rollablesView() })],
  [
    "POST",
    "rollables",
    async (r, env, [c]) => {
      const { sources } = await parseBody(r, RollablesStart);
      return json({ job_id: await (await campaignFor(env, c!)).startRollables(sources) }, 202);
    },
  ],
  [
    "PUT",
    "rollables",
    async (r, env, [c]) => {
      let raw: unknown;
      try {
        raw = await r.json();
      } catch {
        throw badRequest("Corpo JSON non valido");
      }
      return json({ rollables: await (await campaignFor(env, c!)).updateRollables(raw) });
    },
  ],
  ["POST", "rollables/approve", async (_r, env, [c]) => json({ rollables: await (await campaignFor(env, c!)).approveRollables() })],
  ["GET", "documents", async (_r, env, [c]) => json({ documents: await (await campaignFor(env, c!)).listDocuments() })],
  [
    "POST",
    "documents",
    async (r, env, [c]) => {
      const body = await parseBody(r, DocBody);
      const res = await (await campaignFor(env, c!)).createDocument({
        ...body,
        source_name: body.source_name ?? null,
        pages: body.pages ?? null,
      });
      return json(res, res.existing ? 200 : 201);
    },
  ],
  [
    "PATCH",
    "documents/:id",
    async (r, env, [c, d]) => {
      const body = await parseBody(r, DocPatch);
      return json({ document: await (await campaignFor(env, c!)).setDocumentActive(id(d, "Documento"), body.active) });
    },
  ],
  [
    "GET",
    "documents/:id/chunk-hashes",
    async (_r, env, [c, d]) => json({ hashes: await (await campaignFor(env, c!)).chunkHashes(id(d, "Documento")) }),
  ],
  [
    "POST",
    "rules/chunks",
    async (r, env, [c]) => {
      const body = await parseBody(r, ChunksBody);
      const chunks = body.chunks.map((x) => ({ ...x, page_from: x.page_from ?? null, page_to: x.page_to ?? null }));
      return json(await (await campaignFor(env, c!)).addRuleChunks(body.doc_id, chunks));
    },
  ],
  [
    "GET",
    "search",
    async (r, env, [c]) => {
      const url = new URL(r.url);
      const q = (url.searchParams.get("q") ?? "").trim();
      if (!q || q.length > 1000) throw badRequest("Parametro q mancante o troppo lungo");
      const kind = url.searchParams.get("kind") === "scenario" ? "scenario" : "rules";
      const scenarioId = url.searchParams.get("scenario_id") ?? undefined;
      const k = Number(url.searchParams.get("k") ?? 5) || 5;
      return json(await (await campaignFor(env, c!)).search(q, { kind, scenarioId, k }));
    },
  ],
  ["GET", "scenarios", async (_r, env, [c]) => json({ scenarios: await (await campaignFor(env, c!)).listScenarios() })],
  [
    "POST",
    "scenarios",
    async (r, env, [c]) => {
      const b = await parseBody(r, ScenarioBody);
      const res = await (await campaignFor(env, c!)).createScenario({
        title: b.title,
        doc_id: b.doc_id ?? null,
        page_from: b.page_from ?? null,
        page_to: b.page_to ?? null,
        lang: b.lang,
        content_sha256: b.content_sha256,
        expected_sections: b.expected_sections,
        scenario_id: b.scenario_id,
        rules_edition: b.rules_edition,
      });
      return json(res, res.existing ? 200 : 201);
    },
  ],
  ["GET", "scenarios/:id", async (_r, env, [c, s]) => json(await (await campaignFor(env, c!)).getScenario(id(s, "Scenario")))],
  // 16.9: editions and the conversion block.
  [
    "PUT",
    "rules-edition",
    async (r, env, [c]) => json(await (await campaignFor(env, c!)).setGameRulesEdition((await parseBody(r, EditionBody)).rules_edition)),
  ],
  [
    "PUT",
    "scenarios/:id/rules-edition",
    async (r, env, [c, s]) =>
      json(await (await campaignFor(env, c!)).setScenarioRulesEdition(id(s, "Scenario"), (await parseBody(r, EditionBody)).rules_edition)),
  ],
  [
    "POST",
    "scenarios/:id/conversion",
    async (r, env, [c, s]) =>
      json({ job_id: await (await campaignFor(env, c!)).startConversion(id(s, "Scenario"), (await parseBody(r, ConversionStart)).sources) }, 202),
  ],
  [
    "PUT",
    "scenarios/:id/conversion",
    async (r, env, [c, s]) => json(await (await campaignFor(env, c!)).updateConversion(id(s, "Scenario"), (await parseBody(r, DigestPatch)).text)),
  ],
  [
    "POST",
    "scenarios/:id/conversion/approve",
    async (_r, env, [c, s]) => json(await (await campaignFor(env, c!)).approveConversion(id(s, "Scenario"))),
  ],
  [
    "GET",
    "scenarios/:id/versions/:id/ords",
    async (_r, env, [c, s, v]) =>
      json({ ords: await (await campaignFor(env, c!)).scenarioSectionOrds(id(s, "Scenario"), intParam(v, "Versione")) }),
  ],
  [
    "POST",
    "scenarios/:id/sections",
    async (r, env, [c, s]) => {
      const b = await parseBody(r, SectionsBody);
      const sections = b.sections.map((x) => ({ ...x, page_from: x.page_from ?? null, page_to: x.page_to ?? null }));
      return json(await (await campaignFor(env, c!)).addScenarioSections(id(s, "Scenario"), b.version, sections));
    },
  ],
  [
    "POST",
    "scenarios/:id/prepare",
    async (_r, env, [c, s]) => json({ job_id: await (await campaignFor(env, c!)).startScenarioPrepare(id(s, "Scenario")) }, 202),
  ],
  [
    "PUT",
    "scenarios/:id/excerpt",
    async (r, env, [c, s]) => json(await (await campaignFor(env, c!)).updateExcerpt(id(s, "Scenario"), (await parseBody(r, ExcerptBody)).text)),
  ],
  [
    "PUT",
    "scenarios/:id/chapters/:id",
    async (r, env, [c, s, ch]) =>
      json(
        await (await campaignFor(env, c!)).updateChapterIndex(
          id(s, "Scenario"),
          intParam(ch, "Capitolo"),
          (await parseBody(r, ChapterBody)).index_text,
        ),
      ),
  ],
  [
    "PATCH",
    "scenarios/:id/reference/:id",
    async (r, env, [c, s, ref]) =>
      json(await (await campaignFor(env, c!)).updateReference(id(s, "Scenario"), intParam(ref, "Scheda"), await parseBody(r, ReferencePatch))),
  ],
  [
    "POST",
    "scenarios/:id/approve",
    async (r, env, [c, s]) => {
      const b = await parseBody(r, ApproveBody);
      return json(await (await campaignFor(env, c!)).approveScenario(id(s, "Scenario"), b.what, b.chapter));
    },
  ],
  [
    "GET",
    "scenarios/:id/context-preview",
    async (r, env, [c, s]) => {
      const url = new URL(r.url);
      const q = (url.searchParams.get("q") ?? "").trim();
      if (!q || q.length > 2000) throw badRequest("Parametro q (l'azione di prova) mancante o troppo lungo");
      const chapter = url.searchParams.get("chapter");
      const focus = url.searchParams.get("focus");
      return json(
        await (await campaignFor(env, c!)).plannerContextPreview(id(s, "Scenario"), {
          query: q,
          chapterOrd: chapter === null ? undefined : intParam(chapter, "Capitolo"),
          focusSectionOrd: focus === null ? undefined : intParam(focus, "Sezione"),
          wide: url.searchParams.get("wide") === "1",
        }),
      );
    },
  ],
  ["POST", "digest", async (_r, env, [c]) => json({ job_id: await (await campaignFor(env, c!)).startDigest() }, 202)],
  ["GET", "digest", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).getDigest())],
  ["PUT", "digest", async (r, env, [c]) => json(await (await campaignFor(env, c!)).updateDigest((await parseBody(r, DigestPatch)).text))],
  ["POST", "digest/approve", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).approveDigest())],
  [
    "GET",
    "glossary",
    async (r, env, [c]) => {
      const status = new URL(r.url).searchParams.get("status") ?? undefined;
      return json({ glossary: await (await campaignFor(env, c!)).listGlossary(status) });
    },
  ],
  [
    "PUT",
    "glossary",
    async (r, env, [c]) => {
      const b = await parseBody(r, GlossaryBody);
      const stub = await campaignFor(env, c!);
      await stub.upsertGlossary(b.term_play, b.term_source, b.status, b.note ?? null);
      return json({ glossary: await stub.listGlossary() });
    },
  ],
  // 16.8: handouts, maps and images. Served only to the admin here; players get them in Phase 6.
  [
    "GET",
    "images",
    async (r, env, [c]) => {
      const u = new URL(r.url).searchParams;
      const status = u.get("status");
      return json(
        await (await campaignFor(env, c!)).listImages({
          scenario_id: u.get("scenario_id") || undefined,
          kind: u.get("kind") || undefined,
          category: u.get("category") || undefined,
          status: status === "approved" || status === "pending" ? status : undefined,
        }),
      );
    },
  ],
  [
    "POST",
    "images",
    async (r, env, [c]) => {
      const b = await parseBody(r, ImageBody);
      const res = await (await campaignFor(env, c!)).addImage({
        source_name: b.source_name ?? null,
        page: b.page,
        ord: b.ord,
        kind: b.kind,
        category: b.category,
        label: b.label ?? null,
        place: b.place ?? null,
        refs: b.refs,
        caption: b.caption ?? null,
        description: b.description ?? null,
        scenario_id: b.scenario_id ?? null,
        mime: b.mime,
        width: b.width,
        height: b.height,
        data: fromBase64(b.data_base64),
      });
      return json(res, res.existing ? 200 : 201);
    },
  ],
  [
    "POST",
    "images/approve",
    async (r, env, [c]) => {
      const b = await parseBody(r, ImageApprove);
      return json(await (await campaignFor(env, c!)).approveImages(b.ids, b.approved));
    },
  ],
  [
    "GET",
    "images/:id/file",
    async (_r, env, [c, i]) => {
      const f = await (await campaignFor(env, c!)).imageFile(id(i, "Immagine"));
      return new Response(f.data, { headers: { "content-type": f.mime, "cache-control": "private, max-age=3600" } });
    },
  ],
  [
    "PATCH",
    "images/:id",
    async (r, env, [c, i]) => json(await (await campaignFor(env, c!)).updateImage(id(i, "Immagine"), await parseBody(r, ImagePatch))),
  ],
  ["DELETE", "images/:id", async (_r, env, [c, i]) => json(await (await campaignFor(env, c!)).deleteImage(id(i, "Immagine")))],
  ["GET", "jobs", async (_r, env, [c]) => json({ jobs: await (await campaignFor(env, c!)).listJobs() })],
  [
    "POST",
    "jobs/:id/retry",
    async (_r, env, [c, j]) => {
      const jobId = Number(j);
      if (!Number.isInteger(jobId)) throw notFound("Job non trovato");
      if (!(await (await campaignFor(env, c!)).retryJob(jobId))) throw notFound("Job non trovato o non fallito");
      return json({ ok: true });
    },
  ],
  ["GET", "usage", async (_r, env, [c]) => json({ usage: await (await campaignFor(env, c!)).usageSummary() })],
];
