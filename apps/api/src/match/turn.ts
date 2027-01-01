// Phase 4 support for the MatchDO: roll requests in the Master's text, budgets, Master plan schema.

import { safePurpose } from "./spoilers";
import { sameOne } from "./stakes";
import { z } from "zod";

import { normName } from "./memory";

/** Plan 8.1 and 7.4, the parts the match builds (the game's parts are in context/budget.ts). */
export const BUDGET_P4 = {
  sheet: 1500,
  profile: 600,
  otherPc: 250,
  state: 600,
  synopsis: 500,
  memory: 1200,
  /** The turning points still open: always there, in a fight too (match/past.ts). */
  turning: 350,
  recent: 2000,
  masterPlan: 700,
} as const;

/** The same in narrative turns (~100k planner, Riccardo 22/12/2026): what happened first, then the players. */
export const BUDGET_P4_WIDE = {
  ...BUDGET_P4,
  otherPc: 1500,
  /** Every PC's profile (what they played), not only the active one's. */
  profile: 1500,
  state: 2500,
  synopsis: 2000,
  memory: 10_000,
  turning: 2_000,
  facts: 220,
  recent: 9_000,
  /** The long-term plan's hints for now (renderLongTermForTurn). */
  masterPlan: 2000,
  fronts: 2000,
  relations: 5000,
  chapters: 6000,
  /** The session preparation: current scene, the next ones in full, the others in short. */
  prep: 10_000,
} as const;

/**
 * Narration and combat (Riccardo, 20/12/2026). In combat the rules search adds these words, in Italian
 * and as the English rulebooks write them (capitalized words cross languages in bridgeQuery).
 */
export const COMBAT_QUERY = "combattimento round ordine di iniziativa attacco schivare reagire danno Combat Round DEX Order Initiative Fighting Dodge Fight Back";

/**
 * Narrative turns: the rules that help to run the story (Riccardo, 22/12/2026), searched after the action's own,
 * Italian and English as for the combat query.
 */
export const NARRATIVE_QUERY = "prove di abilità difficoltà tiro forzato conseguenze del fallimento indagine indizi Sanità follia interazione sociale Skill Rolls Difficulty Levels Pushing Rolls Sanity Insanity Investigation Clues Opposed Rolls";

/** In a chase, the same for the rules of chapter 7. */
export const CHASE_QUERY = "inseguimento fuga tiro di velocità azioni di movimento pericolo barriera Chase Speed Roll Movement Actions Hazards Barriers MOV";

