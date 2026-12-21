import { z } from "zod";

import type { Env } from "../env";
import { json, notFound, parseBody } from "../http";
import { campaignFor, type ContentHandler } from "./content";

// Admin routes for sheet templates and the character registry (Phase 3: 7.1, 7.2, 16.2).

const ID = /^[A-Za-z0-9_-]{6,64}$/;
const SourceText = z.string().trim().min(20).max(60_000);

const ProposeBody = z.object({ source_text: SourceText });
const ImportBody = z.object({
  source_text: SourceText,
  form_fields: z.record(z.string().max(200), z.string().max(2_000)).optional(),
  scenario_id: z.string().regex(ID).nullable().optional(),
  source_name: z.string().max(300).nullable().optional(),
  origin: z.enum(["pregen", "custom"]).optional(),
});
const SheetBody = z.object({ data: z.record(z.string(), z.unknown()), verify: z.boolean().default(false) });
const MetaBody = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  scenario_id: z.string().regex(ID).nullable().optional(),
  archived: z.boolean().optional(),
});

const charId = (id: string | undefined) => {
  if (!id || !ID.test(id)) throw notFound("Personaggio non trovato");
  return id;
};

async function body(r: Request): Promise<unknown> {
  try {
    return await r.json();
  } catch {
    throw new Error("bad_request: corpo JSON non valido");
  }
}

export const characterRoutes: [string, string, ContentHandler][] = [
  ["GET", "creation-rules", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).creationRules())],
  ["PUT", "creation-rules", async (r, env, [c]) => json(await (await campaignFor(env, c!)).saveCreationRules(await body(r)))],
  ["GET", "sheet-template", async (_r, env: Env, [c]) => json(await (await campaignFor(env, c!)).sheetTemplate())],
  ["PUT", "sheet-template", async (r, env, [c]) => json(await (await campaignFor(env, c!)).saveSheetTemplate(await body(r)))],
  ["POST", "sheet-template/upgrade-sheets", async (_r, env, [c]) => json(await (await campaignFor(env, c!)).upgradeSheets())],
  [
    "POST",
    "sheet-template/propose",
    async (r, env, [c]) => {
      const { source_text } = await parseBody(r, ProposeBody);
      return json({ draft: await (await campaignFor(env, c!)).proposeSheetTemplate(source_text) });
    },
  ],
  [
    "GET",
    "characters",
    async (r, env, [c]) => {
      const u = new URL(r.url).searchParams;
      const list = await (await campaignFor(env, c!)).listCharacters({
        scenario_id: u.get("scenario_id") || null,
        include_archived: u.get("archived") === "1",
      });
      return json({ characters: list });
    },
  ],
  [
    "POST",
    "characters",
    async (r, env, [c]) => {
      const b = await parseBody(r, ImportBody);
      const res = await (await campaignFor(env, c!)).importCharacter(b);
      return json(res, res.existing ? 200 : 201);
    },
  ],
  ["GET", "characters/:id", async (_r, env, [c, id]) => json(await (await campaignFor(env, c!)).getCharacter(charId(id)))],
  [
    "PUT",
    "characters/:id/sheet",
    async (r, env, [c, id]) => {
      const b = await parseBody(r, SheetBody);
      return json(await (await campaignFor(env, c!)).updateCharacterSheet(charId(id), b.data, b.verify));
    },
  ],
  [
    "PATCH",
    "characters/:id",
    async (r, env, [c, id]) => {
      const b = await parseBody(r, MetaBody);
      return json({ character: await (await campaignFor(env, c!)).updateCharacterMeta(charId(id), b) });
    },
  ],
];
