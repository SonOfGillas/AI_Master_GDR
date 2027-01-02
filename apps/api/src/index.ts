import { z } from "zod";

import { identify, randomToken, sameSecret, sha256Hex, type Caller } from "./auth";
import { campaignStub, directory, matchStub, type Env } from "./env";
import { DEFAULT_GAME, GAME_IDS, GAMES, type GameId } from "./games";
import { MemoryEditSchema, type LockedPlan } from "./match/turn";
import { pushConfigured, validPushEndpoint } from "./push";
import { INTRO } from "./match/intro";
import { characterRoutes } from "./routes/characters";
import { contentRoutes } from "./routes/content";
import { pokeroleGallery, pokeroleIcon, pokeroleImage, pokeroleRoutes, pokeroleSprite } from "./routes/pokerole";
import { pokeroleMatchRoutes } from "./routes/pokerole-match";
import {
  allowedOrigin,
  ApiError,
  badRequest,
  errorResponse,
  forbidden,
  json,
  notFound,
  parseBody,
  preflight,
  unauthorized,
  withCors,
} from "./http";

export { CampaignDO } from "./do/campaign";
export { DirectoryDO } from "./do/directory";
export { MatchDO } from "./do/match";

const ID = /^[A-Za-z0-9_-]{6,64}$/;

const Title = z.string().trim().min(1).max(120);
const JoinBody = z.object({ campaign_id: z.string().regex(ID), invite_token: z.string().min(20).max(200), display_name: z.string().trim().min(1).max(40).optional() });
const LoginBody = z.object({ campaign_id: z.string().regex(ID), invite_token: z.string().min(20).max(200), name: z.string().trim().min(1).max(40) });
const PushSubBody = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,30}$/) }),
});
const PushOffBody = z.object({ endpoint: z.string().url().max(1000) });
const NameBody = z.object({ display_name: z.string().trim().min(1).max(40) });
const NewCampaignBody = z.object({
  title: Title,
  first_match_title: Title.optional(),
  game: z.enum(GAME_IDS).default(DEFAULT_GAME),
  game_settings: z.record(z.string().max(40), z.unknown()).optional(),
});
const NewMatchBody = z.object({ title: Title, scenario_id: z.string().regex(ID).optional() });
const ClaimBody = z.object({ display_name: z.string().trim().min(1).max(40), switch: z.boolean().default(false) });
// Unknown fields (a "character_id" in the body, say) are dropped: the author is the seat's character.
// "pass" is the "Non faccio nulla" button (play by post, Riccardo 20/12/2026): no text needed.
const MessageBody = z
  .object({ content: z.string().trim().max(4_000).default(""), mode: z.enum(["narrative", "oog", "pass"]).default("narrative") })
  .refine((b) => b.mode === "pass" || b.content.length > 0, { message: "scrivi qualcosa", path: ["content"] });
// Luck and pushed rolls (rulebook pp. 84–86, 99): what the player does with a roll that waits.
const RollDecisionBody = z.object({
  choice: z.enum(["accept", "luck", "push", "push_confirm", "push_cancel"]),
  level: z.enum(["regular", "hard", "extreme"]).optional(),
  reason: z.string().trim().max(300).optional(),
});
const StateBody = z.object({ key: z.string().min(3).max(100), value: z.unknown(), reason: z.string().trim().min(1).max(200) });

interface Ctx {
  request: Request;
  env: Env;
  caller: Caller;
  params: string[];
}

type Handler = (ctx: Ctx) => Promise<Response>;

// ---------- guards ----------

function requireAdmin(caller: Caller): void {
  if (caller.kind !== "admin") throw unauthorized("Serve la chiave admin");
}

function requirePlayerOrAdmin(caller: Caller): void {
  if (caller.kind === "anonymous") throw unauthorized("Serve la chiave giocatore o admin");
}

/** Members read their campaigns; the admin reads everything. 404 if the campaign does not exist. */
async function requireCampaignAccess(env: Env, caller: Caller, campaignId: string) {
  requirePlayerOrAdmin(caller);
  if (!ID.test(campaignId)) throw notFound("Campagna non trovata");
  const dir = directory(env);
  const campaign = await dir.getCampaign(campaignId);
  if (!campaign) throw notFound("Campagna non trovata");
  if (caller.kind === "player" && !(await dir.isMember(campaignId, caller.keyHash))) {
    throw forbidden("Non fai parte di questa campagna: serve un link d'invito");
  }
  return campaign;
}

// ---------- handlers ----------

const health: Handler = async ({ env }) => json({ status: "ok", environment: env.ENVIRONMENT });

const whoami: Handler = async ({ caller }) => json({ role: caller.kind });

const join: Handler = async ({ request, env, caller }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, JoinBody);
  const result = await directory(env).join(body.campaign_id, await sha256Hex(body.invite_token), caller.keyHash);
  if (result !== "ok") throw new ApiError(403, "invalid_invite", "Invito non valido o revocato");
  if (body.display_name) {
    const named = await directory(env).setName(body.campaign_id, caller.keyHash, body.display_name);
    if (named === "name_taken") throw new ApiError(409, "name_taken", `«${body.display_name}» è già il nome di un altro giocatore: se sei tu, scegli «Sono già nel gioco»`);
  }
  const campaign = await directory(env).getCampaign(body.campaign_id);
  return json({ campaign });
};