/** The rules of a phase, kept out of the others (Riccardo, 20/12/2026): the digest's paragraphs and the chapters. */
export type RulesPhase = { combat: boolean; chase: boolean };
const COMBAT_TOPIC = /^(combattiment|combat|scontr|lotta)/i;
const CHASE_TOPIC = /^(fug|insegu|chase)/i;
const topicOf = (label: string) => (COMBAT_TOPIC.test(label.trim()) ? "combat" : CHASE_TOPIC.test(label.trim()) ? "chase" : null);
/** The digest without the paragraphs of the phases not in play (a paragraph starts with its theme: "Combattimento. …"). */
export function digestFor(digest: string, p: RulesPhase): string {
  return digest.split(/\n(?=\S)/).filter((para) => {
    const t = topicOf(para.replace(/^[#*\s]+/, "").split(/[.:\n]/)[0] ?? "");
    return !t || (t === "combat" ? p.combat : p.chase);
  }).join("\n");
}
/** A rules chunk of a phase not in play, by its chapter ("6. Combat › …", "7. Chases › …"). */
export function offPhase(headingPath: string, p: RulesPhase): boolean {
  const chapter = (headingPath.split("›")[0] ?? "").replace(/^[\d.\s]+/, "");
  const t = topicOf(chapter);
  return t === "combat" ? !p.combat : t === "chase" ? !p.chase : false;
}

/** The <fase> block: which phase the scene is in, and in combat the round and the order. */
export function phaseText(world: Record<string, unknown>): string {
  if (world["scena.combattimento"] !== true) return "Narrazione: esplorazione, dialoghi e indagine. Nessun combattimento in corso.";
  const order = Array.isArray(world["scena.ordine_iniziativa"]) ? (world["scena.ordine_iniziativa"] as unknown[]).map(String).join(", ") : "";
  const round = world["scena.round"];
  return [
    `Combattimento in corso${round !== undefined ? `, round ${String(round)}` : ""}.`,
    order ? `Ordine di iniziativa: ${order}.` : "Ordine di iniziativa non ancora stabilito: stabiliscilo con le regole.",
    "Si procede per round nell'ordine di iniziativa; il combattimento finisce con la fuga, la resa o la sconfitta di una delle parti.",
  ].join("\n");
}

/** 10.1: a turn running longer than this is stuck (an LLM call that never returned). */
export const TURN_STALE_MS = 5 * 60_000;

export const GENERIC_PUSH_WARNING =
  "Se il tiro forzato fallisce, il Master ha mano libera: ferite, perdita di Sanità, oggetti perduti, cattura, o l'obiettivo raggiunto a caro prezzo. Non potrai spendere Fortuna su questo tiro.";

export type TurnRow = {
  id: number;
  status: "running" | "done" | "failed" | "undone";
  mode: string;
  actor_character_id: string;
  trigger_message_id: number | null;
  step: string;
  context_json: string | null;
  plan_json: string | null;
  constraints_json: string | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
  archive_status: string | null;
  archive_error: string | null;
};

export interface TurnInfo {
  id: number;
  status: string;
  mode: string;
  actor_character_id: string;
  actor_name: string | null;
  error: string | null;
  started_at: string;
}

export interface RollRequest {
  character_id: string;
  character_name: string;
  args: string;
  /** A firearm shot: how the player may shoot (single, aim, two or three shots, burst). */
  modes?: string[];
  /** Full auto (p. 113): the bullets of a volley, the rounds left, the targets in reach of the fire. */
  fire?: { volley: number; colpi: number; bersaglio: string; bersagli: string[]; metri: number; raffica_fissa: number };
  /** What the roll decides, shown to the player and written in the result (Riccardo, 22/12/2026). */
  purpose?: string;
  /** Rolled: a request is answered once (Riccardo, 20/12/2026: the Master asks for the rolls). */
  done?: boolean;
}

export interface ReactionRequest {
  character_id: string;
  character_name: string;
  attacker: string;
  weapon: "melee" | "firearm";
  /** The attacker's skill value, from the NPC's stats in the scenario: the server rolls for it. */
  attack_value: number;
  /** The damage if the attack hits ("1d6", "1d10+db"), rolled by the server (Riccardo, 20/12/2026). */
  damage?: string;
  weapon_name?: string;
  /** The rulebook's dice on the attacker's roll: range, conditions, outnumbered (match/attack.ts). */
  attack_bonus?: number;
  attack_penalty?: number;
  attack_difficulty?: "regular" | "hard" | "extreme";
  /** A fighting maneuver instead of a blow: the goal ("atterrare", "disarmare"). */
  maneuver?: string;
  /** The blow sets the PC on fire: the damage every round. */
  burn?: string;
  /** An enemy's full auto on this PC: the bullets of each volley, the volleys it already fired this round. */
  volleys?: number[];
  volley_offset?: number;
  /** The dice of the attack before the volley penalties. */
  volley_base?: { difficulty: "regular" | "hard" | "extreme"; bonus: number; penalty: number };
  notes?: string[];
  done?: { choice: string; message_id: number };
}

/**
 * "TIRO: Ada Ferri | Stealth difficile" lines, and "REAZIONE: Ada Ferri | Il guardiano | mischia | 45"
 * when an enemy attacks a PC (Riccardo, 20/12/2026): the player chooses how to react. at the end of the Master's text (SINGLE_TAIL_V1) become
 * buttons for that PC's player; the lines leave the narration. Unknown PCs are dropped, at most 2.
 */
export function parseRollRequests(raw: string, seated: { id: string; name: string }[]): { text: string; requests: RollRequest[]; reactions: ReactionRequest[]; shows: string[] } {
  const requests: RollRequest[] = [];
  // 16.8 point 4: "MOSTRA: Handout: Darkness 1" — a handout or map the players get now (the server checks it).
  const shows: string[] = [];
  const reactions: ReactionRequest[] = [];
  const kept: string[] = [];
  const findPc = (name: string) => {
    const who = normName(name);
    return (
      seated.find((s) => normName(s.name) === who) ??
      seated.find((s) => normName(s.name).split(" ").includes(who.split(" ")[0]!)) ??
      (seated.length === 1 ? seated[0] : undefined)
    );
  };
  for (const line of raw.split("\n")) {
    const sh = /^\s*[*_]*MOSTRA[*_]*\s*:\s*(.+?)\s*$/i.exec(line);
    if (sh) {
      const label = sh[1]!.replace(/[*_`«»"]/g, "").trim().slice(0, 120);
      if (label && shows.length < 3 && !shows.includes(label)) shows.push(label);
      continue;
    }
    const r = /^\s*[*_]*REAZIONE[*_]*\s*:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*\D*?(\d{1,3})\D*$/i.exec(line);
    if (r) {
      const pc = findPc(r[1]!);
      const value = Number(r[4]);
      const weapon = /fuoco|pistol|fucil|spar|arma da|firearm|gun|rifle|shotgun/i.test(r[3]!) ? "firearm" : "melee";
      if (pc && value >= 1 && value <= 100 && reactions.length < 2 && !reactions.some((x) => x.character_id === pc.id)) {
        reactions.push({ character_id: pc.id, character_name: pc.name, attacker: r[2]!.replace(/[*_`]/g, "").slice(0, 60), weapon, attack_value: value });
      }
      continue;
    }
    const m = /^\s*[*_]*TIRO[*_]*\s*:\s*(.+?)\s*\|\s*(.+?)\s*$/i.exec(line);
    if (!m) {
      kept.push(line);
      continue;
    }
    const pc = findPc(m[1]!);
    // "TIRO: Ada | Persuade # per convincere l'infermiera": what the roll is for (Riccardo, 22/12/2026).
    const [rawArgs, ...why] = m[2]!.split("#");
    const args = rawArgs!.replace(/^\/(roll|tira)\s+/i, "").replace(/[*_`]/g, "").trim().slice(0, 100);
    const purpose = safePurpose(why.join("#").replace(/[*_`]/g, "").trim()).slice(0, 120);
    if (pc && args && requests.length < 8) requests.push({ character_id: pc.id, character_name: pc.name, args, ...(purpose ? { purpose } : {}) });
  }
  return { text: kept.join("\n").trim(), requests, reactions, shows };
}

