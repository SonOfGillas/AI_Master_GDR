import { SCRIPT_MAX } from "../games/pokerole/direction";
import { z } from "zod";

import { campaignStub, directory, matchStub, type Env } from "../env";
import {
  AGES, GOALS_MAX, HUMAN, NATURES, PointsSchema, POKEMON_SKILLS, PokemonDraft, RANK_POINTS, SOCIAL, START_MONEY, TEAM_SIZE, TRAINER_ATTRIBUTES, TRAINER_SKILLS, TrainerDraft,
} from "../games/pokerole/rules";
import { HARDEST } from "../games/pokerole/growth";
import { MOST_SLOTS } from "../games/pokerole/arena";
import { CHALLENGE_IDS, SOFT } from "../games/pokerole/battle";
import type { Pack } from "../games/pokerole/table";
import { ORDERS } from "../games/pokerole/opponent";
import { LINE_CHARS, TRY_CHARS } from "../games/pokerole/banter";
import { RANKS } from "../games/pokerole/settings";
import { LASTING } from "../games/pokerole/story";
import { badRequest, notFound, parseBody, unauthorized } from "../http";
import type { MatchDO } from "../do/match";

// The players' side of Pokérole (docs/API.md): creation, team, box, bag. The router has already checked that
// the caller is in the match's campaign. keyHash null = the admin key.

interface Ctx {
  request: Request;
  env: Env;
  stub: DurableObjectStub<MatchDO>;
  params: string[];
  keyHash: string | null;
  campaignId: string;
}
export type PokeroleMatchHandler = (ctx: Ctx) => Promise<Response>;

const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "application/json; charset=utf-8" } });

const player = (keyHash: string | null): string => {
  if (keyHash === null) throw unauthorized("Serve la chiave giocatore (X-Player-Key): gli allenatori sono dei giocatori");
  return keyHash;
};

const CreateBody = z.object({
  trainer: TrainerDraft,
  pokemon: PokemonDraft,
  purchases: z.array(z.object({ item: z.string().max(80), qty: z.number().int().min(1).max(50) })).max(40).default([]),
});
const BringBody = z.object({ match: z.string().max(80) }).strict();
const PokemonBody = z.object({
  place: z.enum(["team", "box"]).optional(),
  index: z.number().int().min(0).max(1_000).optional(),
  nickname: z.string().trim().max(40).optional(),
  held: z.string().max(80).nullable().optional(),
  ability: z.string().max(80).optional(),
}).strict();
const Goal = z.string().trim().min(1).max(160);
const Pocket = z.enum(["grande", "piccola", "pozioni"]);
const BagBody = z.object({ item: z.string().max(80), from: Pocket, to: Pocket, qty: z.number().int().min(1).max(999) });
const GoalBody = z.object({ done: z.boolean() });
const GiveBody = z.object({
  pokemon: z.object({ species: z.string().max(80), rank: z.enum(RANKS), nickname: z.string().trim().max(40).default("") }).optional(),
  // With a minus: taken away.
  item: z.object({ id: z.string().max(80), qty: z.number().int().min(-99).max(99).refine((n) => n !== 0) }).optional(),
  money: z.number().int().min(-1_000_000).max(1_000_000).optional(),
}).strict();
const Some = z.number().int().min(0);
const FixPokemon = z.object({
  hp: Some.max(99), will: Some.max(99), status: z.array(z.enum(LASTING)).max(LASTING.length), happiness: Some.max(5), loyalty: Some.max(5), training: Some.max(999),
}).partial().strict();
const FixTrainer = z.object({ hp: Some.max(99), will: Some.max(99) }).partial().strict();