/** With the invite: the players' names, and who this browser is (login by name, Riccardo 20/12/2026). */
const joinMembers: Handler = async ({ request, env, caller }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, JoinBody);
  const r = await directory(env).inviteMembers(body.campaign_id, await sha256Hex(body.invite_token), caller.keyHash);
  if (r === "invalid_invite") throw new ApiError(403, "invalid_invite", "Invito non valido o revocato");
  return json(r);
};

/** "Sono già nel gioco": this browser becomes the player with that name, no password. */
const joinAs: Handler = async ({ request, env, caller }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, LoginBody);
  const r = await directory(env).loginAs(body.campaign_id, await sha256Hex(body.invite_token), caller.rawHash, body.name);
  if (r === "invalid_invite") throw new ApiError(403, "invalid_invite", "Invito non valido o revocato");
  if (r === "unknown_name") throw notFound(`Nessun giocatore si chiama «${body.name}» in questa campagna`);
  if (r === "already_other") throw new ApiError(409, "already_other", "Questo browser è già un altro giocatore della campagna: prima esci («Esci» in alto)");
  return json({ campaign: await directory(env).getCampaign(body.campaign_id), name: body.name });
};

/** The player's own name in a campaign. */
const setMyName: Handler = async ({ request, env, caller, params }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, NameBody);
  const r = await directory(env).setName(params[0]!, caller.keyHash, body.display_name);
  if (r === "not_member") throw forbidden("Non fai parte di questa campagna: serve un link d'invito");
  if (r === "name_taken") throw new ApiError(409, "name_taken", `«${body.display_name}» è già il nome di un altro giocatore`);
  return json({ display_name: body.display_name });
};

// ---------- push notifications (Riccardo, 21/12/2026) ----------

const pushKey: Handler = async ({ env }) => json({ public_key: pushConfigured(env) ? env.VAPID_PUBLIC_KEY : null });

const pushSubscribe: Handler = async ({ request, env, caller }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, PushSubBody);
  if (!validPushEndpoint(body.endpoint)) throw badRequest("Servizio di notifiche sconosciuto");
  await directory(env).addPushSub(caller.keyHash, body.endpoint, body.keys.p256dh, body.keys.auth);
  return json({ ok: true });
};

const pushUnsubscribe: Handler = async ({ request, env, caller }) => {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key)");
  const body = await parseBody(request, PushOffBody);
  await directory(env).removePushSub(body.endpoint);
  return json({ ok: true });
};

const me: Handler = async ({ env, caller }) => {
  if (caller.kind !== "player") return json({ role: caller.kind, names: [] });
  return json({ role: "player", names: await directory(env).myNames(caller.keyHash) });
};

const listCampaigns: Handler = async ({ env, caller }) => {
  requirePlayerOrAdmin(caller);
  const list = await directory(env).listCampaigns(caller.kind === "player" ? caller.keyHash : null);
  return json({ campaigns: list });
};

const getCampaign: Handler = async ({ env, caller, params }) => {
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  const rows = await directory(env).listMatches(campaign.id);
  // Each match says which scenario it is an instance of (Riccardo, 20/12/2026).
  const camp = campaignStub(env, campaign.id);
  const matches = await Promise.all(
    rows.map(async (m) => {
      const scenarioId = (await matchStub(env, m.id).info()).scenario_id;
      const scenario = scenarioId ? await camp.scenarioBrief(scenarioId) : null;
      return { ...m, scenario: scenario ? { id: scenario.id, title: scenario.title } : null };
    }),
  );
  return json({ campaign, matches });
};

const getMatch: Handler = async ({ env, caller, params }) => {
  requirePlayerOrAdmin(caller);
  const matchId = params[0]!;
  if (!ID.test(matchId)) throw notFound("Partita non trovata");
  const row = await directory(env).getMatch(matchId);
  if (!row) throw notFound("Partita non trovata");
  await requireCampaignAccess(env, caller, row.campaign_id);
  const stub = matchStub(env, matchId);
  const [match, campaign] = await Promise.all([stub.info(), stub.campaignInfo()]);
  // The page says which scenario this match is an instance of (Riccardo, 20/12/2026).
  const scenario = match.scenario_id ? await campaignStub(env, row.campaign_id).scenarioBrief(match.scenario_id) : null;
  return json({ match, campaign, scenario });
};

/** Admin: the session preparation (scenes planned ahead) and "Prepara la sessione" with notes → 202. */
const adminSessionPrep: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  if (request.method === "GET") return json(await stub.sessionPrepView());
  const body = await parseBody(request, z.object({ notes: z.string().max(2000).nullable().optional() }));
  return json(await stub.requestSessionPrep(body.notes ?? null), 202);
};

/** Admin: what becomes of something the players have missed (match/hooks.ts). */
const adminHook: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ id: z.string().max(12), decision: z.enum(["recupera", "lascia"]), how: z.string().trim().max(400).default("") }));
  return json(await stub.decideHook(body.id, body.decision, body.how), 202);
};
/** "Smetti prima": the player leaves something long before its time. */
const stopLong: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.stopLong(requirePlayer(caller)));
};