// ======================= Master plan (16.6) =======================

/**
 * The long-term plan (Riccardo, 22/12/2026: short, medium and long term). "deviation": the medium term says the
 * story left the plan; "front": a front came to its end; "god": a God mode direction for the long term.
 */
export type PlanTrigger = "start" | "periodic" | "chapter" | "twist" | "admin" | "rebuild" | "deviation" | "front" | "god";

export type PlanRow = {
  version: number;
  based_on_turn: number;
  trigger: PlanTrigger;
  plan_json: string;
  evaluation_json: string | null;
  tokens: number;
  locked_json: string | null;
  created_at: string;
};

const S = z.string().max(600);
const Arr = <T extends z.ZodTypeAny>(t: T, max = 10) => z.array(t).max(max).default([]);

export const MasterPlanSchema = z.object({
  punto_della_storia: S.default(""),
  /** The chapters of the whole story, in order (spine.ts reads them, and forgives). */
  capitoli: z.array(z.unknown()).max(24).catch([]).default([]),
  semi: Arr(z.object({ filone: S.default(""), fatto_id: z.coerce.number().int().nullable().optional(), cosa: S, ritorno_previsto: S, maturo_dopo_turno: z.coerce.number().int().nullable().optional() }).passthrough()),
  colpi_di_scena: Arr(z.object({ filone: S.default(""), descrizione: S, innesco: S, prerequisiti: Arr(S, 6), segreti_coinvolti: Arr(S, 6) }).passthrough()),
  agende_png: Arr(z.object({ nome: z.string().max(80), filone: S.default(""), agenda: S }).passthrough()),
  divergenze: Arr(z.object({ cosa: S, strade: Arr(S, 4) }).passthrough()),
  orologi: Arr(z.object({ nome: z.string().max(80), passi_fatti: z.coerce.number().int().min(0), passi_totali: z.coerce.number().int().min(1), cosa_succede_alla_fine: S }).passthrough()),
  ritmo: S.default(""),
  // Long term (22/12/2026): what each PC's own story brings, and what the other two levels get.
  fili_pg: Arr(z.object({ pg: z.string().max(80), filone: S.default(""), filo: S, prossimo_aggancio: S.default("") }).passthrough(), 8),
  indicazioni_medio: Arr(S, 8),
  indicazioni_turno: Arr(z.string().max(300), 6),
  valutazione: z
    .object({
      contraddizioni: Arr(S),
      semi_trascurati: Arr(S),
      colpi_maturi: Arr(S),
      rischio_binari: S.default(""),
      equita_pg: S.default(""),
      voti: z.object({ tensione: z.coerce.number().min(1).max(5), sorpresa: z.coerce.number().min(1).max(5), uso_del_passato: z.coerce.number().min(1).max(5) }).partial().default({}),
    })
    .partial()
    .optional(),
});
export type MasterPlan = z.infer<typeof MasterPlanSchema>;