const ArenaBody = z.object({
  kind: z.enum(["wild", "trainer"]),
  rank: z.enum(RANKS),
  size: z.number().int().min(1).max(TEAM_SIZE).default(1),
  species: z.string().max(80).nullable().default(null),
  team: z.array(z.object({ id: z.string().max(80), ability: z.string().max(80).nullable().default(null) })).min(1).max(TEAM_SIZE),
  reactions: z.enum(ORDERS).default("chiedi"),
  slots: z.number().int().min(1).max(MOST_SLOTS).optional(), inside: z.boolean().optional(), ambush: z.boolean().optional(),
  place: z.object({ challenges: z.array(z.enum(CHALLENGE_IDS)).max(2).default([]), cover: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0) }).nullable().optional(),
}).strict();
const Seq = z.number().int().min(1);
const Choice = z.object({
    type: z.enum(["ball", "move", "hold", "finish", "switch", "item", "flames", "ice", "flee", "leave", "take", "dodge", "clash", "will", "help", "guard", "grab", "search", "hide", "spring", "step", "form"]),
    move: z.string().max(80).optional(), hits: z.number().int().min(1).max(5).optional(), to: z.string().max(80).optional(), when: z.enum(["now", "end"]).optional(),
    item: z.string().max(80).optional(), target: z.string().max(80).optional(), qty: z.number().int().min(1).max(20).optional(), use: z.enum(["pain", "luck", "fate"]).optional(),
    at: z.array(z.string().max(80)).max(12).optional(), way: z.enum(["in", "out"]).optional(), mode: z.string().max(80).optional(), soft: z.array(z.enum(SOFT)).max(3).optional(),
  }).strict();
/** "let": for one that does not listen, let it do as it likes. */
const Chosen = z.union([z.object({ type: z.literal("let") }).strict(), Choice]);
const ChoiceBody = z.object({ seq: Seq, choice: Chosen }).strict();

// The story (phase 5): one address for what a player does, one for what only the admin may.
const Said = z.string().trim().min(1).max(4_000);
const Id = z.string().max(80);