/** Admin: a free character joins the party as an NPC the Master plays, or leaves it (Riccardo, 20/12/2026). */
const adminPartyNpc: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.setPartyNpc(params[1]!, request.method === "PUT"));
};

/** Admin: Plan → Narrate always, auto or off, and the narrator's temperature. */
const adminPlanMode: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ plan_mode: z.enum(["always", "auto", "off"]), narrator_temperature: z.number().optional() }));
  return json(await stub.setPlanMode(body.plan_mode, body.narrator_temperature));
};

/** Admin: "Inizia la partita", the Master's opening scene → 202 with the turn. */
const adminStartMatch: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.startMatch(), 202);
};

/**
 * Admin: deletes a match for good (Riccardo, 20/12/2026): messages, rolls, seats, memory, plan. The admin
 * key must be typed again in the body: the header alone (kept by the browser) is not enough.
 */
const DeleteMatchBody = z.object({ admin_key: z.string().min(1).max(500) });
const adminDeleteMatch: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, DeleteMatchBody);
  if (!(await sameSecret(body.admin_key, env.ADMIN_KEY))) throw forbidden("Chiave admin sbagliata: la partita non è stata cancellata");
  await directory(env).deleteMatch(params[0]!);
  await stub.destroy();
  return new Response(null, { status: 204 });
};

const ScenarioBody = z.object({ scenario_id: z.string().regex(ID).nullable() });

/** Admin: the scenario of a match, before its first turn. */
const adminSetMatchScenario: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, ScenarioBody);
  const campaignId = (await stub.info()).campaign_id;
  const scenario = body.scenario_id ? await campaignStub(env, campaignId).scenarioBrief(body.scenario_id) : null;
  if (body.scenario_id && (!scenario || scenario.archived)) throw notFound("Scenario non trovato in questo gioco");
  const match = await stub.setScenario(body.scenario_id, scenario?.title ?? null);
  return json({ match, scenario });
};

/** A match the caller may read: members of its campaign, or the admin. */
async function requireMatchAccess(env: Env, caller: Caller, matchId: string) {
  requirePlayerOrAdmin(caller);
  if (!ID.test(matchId)) throw notFound("Partita non trovata");
  const row = await directory(env).getMatch(matchId);
  if (!row) throw notFound("Partita non trovata");
  await requireCampaignAccess(env, caller, row.campaign_id);
  return matchStub(env, matchId);
}

function requirePlayer(caller: Caller): string {
  if (caller.kind !== "player") throw unauthorized("Serve la chiave giocatore (X-Player-Key): i posti sono dei browser");
  return caller.keyHash;
}

const charParam = (id: string | undefined) => {
  if (!id || !ID.test(id)) throw notFound("Personaggio non trovato");
  return id;
};

const getSeats: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.seats(caller.kind === "player" ? caller.keyHash : null));
};

const claimSeat: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const body = await parseBody(request, ClaimBody);
  return json(await stub.claim(charParam(params[1]), keyHash, body.display_name, body.switch));
};

const releaseSeat: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.release(charParam(params[1]), caller.kind === "player" ? caller.keyHash : null));
};

const postMessage: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const body = await parseBody(request, MessageBody);
  const res = await stub.postMessage(keyHash, body.content, body.mode);
  // 10.2 point 3: a narrative message starts a turn and answers 202 with it.
  const started = res.turn && res.turn.status === "running" && res.messages.some((m) => m.turn_id === res.turn!.id);
  return json(res, started ? 202 : 201);
};

const ReactionBody = z.object({ index: z.number().int().min(0).max(1).default(0), choice: z.enum(["dodge", "fight_back", "cover", "none"]) });

/** The attacked PC reacts (rulebook pp. 103–108): the server rolls both sides and starts the Master. */
const react: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const body = await parseBody(request, ReactionBody);
  return json(await stub.react(keyHash, Number(params[1]), body.index, body.choice), 202);
};

/** How a PC shoots (rulebook p. 112): one shot, aiming, two or three shots, a burst. */
const attackMode: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const body = await parseBody(request, z.object({
    mode: z.enum(["singolo", "mira", "due_colpi", "tre_colpi", "raffica", "raffica_breve"]),
    // Full auto (p. 113): the bullets declared on each target.
    bersagli: z.array(z.object({ bersaglio: z.string().trim().min(1).max(80), colpi: z.number().int().min(0).max(300) })).max(8).optional(),
  }));
  return json(await stub.attackMode(keyHash, body.mode, body.bersagli), 202);
};

/** A dead PC (Riccardo, 20/12/2026): watch, take a party NPC, or once per match enter with a new character. */
const fallenChoice: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const body = await parseBody(request, z.object({ choice: z.enum(["spectator", "npc", "new"]), character_id: z.string().max(40).nullable().optional(), talk: z.boolean().default(false) }));
  return json(await stub.fallenChoice(keyHash, body.choice, body.character_id ?? null, body.talk));
};