// ======================= fronts: the plan's clocks, kept by the server =======================

/** World keys "fronte.<slug>": a clock of the long-term plan that the archivist moves on, turn by turn (undoable). */
export const FRONT_PREFIX = "fronte.";
export type Front = { nome: string; passi_fatti: number; passi_totali: number; alla_fine: string; avanza_quando: string; segnali: string[] };
export const frontSlug = (name: string) => normName(name).replace(/ /g, "_").slice(0, 40) || "fronte";

/** The plan's clocks as world fronts: a known front keeps the steps the server counted, unless the plan moved it on. */
export function frontsFromPlan(orologi: Record<string, unknown>[], world: Record<string, unknown>): Record<string, Front> {
  const out: Record<string, Front> = {};
  for (const o of orologi) {
    const nome = String(o.nome ?? "").trim();
    if (!nome) continue;
    const key = FRONT_PREFIX + frontSlug(nome);
    const old = world[key] as Front | undefined;
    const total = Math.max(1, Math.min(12, Number(o.passi_totali) || 4));
    const planned = Math.max(0, Number(o.passi_fatti) || 0);
    out[key] = {
      nome,
      passi_fatti: Math.min(total, Math.max(planned, old?.passi_fatti ?? 0)),
      passi_totali: total,
      alla_fine: String(o.cosa_succede_alla_fine ?? "").slice(0, 600),
      avanza_quando: String(o.avanza_quando ?? "").slice(0, 300),
      segnali: (Array.isArray(o.segnali) ? o.segnali : []).map(String).slice(0, 6),
    };
  }
  return out;
}

/** The fronts for the Master's prompt: where each is and the signs it shows now. */
export function renderFronts(world: Record<string, unknown>): string {
  return Object.entries(world)
    .filter(([k]) => k.startsWith(FRONT_PREFIX))
    .map(([k, v]) => {
      const f = v as Front;
      const done = f.passi_fatti >= f.passi_totali;
      return `- [${k.slice(FRONT_PREFIX.length)}] ${f.nome}: ${f.passi_fatti}/${f.passi_totali}${done ? " (COMPIUTO)" : ""}. Alla fine: ${f.alla_fine}${f.avanza_quando ? `. Avanza quando: ${f.avanza_quando}` : ""}${f.segnali.length ? `. Segnali da mostrare: ${f.segnali.join("; ")}` : ""}`;
    })
    .join("\n");
}