// Growing (phase 6): what the training points buy.
const SpreadBody = z.object({ attributes: PointsSchema, social: PointsSchema, skills: PointsSchema }).strict();
const Moves = z.array(Id).max(20).default([]);
const GrowBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("raise"), spread: SpreadBody, learn: Moves }),
  z.object({ do: z.literal("learn"), move: Id, forget: Id.nullable().default(null), machine: Id.nullable().default(null) }),
  z.object({ do: z.literal("forget"), move: Id }),
  z.object({ do: z.literal("retrain"), spread: SpreadBody, forget: Moves }),
  z.object({ do: z.literal("evolve"), form: z.number().int().min(0).max(40) }),
]);
const PromoteBody = z.object({ spread: SpreadBody, goals: z.array(Goal).max(GOALS_MAX) }).strict();
const Check = z.object({ attribute: z.string().max(20), skill: z.string().max(20) });
const Drill = { attribute: z.string().max(20), skill: z.string().max(20), difficulty: z.number().int().min(1).max(HARDEST) };
/** `drills`: one exercise for each Pokémon. The page of before sends the same one for all of `pokemon`. */
const TrainBody = z.object({
  do: z.literal("train"), drills: z.array(z.object({ pokemon: Id, ...Drill })).min(1).max(TEAM_SIZE).optional(),
  pokemon: z.array(Id).max(TEAM_SIZE).default([]), attribute: Drill.attribute.default(""), skill: Drill.skill.default(""), difficulty: Drill.difficulty.default(1), coach: Check,
  food: z.object({ item: Id, pokemon: Id }).nullable().default(null), text: z.string().trim().max(4_000).default(""),
}).transform(({ pokemon, attribute, skill, difficulty, drills, ...x }) => ({ ...x, drills: drills ?? pokemon.map((id) => ({ pokemon: id, attribute, skill, difficulty })) }));
const Order = z.enum(ORDERS);
const TurnActs = [z.object({ do: z.literal("undo") }), z.object({ do: z.literal("again") }), z.object({ do: z.literal("retry") })] as const;
const StoryBody = z.union([
  z.object({ do: z.literal("say"), text: Said }), z.object({ do: z.literal("pass") }), z.object({ do: z.literal("ask"), text: Said }),
  z.object({ do: z.literal("roll"), check: Id, will: z.boolean().default(false) }), z.object({ do: z.literal("will"), check: Id, use: z.enum(["luck", "pain"]) }),
  z.object({ do: z.literal("ball"), pokemon: Id, out: z.boolean() }), z.object({ do: z.literal("contest"), act: z.literal("enter"), pokemon: Id }), z.object({ do: z.literal("contest"), act: z.literal("leave") }), z.object({ do: z.literal("contest"), act: z.literal("close") }),
  z.object({ do: z.literal("contest"), act: z.literal("show"), phase: z.number().int().min(0).max(2), skill: z.string().max(20).optional(), move: Id.optional(), daring: z.boolean().optional(), fate: z.boolean().default(false) }), ...TurnActs, TrainBody,
  z.object({ do: z.literal("fight"), team: z.array(Id).max(TEAM_SIZE).default([]), reactions: Order.default("chiedi"), slots: z.number().int().min(1).max(MOST_SLOTS).default(1), inside: z.boolean().default(false), ambush: z.boolean().optional(), now: z.boolean().default(false) }),
  z.object({ do: z.literal("move"), pokemon: Id, move: Id, target: Id.nullable().default(null), text: z.string().trim().max(4_000).default("") }),
  // Something long (match/busy.ts): the answer to how long it takes, and leaving it before its time.
  z.object({ do: z.literal("long"), yes: z.boolean() }), z.object({ do: z.literal("stop_long") }),
  z.object({ do: z.literal("join"), encounter: Id }),
  z.object({ do: z.literal("center") }),
  z.object({ do: z.literal("treat"), item: Id, pokemon: Id }),
  z.object({ do: z.literal("pension"), what: z.enum(["leave", "visit", "take"]), pokemon: Id }),
  z.object({ do: z.literal("trade"), action: z.enum(["buy", "sell"]), item: Id, qty: z.number().int().min(1).max(99), pocket: Pocket.optional() }),
]);
const AdminBody = z.discriminatedUnion("do", [
  z.object({ do: z.literal("hook"), id: z.string().max(12), decision: z.enum(["recupera", "lascia"]), how: z.string().trim().max(400).default("") }),
  z.object({ do: z.literal("steadfast"), name: z.string().trim().min(1).max(80), on: z.boolean() }),
  z.object({ do: z.literal("start"), notes: z.string().trim().max(3_000).default(""), script: z.string().trim().max(SCRIPT_MAX).default("") }), z.object({ do: z.literal("proceed") }), z.object({ do: z.literal("stop"), trainer: Id }), z.object({ do: z.literal("auto"), trainer: Id, on: z.boolean() }), z.object({ do: z.literal("direct"), text: Said.max(600) }), z.object({ do: z.literal("god"), text: Said }), ...TurnActs,
]);
const BattleBody = z.discriminatedUnion("do", [
  // Words beside a move, an idea that is not one, its dice, an answer to who would stop (banter.ts).
  z.object({ do: z.literal("line"), text: z.string().trim().min(1).max(LINE_CHARS) }), z.object({ do: z.literal("propose"), text: z.string().trim().min(3).max(TRY_CHARS) }),
  z.object({ do: z.literal("try") }), z.object({ do: z.literal("forget") }), z.object({ do: z.literal("yield"), line: z.string().trim().max(LINE_CHARS).optional() }), z.object({ do: z.literal("offer"), yes: z.boolean() }),
  z.object({ do: z.literal("choose"), seq: Seq, choice: Chosen, line: z.string().trim().max(LINE_CHARS).optional() }), z.object({ do: z.literal("book"), mon: Id, choices: z.array(Choice).max(5) }), z.object({ do: z.literal("undo"), seq: Seq }), z.object({ do: z.literal("react"), reactions: Order }),
  z.object({ do: z.literal("ball"), seq: Seq, item: Id, target: Id.optional() }), z.object({ do: z.literal("auto"), on: z.boolean() }), z.object({ do: z.literal("close"), seq: Seq }),
]);
/** The last message the page already has. */
const last = (request: Request) => Math.max(0, Number(new URL(request.url).searchParams.get("last")) || 0);
const after = (request: Request) => Math.max(0, Number(new URL(request.url).searchParams.get("after")) || 0);