/** The talk with the Master before playing (match/intro.ts), the same in every game. */
const IntroBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("open") }), z.object({ do: z.literal("say"), text: z.string().trim().min(1).max(INTRO.length) }),
  z.object({ do: z.literal("accept") }), z.object({ do: z.literal("skip") }), z.object({ do: z.literal("retry") }),
]);
const getIntro: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.introView(requirePlayer(caller)));
};
const postIntro: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  return json(await stub.introDo(keyHash, await parseBody(request, IntroBody)));
};

/** Admin: takes back a death recorded by mistake (DELETE), or records one the archivist missed (PUT). */
const adminRevive: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  if (request.method === "PUT") {
    const body = await parseBody(request, z.object({ cause: z.string().trim().min(3).max(200) }));
    return json(await stub.markFallen(params[1]!, body.cause));
  }
  return json(await stub.revive(params[1]!));
};

/** God mode (Riccardo, 20/12/2026): the admin says in words what to change; everything can change. */
const adminGod: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ text: z.string().trim().min(3).max(4000) }));
  return json(await stub.god(body.text), 202);
};

/** Undo and regenerate (9.3): the author of the turn or the admin (the admin key wins). */
const turnAction: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = caller.kind === "admin" ? null : requirePlayer(caller);
  const action = params[1]!;
  if (action === "undo") return json(await stub.undoLast(keyHash));
  if (action === "regenerate") return json(await stub.regenerateLast(keyHash), 202);
  // Rounds (Riccardo, 20/12/2026): the Master answers now, without waiting for the others.
  if (action === "proceed") return json(await stub.proceed(keyHash), 202);
  throw notFound("Azione sconosciuta");
};

const retryTurn: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = caller.kind === "admin" ? null : requirePlayer(caller);
  return json(await stub.retryTurn(Number(params[1]), keyHash), 202);
};

const diary: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.diary());
};

const storyLog: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return new Response(await stub.storyLog(), { headers: { "content-type": "text/markdown; charset=utf-8" } });
};

// ---------- admin: memory, Master plan, backstage (9.5, 16.6, 12.2) ----------

const adminMemory: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  if (request.method === "GET") return json(await stub.memoryView());
  return json(await stub.editMemory(await parseBody(request, MemoryEditSchema)));
};

const adminPeople: Handler = async ({ env, caller, params }) => json(await (await requireMatchAccess(env, caller, params[0]!)).peopleReport());
const adminJoinPeople: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ from: z.string().trim().min(1).max(60), into: z.string().trim().min(1).max(60) }));
  await stub.joinPeople(body.from, body.into);
  return json(await stub.peopleReport());
};

const adminProposal: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ approve: z.boolean() }));
  return json(await stub.decideProposal(Number(params[1]), body.approve));
};

const adminTurn: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const turnId = Number(params[1]);
  if (params[2] === "backstage") return json(await stub.backstage(turnId));
  if (params[2] === "archive") return json(await stub.retryArchive(turnId), 202);
  throw notFound("Azione sconosciuta");
};

const PlanBody = z.object({
  plan: z.record(z.string(), z.unknown()),
  locked: z.object({ fields: z.array(z.string().max(40)).max(10).default([]), items: z.array(z.object({ field: z.string().max(40), item: z.unknown() })).max(30).default([]) }).default({ fields: [], items: [] }),
});

const adminMasterPlan: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const view = params[1];
  if (view === ".md") return new Response((await stub.masterPlanView()).markdown, { headers: { "content-type": "text/markdown; charset=utf-8" } });
  if (view === "/update") return json(await stub.requestPlanUpdate(), 202);
  if (request.method === "PUT") {
    const body = await parseBody(request, PlanBody);
    return json(await stub.saveMasterPlan(body.plan, body.locked as LockedPlan));
  }
  return json(await stub.masterPlanView());
};

const adminChapter: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.closeChapter(), 202);
};

const adminRebuild: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  if (request.method === "GET") return json(await stub.rebuildEstimate());
  return json(await stub.startRebuild(), 202);
};

const listMessages: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const u = new URL(request.url).searchParams;
  const after = Math.max(0, Number(u.get("after") ?? 0) || 0);
  const rollsRev = Math.max(0, Number(u.get("rolls_rev") ?? 0) || 0);
  // A block of the older ones, and nothing else: both games.
  const before = Math.max(0, Number(u.get("before") ?? 0) || 0);
  if (before) return json(await stub.olderMessages(before, Number(u.get("limit") ?? 30) || 30));
  const last = Math.max(0, Number(u.get("last") ?? 0) || 0);
  if (last && !after) return json(await stub.latestMessages(last));
  return json(await stub.messages(after, Number(u.get("limit") ?? 100) || 100, rollsRev));
};

/** 16.8: an image of the match: players only once the Master showed it here; the admin always. */
const matchImage: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const imageId = params[1]!;
  if (!ID.test(imageId)) throw notFound("Immagine non trovata");
  if (caller.kind !== "admin" && !(await stub.isShown(imageId))) throw notFound("Immagine non mostrata in questa partita");
  const row = await directory(env).getMatch(params[0]!);
  const f = await campaignStub(env, row!.campaign_id).imageFile(imageId);
  return new Response(f.data, { headers: { "content-type": f.mime, "cache-control": "private, max-age=3600" } });
};