/**
 * The long-term plan's part for the turn: hints for now and the agendas of who is around (a few hundred tokens).
 * `moving`: who has an agenda of its own by now, newer than this one: never two for the same person.
 */
export function renderLongTermForTurn(plan: Record<string, unknown>, names: string[], moving: string[] = []): string {
  const near = new Set(names.map(normName));
  const lines: string[] = [];
  const away: string[] = [];
  if (plan.punto_della_storia) lines.push(`Punto della storia: ${String(plan.punto_della_storia)}`);
  for (const h of (plan.indicazioni_turno as unknown[] | undefined) ?? []) lines.push(`- ${String(h)}`);
  for (const a of (plan.agende_png as { nome?: string; agenda?: string }[] | undefined) ?? []) {
    if (!a.nome) continue;
    const n = normName(a.nome);
    if (moving.some((x) => sameOne(x, a.nome!))) continue;
    // "Orsola, the baker" and "Orsola" are the same person.
    if ([...near].some((x) => x === n || (x.length > 3 && n.includes(x)) || (n.length > 3 && x.includes(n)))) lines.push(`- ${a.nome} vuole: ${a.agenda ?? ""}`);
    else away.push(`- Fuori scena, ${a.nome}: ${a.agenda ?? ""}`);
  }
  for (const f of (plan.fili_pg as { pg?: string; filone?: string; prossimo_aggancio?: string }[] | undefined) ?? []) {
    if (f.pg && f.prossimo_aggancio && near.has(normName(f.pg))) lines.push(`- Aggancio per ${f.pg}${f.filone ? ` [${f.filone}]` : ""}: ${f.prossimo_aggancio}`);
  }
  if (plan.ritmo) lines.push(`Ritmo: ${String(plan.ritmo)}`);
  // Last: the first to go when the budget is short.
  return [...lines, ...away].join("\n");
}

/** What the admin locked: whole fields ("ritmo"), or single items of a list field. */
export interface LockedPlan {
  fields: string[];
  items: { field: string; item: unknown }[];
}

/** A locked field keeps its previous value; locked items stay first, LLM items that repeat them go. */
export function applyLocks(next: Record<string, unknown>, prev: Record<string, unknown>, locked: LockedPlan): Record<string, unknown> {
  const out: Record<string, unknown> = { ...next };
  for (const f of locked.fields) if (f in prev) out[f] = prev[f];
  const byField = new Map<string, unknown[]>();
  for (const { field, item } of locked.items) byField.set(field, [...(byField.get(field) ?? []), item]);
  for (const [field, items] of byField) {
    if (locked.fields.includes(field)) continue;
    const key = (x: unknown) => JSON.stringify(x);
    const lockedKeys = new Set(items.map(key));
    const firstText = (x: unknown) => normName(String(Object.values((x ?? {}) as Record<string, unknown>)[0] ?? ""));
    const lockedFirst = new Set(items.map(firstText));
    const rest = (Array.isArray(out[field]) ? (out[field] as unknown[]) : []).filter((x) => !lockedKeys.has(key(x)) && !lockedFirst.has(firstText(x)));
    out[field] = [...items, ...rest];
  }
  return out;
}