/** The tables of creation: the page does its sums with these, and the server checks them again. */
export const RULES = {
  natures: NATURES, ages: AGES, ranks: RANK_POINTS, human: HUMAN, money: START_MONEY, team_size: TEAM_SIZE,
  trainer_attributes: TRAINER_ATTRIBUTES, social: SOCIAL, trainer_skills: TRAINER_SKILLS, pokemon_skills: POKEMON_SKILLS,
};

const edit: PokeroleMatchHandler = async ({ request, stub, params, keyHash }) => text(await stub.pkEditPokemon(keyHash, params[1]!, await parseBody(request, PokemonBody)));

export const pokeroleMatchRoutes: [string, string, PokeroleMatchHandler][] = [
  ["GET", "/matches/:id/pokerole", async ({ stub, keyHash }) => text(await stub.pkView(keyHash))],
  [
    "GET",
    "/matches/:id/pokerole/creation",
    async ({ env, stub, campaignId }) => {
      if ((await stub.info()).game !== "pokerole3") throw badRequest("Questa partita non è di Pokérole");
      const campaign = campaignStub(env, campaignId);
      const [starters, shop] = await Promise.all([campaign.pkStarters(), campaign.pkShop()]);
      return text(`{"rules":${JSON.stringify(RULES)},"starters":${starters},"shop":${shop}}`);
    },
  ],
  ["GET", "/matches/:id/pokerole/dex/:id", async ({ stub, params }) => text(await stub.pkDexPage(params[1]!))],
  ["GET", "/matches/:id/pokerole/creation/:id", async ({ stub, params }) => text(await stub.pkStarter(params[1]!))],
  [
    "POST",
    "/matches/:id/pokerole/trainer",
    async ({ request, env, stub, keyHash, campaignId }) => {
      const key = player(keyHash);
      const body = await parseBody(request, CreateBody);
      const name = (await directory(env).myNames(key)).find((x) => x.campaign_id === campaignId)?.display_name;
      return text(await stub.pkCreate(key, name ?? "Giocatore", body.trainer, body.pokemon, body.purchases), 201);
    },
  ],
  [
    // One's own trainers of the other matches of this game.
    "GET",
    "/matches/:id/pokerole/trainer/old",
    async ({ env, params, keyHash, campaignId }) => {
      const key = player(keyHash);
      const others = (await directory(env).listMatches(campaignId)).filter((m) => m.id !== params[0]);
      const packs = await Promise.all(others.map(async (m) => ({ m, x: JSON.parse(await matchStub(env, m.id).pkPack(key)) as Pack | null })));
      return text(JSON.stringify({
        trainers: packs.flatMap(({ m, x }) => (x ? [{
          match: m.id, title: m.title, name: x.trainer.name, rank: x.trainer.rank, badges: x.trainer.badges.length, money: x.trainer.money,
          team: x.pokemon.filter((p) => p.place === "team").map((p) => p.pokemon.nickname || p.pokemon.species), box: x.pokemon.filter((p) => p.place === "box").length,
        }] : [])),
      }));
    },
  ],
  [
    "POST",
    "/matches/:id/pokerole/trainer/old",
    async ({ request, env, stub, params, keyHash, campaignId }) => {
      const key = player(keyHash);
      const { match } = await parseBody(request, BringBody);
      const from = (await directory(env).listMatches(campaignId)).find((m) => m.id === match && m.id !== params[0]);
      const pack = from ? await matchStub(env, from.id).pkPack(key) : "null";
      if (!from || pack === "null") throw notFound("In quella partita non hai un allenatore");
      const name = (await directory(env).myNames(key)).find((x) => x.campaign_id === campaignId)?.display_name;
      return text(await stub.pkBring(key, name ?? "Giocatore", from.title, pack), 201);
    },
  ],
  // The ready-made characters of this match's adventure (adventures.ts).
  ["GET", "/matches/:id/pokerole/trainer/ready", async ({ stub }) => text(await stub.pkReady())],
  [
    "POST",
    "/matches/:id/pokerole/trainer/ready",
    async ({ request, env, stub, keyHash, campaignId }) => {
      const key = player(keyHash);
      const { character } = await parseBody(request, z.object({ character: Id }).strict());
      const name = (await directory(env).myNames(key)).find((x) => x.campaign_id === campaignId)?.display_name;
      return text(await stub.pkTake(key, name ?? "Giocatore", character), 201);
    },
  ],
  ["PUT", "/admin/matches/:id/pokerole/adventure", async ({ request, stub }) => text(await stub.pkSetAdventure((await parseBody(request, z.object({ adventure: Id.nullable() }).strict())).adventure))],
  ["DELETE", "/matches/:id/pokerole/trainer", async ({ stub, keyHash }) => text(await stub.pkRemove(player(keyHash), null))],
  // The face of one's own trainer: null takes it away.
  ["PUT", "/matches/:id/pokerole/face", async ({ request, stub, keyHash }) => text(await stub.pkSetFace(player(keyHash), (await parseBody(request, z.object({ key: z.string().max(60).nullable() }))).key))],
  [
    "PUT",
    "/matches/:id/pokerole/goals/:id",
    async ({ request, stub, params, keyHash }) => {
      const index = Number(params[1]);
      if (!Number.isInteger(index) || index < 0) throw notFound("Traguardo non trovato");
      return text(await stub.pkGoal(player(keyHash), index, (await parseBody(request, GoalBody)).done));
    },
  ],
  ["POST", "/matches/:id/pokerole/goals/offer", async ({ request, stub, keyHash }) => { const b = await parseBody(request, z.object({ text: Goal, accept: z.boolean() }).strict()); return text(await stub.pkAnswerGoal(player(keyHash), b.text, b.accept)); }],
  ["POST", "/matches/:id/pokerole/goals", async ({ request, stub, keyHash }) => text(await stub.pkAddGoal(player(keyHash), (await parseBody(request, z.object({ text: Goal }))).text))],
  ["GET", "/matches/:id/pokerole/growth", async ({ stub, keyHash }) => text(await stub.pkTrainerGrowth(player(keyHash)))],
  [
    "POST",
    "/matches/:id/pokerole/growth",
    async ({ request, stub, keyHash }) => {
      const b = await parseBody(request, PromoteBody);
      return text(await stub.pkPromote(player(keyHash), b.spread, b.goals));
    },
  ],
  ["GET", "/matches/:id/pokerole/moves", async ({ stub, keyHash }) => text(await stub.pkMoves(player(keyHash)))],
  ["GET", "/matches/:id/pokerole/training", async ({ stub, keyHash }) => text(await stub.pkTraining(player(keyHash)))],
  ["GET", "/matches/:id/pokerole/pokemon/:id/growth", async ({ request, stub, params, keyHash }) => text(await stub.pkGrowth(keyHash, params[1]!, new URL(request.url).searchParams.get("machine")))],
  ["POST", "/matches/:id/pokerole/pokemon/:id/growth", async ({ request, stub, params, keyHash }) => text(await stub.pkGrow(player(keyHash), { ...(await parseBody(request, GrowBody)), pokemon: params[1]! }))],
  [
    "POST",
    "/matches/:id/pokerole/bag",
    async ({ request, stub, keyHash }) => {
      const b = await parseBody(request, BagBody);
      return text(await stub.pkMoveItem(player(keyHash), b.item, b.from, b.to, b.qty));
    },
  ],
  ["GET", "/matches/:id/pokerole/pokemon/:id", async ({ stub, params, keyHash }) => text(await stub.pkSheet(keyHash, params[1]!))],
  ["PATCH", "/matches/:id/pokerole/pokemon/:id", edit],
  ["GET", "/matches/:id/pokerole/arena", async ({ stub, keyHash }) => text(await stub.pkArena(player(keyHash)))],
  ["POST", "/matches/:id/pokerole/arena", async ({ request, stub, keyHash }) => text(await stub.pkArenaStart(player(keyHash), await parseBody(request, ArenaBody)), 201)],
  ["DELETE", "/matches/:id/pokerole/arena", async ({ stub, keyHash }) => text(await stub.pkArenaClose(player(keyHash)))],
  [
    "POST",
    "/matches/:id/pokerole/arena/choose",
    async ({ request, stub, keyHash }) => {
      const b = await parseBody(request, ChoiceBody);
      return text(await stub.pkArenaChoose(player(keyHash), b.seq, b.choice));
    },
  ],
  ["POST", "/matches/:id/pokerole/arena/undo", async ({ request, stub, keyHash }) => text(await stub.pkArenaUndo(player(keyHash), (await parseBody(request, z.object({ seq: Seq }))).seq))],
  ["PUT", "/matches/:id/pokerole/arena/reactions", async ({ request, stub, keyHash }) => text(await stub.pkArenaReact(player(keyHash), (await parseBody(request, z.object({ reactions: z.enum(ORDERS) }))).reactions))],
  ["GET", "/matches/:id/pokerole/story", async ({ request, stub, keyHash }) => text(await stub.pkStory(keyHash, after(request), keyHash === null, last(request)))],
  ["POST", "/matches/:id/pokerole/story", async ({ request, stub, keyHash }) => text(await stub.pkStoryDo(player(keyHash), await parseBody(request, StoryBody), after(request), false))],
  // What one may show in the contest under way, with its dice.
  ["GET", "/matches/:id/pokerole/story/contest", async ({ stub, keyHash }) => text(await stub.pkContest(player(keyHash)))],
  ["GET", "/matches/:id/pokerole/story/shop", async ({ stub }) => text(await stub.pkStoryShop())],
  ["GET", "/matches/:id/pokerole/story/map", async ({ stub }) => text(await stub.pkStoryMap())],
  ["GET", "/matches/:id/pokerole/story/battle", async ({ stub, keyHash }) => text(await stub.pkStoryBattle(keyHash, null))],
  ["POST", "/matches/:id/pokerole/story/battle", async ({ request, stub, keyHash }) => text(await stub.pkStoryBattleDo(player(keyHash), await parseBody(request, BattleBody)))],
  ["GET", "/matches/:id/pokerole/story/battle/:id", async ({ stub, params, keyHash }) => text(await stub.pkStoryBattle(keyHash, params[1]!))],
  ["GET", "/admin/matches/:id/pokerole/story", async ({ stub }) => text(await stub.pkStorySecrets())],
  ["POST", "/admin/matches/:id/pokerole/story", async ({ request, stub }) => text(await stub.pkStoryDo(null, await parseBody(request, AdminBody), after(request), true))],
  ["PATCH", "/admin/matches/:id/pokerole/pokemon/:id", async ({ request, stub, params }) => text(await stub.pkFix({ pokemon: params[1]!, fix: await parseBody(request, FixPokemon) }))],
  ["PATCH", "/admin/matches/:id/pokerole/trainers/:id", async ({ request, stub, params }) => text(await stub.pkFix({ trainer: params[1]!, fix: await parseBody(request, FixTrainer) }))],
  ["DELETE", "/admin/matches/:id/pokerole/trainers/:id", async ({ stub, params }) => text(await stub.pkRemove(null, params[1]!))],
  [
    "POST",
    "/admin/matches/:id/pokerole/trainers/:id/give",
    async ({ request, stub, params }) => {
      const body = await parseBody(request, GiveBody);
      if (Object.keys(body).length !== 1) throw badRequest("Una cosa alla volta: un Pokémon, uno strumento o dei soldi");
      return text(await stub.pkGive(params[1]!, body));
    },
  ],
];