/** The check that brings Luck back (rulebook p. 99), when the server has offered it. */
const recoverLuck: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.recoverLuck(requirePlayer(caller)));
};

/** What the scenario has taught (rulebook p. 94), once the admin has said it is over. */
const rollGrowth: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.rollGrowth(requirePlayer(caller)));
};
const endScenario: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, z.object({ over: z.boolean() }));
  return json(await stub.endScenario(body.over));
};

const decideRoll: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const keyHash = requirePlayer(caller);
  const rollId = Number(params[1]);
  if (!Number.isInteger(rollId) || rollId < 1) throw badRequest("Tiro non valido");
  const body = await parseBody(request, RollDecisionBody);
  return json(await stub.decideRoll(rollId, keyHash, body));
};

const characterView: Handler = async ({ env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  return json(await stub.characterView(charParam(params[1]), caller.kind === "player" ? caller.keyHash : null));
};

const adminSetState: Handler = async ({ request, env, caller, params }) => {
  const stub = await requireMatchAccess(env, caller, params[0]!);
  const body = await parseBody(request, StateBody);
  return json(await stub.adminSetState(charParam(params[1]), body.key, body.value, body.reason));
};

/** The choices of the game being created, defaults included. A game without choices accepts none. */
function readGameSettings(game: GameId, raw: Record<string, unknown> | undefined): Record<string, unknown> | null {
  const { name, settings } = GAMES[game];
  if (!settings) {
    if (raw && Object.keys(raw).length) throw badRequest(`${name} non ha impostazioni da scegliere alla creazione`);
    return null;
  }
  const r = settings.safeParse(raw ?? {});
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join(".") || "game_settings"}: ${i.message}`).join("; "));
  return r.data as Record<string, unknown>;
}

/** "Nuovo gioco": campaign + its first match (plan 12.2). Sequel option arrives with characters (7.7). */
const adminCreateCampaign: Handler = async ({ request, env, caller }) => {
  requireAdmin(caller);
  const body = await parseBody(request, NewCampaignBody);
  const dir = directory(env);
  const settings = readGameSettings(body.game, body.game_settings);
  const campaign = await dir.createCampaign(body.title, body.game);
  await campaignStub(env, campaign.id).init(campaign.id, campaign.title, campaign.game, settings);
  const match = await dir.createMatch(campaign.id, body.first_match_title ?? "Prima partita");
  await matchStub(env, match.id).init(match.id, campaign.id, match.title, null, campaign.game);
  return json({ campaign, match }, 201);
};

const adminCreateMatch: Handler = async ({ request, env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  const body = await parseBody(request, NewMatchBody);
  if (body.scenario_id) {
    const sc = await campaignStub(env, campaign.id).scenarioBrief(body.scenario_id);
    if (!sc || sc.archived) throw notFound("Scenario non trovato in questo gioco");
  }
  const match = await directory(env).createMatch(campaign.id, body.title);
  const info = await matchStub(env, match.id).init(match.id, campaign.id, match.title, body.scenario_id ?? null, campaign.game);
  return json({ match: info }, 201);
};

const adminCreateInvite: Handler = async ({ env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  const token = randomToken(32);
  const invite = await directory(env).createInvite(campaign.id, await sha256Hex(token));
  // The token is shown only now; the server keeps only its hash.
  return json({ invite, token, join_path: `#/join/${campaign.id}/${token}` }, 201);
};

// Custom characters (Riccardo, 21/12/2026): every player of the campaign makes their own, no approval.
const CreationStartBody = z.object({ method: z.enum(["roll", "point_buy", "fixed_set"]), age: z.number().int().min(0).max(200).nullable().default(null) });
const CreationChoicesBody = z.object({
  name: z.string().max(60).optional(),
  concept: z.string().max(80).optional(),
  characteristics: z.record(z.string().max(40), z.number().int().min(-1000).max(1000)).optional(),
  age_deduct: z.record(z.string().max(40), z.number().int().min(-1000).max(1000)).optional(),
  occupation: z.string().max(80).optional(),
  occupation_skills: z.array(z.string().max(80)).max(30).optional(),
  occupation_points: z.record(z.string().max(80), z.number().int().min(-1000).max(1000)).optional(),
  personal_points: z.record(z.string().max(80), z.number().int().min(-1000).max(1000)).optional(),
  texts: z.record(z.string().max(80), z.string().max(2_000)).optional(),
});

/** The investigator's sheets and creation are Cthulhu's: a trainer has their own (docs/PIANO_POKEROLE.md, 3.2). */
function requireCthulhu(game: GameId): void {
  if (game !== "coc7") throw new ApiError(409, "wrong_game", `Le schede degli investigatori non valgono per ${GAMES[game].name}`);
}

function requirePokerole(game: GameId): void {
  if (game !== "pokerole3") throw new ApiError(409, "wrong_game", `Il Pokédex non vale per ${GAMES[game].name}`);
}