/** GET /admin/matches/:id/master-plan.md (16.6): the plan and its evaluation, readable. */
export function planMarkdown(plan: Record<string, unknown>, evaluation: Record<string, unknown> | null, row: { version: number; trigger: string; based_on_turn: number; created_at: string }): string {
  const lines = [`# Master plan, versione ${row.version}`, "", `Aggiornato dopo il turno ${row.based_on_turn} (${row.trigger}), ${row.created_at.slice(0, 16).replace("T", " ")}.`, ""];
  const section = (title: string, value: unknown) => {
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) return;
    lines.push(`## ${title}`, "");
    if (typeof value === "string") lines.push(value, "");
    else if (Array.isArray(value)) {
      for (const v of value) lines.push(`- ${typeof v === "object" ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `**${k}**: ${Array.isArray(x) ? x.join("; ") : String(x)}`).join(" · ") : String(v)}`);
      lines.push("");
    } else lines.push("```json", JSON.stringify(value, null, 2), "```", "");
  };
  section("Punto della storia", plan.punto_della_storia);
  section("Capitoli", plan.capitoli);
  section("Semi", plan.semi);
  section("Colpi di scena", plan.colpi_di_scena);
  section("Agende dei PNG", plan.agende_png);
  section("Divergenze", plan.divergenze);
  section("Orologi", plan.orologi);
  section("Fili dei PG", plan.fili_pg);
  section("Indicazioni per le prossime scene", plan.indicazioni_medio);
  section("Indicazioni per il turno", plan.indicazioni_turno);
  section("Ritmo", plan.ritmo);
  if (evaluation) {
    lines.push("# Valutazione", "");
    section("Contraddizioni", evaluation.contraddizioni);
    section("Semi trascurati", evaluation.semi_trascurati);
    section("Colpi di scena maturi", evaluation.colpi_maturi);
    section("Rischio di binari", evaluation.rischio_binari);
    section("Equità tra i PG", evaluation.equita_pg);
    section("Voti", evaluation.voti);
  }
  return lines.join("\n");
}

// ======================= memory editor (9.5) =======================

export const MemoryEditSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fact_add"), text: z.string().trim().min(3).max(400), entities: z.array(z.string().max(80)).max(8).optional(), importance: z.number().int().min(1).max(5).optional(), visibility: z.enum(["party", "gm"]).optional() }),
  z.object({ kind: z.literal("fact_edit"), id: z.number().int(), text: z.string().trim().min(3).max(400).optional(), importance: z.number().int().min(1).max(5).optional(), visibility: z.enum(["party", "gm"]).optional(), retracted: z.boolean().optional(), closed: z.boolean().optional() }),
  z.object({ kind: z.literal("entity"), id: z.string().max(60).optional(), tipo: z.enum(["npc", "place", "item", "faction", "other"]), nome: z.string().trim().min(1).max(80), alias: z.array(z.string().max(80)).max(6).optional(), scheda: z.string().trim().min(1).max(900), visibilita: z.enum(["party", "gm"]).optional() }),
  z.object({ kind: z.literal("entity_delete"), id: z.string().max(60) }),
  // Relations (Riccardo, 20/12/2026): the admin may set any level, the rules of slow change bind the archivist.
  z.object({
    kind: z.literal("relation"), da: z.string().trim().min(1).max(80), verso: z.string().trim().min(1).max(80),
    livello: z.enum(["ostile", "diffidente", "freddo", "neutro", "cordiale", "fiducioso", "legato"]), impressione: z.string().trim().min(10).max(700),
    pensa: z.string().max(300).optional(), prova: z.string().max(300).optional(), vuole: z.string().max(300).optional(), diffida: z.string().max(300).optional(),
    episodio: z.string().trim().min(5).max(300),
  }),
  z.object({ kind: z.literal("relation_delete"), da: z.string().trim().min(1).max(80), verso: z.string().trim().min(1).max(80) }),
  z.object({ kind: z.literal("world"), key: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+){0,3}$/).max(80), value: z.unknown().optional() }),
  z.object({ kind: z.literal("profile"), character_id: z.string().max(40), text: z.string().trim().min(10).max(5000) }),
  z.object({ kind: z.literal("settings"), values: z.record(z.enum(["chapter_every_turns", "master_plan_every_turns"]), z.number().int()) }),
]);
export type MemoryEdit = z.infer<typeof MemoryEditSchema>;