const pkImage: Handler = async ({ env, caller, params }) => {
  requirePokerole((await requireCampaignAccess(env, caller, params[0]!)).game);
  return pokeroleImage(env, params[0]!, params[1]!);
};
const pkIcon: Handler = async ({ env, caller, params }) => {
  requirePokerole((await requireCampaignAccess(env, caller, params[0]!)).game);
  return pokeroleIcon(env, params[0]!, params[1]!);
};
const pkGallery: Handler = async ({ env, caller, params }) => {
  requirePokerole((await requireCampaignAccess(env, caller, params[0]!)).game);
  return pokeroleGallery(env, params[0]!);
};
const pkSprite: Handler = async ({ env, caller, params }) => {
  requirePokerole((await requireCampaignAccess(env, caller, params[0]!)).game);
  return pokeroleSprite(env, params[0]!, params[1]!);
};

async function creationCampaign(env: Env, caller: Caller, campaignId: string) {
  const keyHash = requirePlayer(caller);
  const campaign = await requireCampaignAccess(env, caller, campaignId);
  requireCthulhu(campaign.game);
  return { keyHash, stub: campaignStub(env, campaign.id) };
}

const creationInfo: Handler = async ({ env, caller, params }) => {
  const { keyHash, stub } = await creationCampaign(env, caller, params[0]!);
  return json(await stub.creationInfo(keyHash));
};

const creationStart: Handler = async ({ request, env, caller, params }) => {
  const { keyHash, stub } = await creationCampaign(env, caller, params[0]!);
  const body = await parseBody(request, CreationStartBody);
  return json({ draft: await stub.creationStart(keyHash, body.method, body.age) });
};

const creationPreview: Handler = async ({ request, env, caller, params }) => {
  const { keyHash, stub } = await creationCampaign(env, caller, params[0]!);
  return json(await stub.creationPreview(keyHash, await parseBody(request, CreationChoicesBody)));
};

const creationCreate: Handler = async ({ request, env, caller, params }) => {
  const { keyHash, stub } = await creationCampaign(env, caller, params[0]!);
  return json(await stub.creationCreate(keyHash, await parseBody(request, CreationChoicesBody)), 201);
};

// Copy a campaign to another server (Riccardo, 21/12/2026): tools/copy_campaign.py, local -> production.
const CopyBeginBody = z.object({ schema_version: z.number().int().min(1), game: z.enum(GAME_IDS).default(DEFAULT_GAME) });
const TABLE = /^[a-z][a-z0-9_]{0,40}$/;

const adminCopyManifest: Handler = async ({ env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  return json(await campaignStub(env, campaign.id).copyManifest());
};

const adminCopyExport: Handler = async ({ request, env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  if (!TABLE.test(params[1]!)) throw notFound("Tabella sconosciuta");
  const u = new URL(request.url);
  const after = Number(u.searchParams.get("after") ?? 0) || 0;
  // The page stays a string from the DO to the browser: the Worker never parses it (CPU on the free plan).
  const page = await campaignStub(env, campaign.id).copyExport(params[1]!, after, 1_000_000);
  return new Response(page, { headers: { "content-type": "application/json; charset=utf-8" } });
};

const adminCopyBegin: Handler = async ({ request, env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  const body = await parseBody(request, CopyBeginBody);
  const r = await campaignStub(env, campaign.id).copyBegin(body.schema_version, body.game);
  if (r === "not_empty") throw new ApiError(409, "not_empty", "La campagna di arrivo ha già dei contenuti: copia in una campagna nuova");
  if (r === "wrong_game") throw new ApiError(409, "wrong_game", "La campagna di arrivo è di un altro gioco");
  if (r === "schema_mismatch") throw new ApiError(409, "schema_mismatch", "I due server hanno versioni diverse del codice: pubblica la stessa versione su entrambi");
  return json({ ok: true });
};

const adminCopyImport: Handler = async ({ request, env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  if (!TABLE.test(params[1]!)) throw notFound("Tabella sconosciuta");
  const text = await request.text();
  if (text.length > 20_000_000) throw new ApiError(413, "too_large", "Pagina troppo grande");
  const r = await campaignStub(env, campaign.id).copyImport(params[1]!, text);
  if (r === "closed") throw new ApiError(409, "import_closed", "Copia non aperta: prima /copy/begin");
  return json(r);
};

const adminCopyEnd: Handler = async ({ env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  return json(await campaignStub(env, campaign.id).copyEnd());
};

const adminListInvites: Handler = async ({ env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  return json({ invites: await directory(env).listInvites(campaign.id) });
};

const adminRevokeInvite: Handler = async ({ env, caller, params }) => {
  requireAdmin(caller);
  const campaign = await requireCampaignAccess(env, caller, params[0]!);
  const inviteId = params[1]!;
  if (!ID.test(inviteId) || !(await directory(env).revokeInvite(campaign.id, inviteId))) {
    throw notFound("Invito non trovato");
  }
  return new Response(null, { status: 204 });
};

// ---------- routing ----------

const SEG = "([^/]+)";
const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/health$/, health],
  ["GET", /^\/whoami$/, whoami],
  ["POST", /^\/join$/, join],
  ["POST", /^\/join\/members$/, joinMembers],
  ["POST", /^\/join\/as$/, joinAs],
  ["GET", /^\/me$/, me],
  ["GET", /^\/push\/key$/, pushKey],
  ["POST", /^\/push\/subscribe$/, pushSubscribe],
  ["POST", /^\/push\/unsubscribe$/, pushUnsubscribe],
  ["PUT", new RegExp(`^/campaigns/${SEG}/me$`), setMyName],
  ["GET", new RegExp(`^/campaigns/${SEG}/creation$`), creationInfo],
  ["POST", new RegExp(`^/campaigns/${SEG}/creation/start$`), creationStart],
  ["POST", new RegExp(`^/campaigns/${SEG}/creation/preview$`), creationPreview],
  ["POST", new RegExp(`^/campaigns/${SEG}/creation$`), creationCreate],
  ["GET", /^\/campaigns$/, listCampaigns],
  ["GET", new RegExp(`^/campaigns/${SEG}$`), getCampaign],
  ["GET", new RegExp(`^/campaigns/${SEG}/pokerole/images/${SEG}$`), pkImage],
  ["GET", new RegExp(`^/campaigns/${SEG}/pokerole/icons/${SEG}$`), pkIcon],
  ["GET", new RegExp(`^/campaigns/${SEG}/pokerole/sprites$`), pkGallery],
  ["GET", new RegExp(`^/campaigns/${SEG}/pokerole/sprites/${SEG}$`), pkSprite],
  ["GET", new RegExp(`^/matches/${SEG}$`), getMatch],
  ["GET", new RegExp(`^/matches/${SEG}/seats$`), getSeats],
  ["POST", new RegExp(`^/matches/${SEG}/seats/${SEG}/claim$`), claimSeat],
  ["POST", new RegExp(`^/matches/${SEG}/seats/${SEG}/release$`), releaseSeat],
  ["POST", new RegExp(`^/matches/${SEG}/messages$`), postMessage],
  ["GET", new RegExp(`^/matches/${SEG}/messages$`), listMessages],
  ["POST", new RegExp(`^/matches/${SEG}/rolls/(\\d+)$`), decideRoll],
  ["GET", new RegExp(`^/matches/${SEG}/images/${SEG}$`), matchImage],
  ["POST", new RegExp(`^/matches/${SEG}/messages/(\\d+)/reaction$`), react],
  ["POST", new RegExp(`^/matches/${SEG}/fallen/choice$`), fallenChoice],
  ["GET", new RegExp(`^/matches/${SEG}/intro$`), getIntro],
  ["POST", new RegExp(`^/matches/${SEG}/intro$`), postIntro],
  ["POST", new RegExp(`^/matches/${SEG}/attack-mode$`), attackMode],
  ["DELETE", new RegExp(`^/admin/matches/${SEG}/fallen/${SEG}$`), adminRevive],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/fallen/${SEG}$`), adminRevive],
  ["POST", new RegExp(`^/matches/${SEG}/turns/last/(undo|regenerate|proceed)$`), turnAction],
  ["POST", new RegExp(`^/matches/${SEG}/turns/(\\d+)/retry$`), retryTurn],
  ["GET", new RegExp(`^/matches/${SEG}/diary$`), diary],
  ["GET", new RegExp(`^/matches/${SEG}/story-log\\.md$`), storyLog],
  ["POST", new RegExp(`^/admin/matches/${SEG}/god$`), adminGod],
  ["GET", new RegExp(`^/admin/matches/${SEG}/memory$`), adminMemory],
  ["POST", new RegExp(`^/admin/matches/${SEG}/memory$`), adminMemory],
  ["GET", new RegExp(`^/admin/matches/${SEG}/people$`), adminPeople],
  ["POST", new RegExp(`^/admin/matches/${SEG}/people/join$`), adminJoinPeople],
  ["POST", new RegExp(`^/admin/matches/${SEG}/proposals/(\\d+)$`), adminProposal],
  ["GET", new RegExp(`^/admin/matches/${SEG}/turns/(\\d+)/(backstage)$`), adminTurn],
  ["POST", new RegExp(`^/admin/matches/${SEG}/turns/(\\d+)/(archive)$`), adminTurn],
  ["GET", new RegExp(`^/admin/matches/${SEG}/master-plan(\\.md)?$`), adminMasterPlan],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/master-plan()$`), adminMasterPlan],
  ["POST", new RegExp(`^/admin/matches/${SEG}/master-plan(/update)$`), adminMasterPlan],
  ["POST", new RegExp(`^/admin/matches/${SEG}/chapter$`), adminChapter],
  ["GET", new RegExp(`^/admin/matches/${SEG}/rebuild$`), adminRebuild],
  ["POST", new RegExp(`^/admin/matches/${SEG}/rebuild$`), adminRebuild],
  ["GET", new RegExp(`^/matches/${SEG}/characters/${SEG}$`), characterView],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/characters/${SEG}/state$`), adminSetState],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/scenario$`), adminSetMatchScenario],
  ["POST", new RegExp(`^/admin/matches/${SEG}/start$`), adminStartMatch],
  ["GET", new RegExp(`^/admin/matches/${SEG}/session-prep$`), adminSessionPrep],
  ["POST", new RegExp(`^/admin/matches/${SEG}/session-prep$`), adminSessionPrep],
  ["POST", new RegExp(`^/admin/matches/${SEG}/hooks$`), adminHook],
  ["POST", new RegExp(`^/matches/${SEG}/long/stop$`), stopLong],
  ["POST", new RegExp(`^/matches/${SEG}/luck$`), recoverLuck],
  ["POST", new RegExp(`^/matches/${SEG}/growth$`), rollGrowth],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/scenario-over$`), endScenario],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/party/${SEG}$`), adminPartyNpc],
  ["DELETE", new RegExp(`^/admin/matches/${SEG}/party/${SEG}$`), adminPartyNpc],
  ["PUT", new RegExp(`^/admin/matches/${SEG}/plan-mode$`), adminPlanMode],
  ["DELETE", new RegExp(`^/admin/matches/${SEG}$`), adminDeleteMatch],
  ["POST", /^\/admin\/campaigns$/, adminCreateCampaign],
  ["POST", new RegExp(`^/admin/campaigns/${SEG}/matches$`), adminCreateMatch],
  ["POST", new RegExp(`^/admin/campaigns/${SEG}/invites$`), adminCreateInvite],
  ["GET", new RegExp(`^/admin/campaigns/${SEG}/invites$`), adminListInvites],
  ["DELETE", new RegExp(`^/admin/campaigns/${SEG}/invites/${SEG}$`), adminRevokeInvite],
  ["GET", new RegExp(`^/admin/campaigns/${SEG}/copy$`), adminCopyManifest],
  ["POST", new RegExp(`^/admin/campaigns/${SEG}/copy/begin$`), adminCopyBegin],
  ["POST", new RegExp(`^/admin/campaigns/${SEG}/copy/end$`), adminCopyEnd],
  ["GET", new RegExp(`^/admin/campaigns/${SEG}/copy/tables/${SEG}$`), adminCopyExport],
  ["POST", new RegExp(`^/admin/campaigns/${SEG}/copy/tables/${SEG}$`), adminCopyImport],
  // Phase 2 content routes: /admin/campaigns/:id/<suffix>, ":id" segments become params.
  ...contentRoutes.map(([method, suffix, handler]): [string, RegExp, Handler] => [
    method,
    new RegExp(`^/admin/campaigns/${SEG}/${suffix.replace(/:id/g, SEG)}$`),
    async ({ request, env, params }) => handler(request, env, params),
  ]),
  ...characterRoutes.map(([method, suffix, handler]): [string, RegExp, Handler] => [
    method,
    new RegExp(`^/admin/campaigns/${SEG}/${suffix.replace(/:id/g, SEG)}$`),
    async ({ request, env, caller, params }) => {
      requireCthulhu((await requireCampaignAccess(env, caller, params[0]!)).game);
      return handler(request, env, params);
    },
  ]),
  // Trainers and teams: /matches/:id/pokerole… for the players, /admin/matches/:id/pokerole… for the admin.
  ...pokeroleMatchRoutes.map(([method, path, handler]): [string, RegExp, Handler] => [
    method,
    new RegExp(`^${path.replace(/:id/g, SEG)}$`),
    async ({ request, env, caller, params }) => {
      const stub = await requireMatchAccess(env, caller, params[0]!);
      return await handler({ request, env, stub, params, keyHash: caller.kind === "player" ? caller.keyHash : null, campaignId: (await stub.info()).campaign_id });
    },
  ]),
  ...pokeroleRoutes.map(([method, suffix, handler]): [string, RegExp, Handler] => [
    method,
    new RegExp(`^/admin/campaigns/${SEG}/${suffix.replace(/:id/g, SEG)}$`),
    async ({ request, env, caller, params }) => {
      requirePokerole((await requireCampaignAccess(env, caller, params[0]!)).game);
      return handler(request, env, params);
    },
  ]),
];

async function route(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  let pathMatched = false;
  for (const [method, pattern, handler] of routes) {
    const m = pattern.exec(path);
    if (!m) continue;
    pathMatched = true;
    if (method !== request.method) continue;
    // Admin routes reject before anything else, so they always answer 401 without a valid key.
    const caller = await identify(request, env);
    // Login by name: a browser key may stand for another player's (one lookup in the directory).
    if (caller.kind === "player") caller.keyHash = await directory(env).resolveKey(caller.rawHash);
    if (path.startsWith("/admin/")) requireAdmin(caller);
    return await handler({ request, env, caller, params: m.slice(1).map(decodeURIComponent) });
  }
  if (pathMatched) throw new ApiError(405, "method_not_allowed", "Metodo non ammesso");
  throw notFound("Percorso sconosciuto");
}

export default {
  async fetch(request, env): Promise<Response> {
    const origin = allowedOrigin(request, env.ALLOWED_ORIGIN);
    if (request.method === "OPTIONS") return preflight(origin);
    // A browser from a foreign origin is refused outright; non-browser clients (CLI, curl) send no Origin.
    if (request.headers.get("origin") && !origin) {
      return json({ error: "forbidden_origin", message: "Origine non ammessa" }, 403);
    }
    let response: Response;
    try {
      response = await route(request, env);
    } catch (err) {
      response = errorResponse(err);
    }
    return withCors(response, origin);
  },
} satisfies ExportedHandler<Env>;

