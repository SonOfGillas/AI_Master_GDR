// Session preparation (Riccardo, 20/12/2026): a rare, wide call that reads the scenario ahead and plans
// the scenes to show the players next, with the ways from one to the next. Every turn then gets only the
// current scene in full; the archivist says which prepared scene the party is in.

import { z } from "zod";
import { DatesSchema } from "./dates";
import { RescueSchema } from "./hooks";
import { ROLES, roleOf } from "./stakes";
import { isLived, MoversSchema, ThreadsSchema, type Woven } from "./threads";

/** How much of the scenario the preparation reads (tokens): far more than a turn, because it is rare. */
export const PREP_BUDGET = {
  /**
   * Medium term, ~200k (Riccardo, 22/12/2026: "200k … non ha tanto senso dare così spazio allo scenario …
   * meglio riempire queste chiamate di informazioni più importanti"): the scenario from the current chapter
   * on, then what happened, the relations and the players.
   */
  scenario: 60_000,
  /** When the provider refuses the long prompt (some of the router's have a 256k window). */
  fallbackScenario: 40_000,
  memory: 40_000,
  facts: 1500,
  chapters: 20_000,
  relations: 15_000,
  entities: 15_000,
  previous: 5_000,
  recent: 25_000,
  /** The long-term plan, in full. */
  longTerm: 8_000,
  perTurn: 1_400,
} as const;

/**
 * Long term, ~500k (Riccardo, 22/12/2026: "Preparazione della sessione puoi espanderlo a 500k", moved to the long
 * term): the whole scenario, and the whole story as it was played.
 */
export const LONG_BUDGET = {
  scenario: 320_000,
  fallbackScenario: 150_000,
  memory: 60_000,
  facts: 4000,
  chapters: 30_000,
  relations: 20_000,
  entities: 25_000,
  recent: 20_000,
  previous: 6_000,
  prep: 6_000,
} as const;

/** Narrative turns between two medium-term refreshes, besides its other triggers. */
export const PREP_EVERY_TURNS = 10;

/** A new session: the last message is older than this, and the next narrative turn prepares again. */
export const SESSION_GAP_MS = 6 * 60 * 60_000;

/** Turns that must pass between two automatic preparations (a manual one is always allowed). */
export const PREP_MIN_TURNS = 6;

/** "aggancio": the players are losing the thread (hooks.ts). "periodico": every PREP_EVERY_TURNS narrative turns; "lungo_termine": the long-term plan changed; "fronte": a front moved on. */
export type PrepTrigger = "inizio" | "nuova_sessione" | "scene_finite" | "fuori_piano" | "admin" | "periodico" | "lungo_termine" | "fronte" | "aggancio" | "filone";

// Too long is not wrong (Riccardo, 20/12/2026: "ritmo" over 400 characters failed an opening twice):
// texts are shortened and lists cut, never rejected.
const S = (n = 600, min = 0) => z.string().trim().min(min).transform((x) => clip(x, n));
const List = <T extends z.ZodTypeAny>(t: T, max: number) => z.array(t).transform((xs) => xs.slice(0, max)).default([]);
export const clip = (x: string, n: number) => (x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x);

export const SceneSchema = z.object({
  id: z.string().trim().regex(/^s\d{1,2}$/, "id come s1, s2…"),
  titolo: S(120, 1),
  capitolo: z.coerce.number().int().min(0).max(500).nullable().default(null),
  sezioni: List(z.coerce.number().int().min(0), 12),
  scopo: S(400).default(""),
  cosa_succede: S(1200).default(""),
  cosa_mostrare: List(S(300), 8),
  indizi: List(z.object({ cosa: S(300), come: S(300).default(""), essenziale: z.boolean().default(false), alternative: List(S(200), 3) }).passthrough(), 8),
  png: List(z.object({ nome: S(80), /** What the players call them until they know the name (veil.ts). */ noto_come: S(100).optional().catch(undefined), vuole: S(300).default(""), reazioni: S(400).default("") }).passthrough(), 6),
  segreti: List(S(300), 6),
  /** The beats of the threads that can happen here, «f1 t3». */
  tappe: List(S(20), 4).catch([]),
  /** For whoever and whatever comes on stage: why, and what makes it fit there and then (onstage.ts). */
  in_scena: List(z.object({ cosa: S(100), ruolo: z.preprocess(roleOf, z.enum(ROLES).optional()), perche: S(200).default(""), coerenza: S(240).default("") }).passthrough(), 8).catch([]),
  /** Pokérole: wild Pokémon and challengers of the scene. Cthulhu's prompt never asks for them. */
  incontri: List(S(300), 6),
  tiri_probabili: List(S(120), 6),
  uscite: List(z.object({ se: S(300), verso: z.string().trim().max(20) }).passthrough(), 6),
});
export type Scene = z.infer<typeof SceneSchema>;

export const PrepSchema = z
  .object({
    dove_siamo: S(800, 1),
    obiettivo_sessione: S(500).default(""),
    /** Where the story is going, beat by beat (threads.ts). Not there in what was prepared before 01/01/2027. */
    filoni: ThreadsSchema,
    /** Who moves for them, in the game whose people have no steps and hours of their own (npcs.ts). */
    agende: MoversSchema,
    /** What the scenario has at an hour (dates.ts). */
    appuntamenti: DatesSchema,
    scene: z.array(SceneSchema).min(2, "almeno 2 scene").max(8, "al massimo 8 scene"),
    scena_corrente: z.string().trim().max(20),
    reazioni_previste: List(z.object({ se: S(300), allora: S(500) }).passthrough(), 10),
    passaggio_capitolo: z.object({ quando: S(400), verso_capitolo: z.coerce.number().int().min(0).nullable().default(null) }).partial().optional(),
    ritmo: S(400).default(""),
    note_per_il_master: S(800).default(""),
    // The medium term tells the long term the story left its plan (Riccardo, 22/12/2026).
    // The players have lost the thread: what comes back, and what draws them in (hooks.ts).
    aggancio: RescueSchema.optional(),
    rifare_lungo_termine: z.object({ serve: z.boolean().catch(false).default(false), motivo: S(400).default("") }).partial().optional(),
  })
  .superRefine((p, ctx) => {
    const ids = new Set(p.scene.map((s) => s.id));
    if (ids.size !== p.scene.length) ctx.addIssue({ code: "custom", path: ["scene"], message: "id di scena ripetuti" });
    if (!ids.has(p.scena_corrente)) ctx.addIssue({ code: "custom", path: ["scena_corrente"], message: "non è l'id di una scena" });
    for (const s of p.scene) {
      for (const u of s.uscite) {
        if (u.verso !== "fine" && u.verso !== "capitolo_successivo" && !ids.has(u.verso)) {
          ctx.addIssue({ code: "custom", path: ["scene", s.id, "uscite"], message: `uscita verso «${u.verso}» che non esiste` });
        }
      }
    }
  });
export type Prep = z.infer<typeof PrepSchema>;

export type PrepRow = {
  version: number;
  based_on_turn: number;
  trigger: PrepTrigger;
  chapter_ord: number | null;
  prep_json: string;
  notes: string | null;
  tokens: number;
  context_tokens: number;
  created_at: string;
};

/** The current scene: the one the archivist marked, if it is in this preparation, else the prepared start. */
export function currentScene(prep: Prep, marked: unknown): Scene {
  return prep.scene.find((s) => s.id === marked) ?? prep.scene.find((s) => s.id === prep.scena_corrente) ?? prep.scene[0]!;
}

const bullets = (title: string, items: string[]) => (items.length ? [`${title}:`, ...items.map((x) => `- ${x}`)] : []);

const onStage = (s: Scene) => bullets("Perché è in scena", (s.in_scena ?? []).map((x) => `${x.cosa}${x.ruolo === "sfondo" ? " (solo sfondo)" : ""}: ${[x.perche, x.coerenza].filter(Boolean).join(" Qui e allora: ")}`));

/** <preparazione> in the Master's prompt: the current scene in full, the others in a line, where to go. */
export function renderPrepForTurn(prep: Prep, current: Scene, o: { wide?: boolean; woven?: Woven } = {}): string {
  const exits = (s: Scene) => s.uscite.map((u) => `se ${u.se} → ${u.verso}`).join("; ");
  // A secret is one until its beat; then it is a thing that has happened, and the Master is not told to hide it.
  const lived = (x: string) => !!o.woven && isLived(x, o.woven);
  const secrets = (s: Scene) => [...bullets("Segreti da non rivelare ancora", s.segreti.filter((x) => !lived(x))), ...bullets("Non più segreto, è già venuto fuori", s.segreti.filter(lived))];
  const beats = (s: Scene) => ((xs) => (xs.length ? `Tappe che possono succedere qui: ${xs.join(", ")}` : ""))((s.tappe ?? []).filter((x) => !lived(x)).map((x) => `[${x}]`));
  const detail = (s: Scene) => [
    beats(s),
    s.scopo && `Scopo: ${s.scopo}`,
    s.cosa_succede && `Cosa succede: ${s.cosa_succede}`,
    ...bullets("Da mostrare", s.cosa_mostrare),
    ...bullets("Indizi", s.indizi.map((i) => `${i.essenziale ? "[essenziale] " : ""}${i.cosa}${i.come ? `: ${i.come}` : ""}${i.alternative.length ? ` (altrimenti: ${i.alternative.join("; ")})` : ""}`)),
    ...bullets("PNG", s.png.map((n) => `${n.nome}: vuole ${n.vuole || "—"}; ${n.reazioni}`)),
    ...secrets(s),
    ...onStage(s),
    ...bullets("Incontri possibili", s.incontri ?? []),
    s.tiri_probabili.length ? `Tiri probabili: ${s.tiri_probabili.join("; ")}` : "",
  ];
  // Narrative turns (Riccardo, 22/12/2026: "molto più spazio alle istruzioni che riceve dalla sessione"): the
  // scenes the current one leads to, in full, so the Master can foreshadow them and move there in time.
  const nextIds = new Set(current.uscite.map((u) => u.verso));
  const next = o.wide ? prep.scene.filter((s) => s.id !== current.id && nextIds.has(s.id)) : [];
  const lines = [
    o.wide && prep.dove_siamo ? `Dove siamo: ${prep.dove_siamo}` : "",
    `Obiettivo della sessione: ${prep.obiettivo_sessione || "—"}`,
    `Scena in corso: ${current.id}. ${current.titolo}${current.capitolo !== null ? ` (capitolo ${current.capitolo + 1})` : ""}`,
    current.scopo && `Scopo: ${current.scopo}`,
    current.cosa_succede && `Cosa succede: ${current.cosa_succede}`,
    ...bullets("Da mostrare", current.cosa_mostrare),
    ...bullets("Indizi", current.indizi.map((i) => `${i.essenziale ? "[essenziale] " : ""}${i.cosa}${i.come ? `: ${i.come}` : ""}${i.alternative.length ? ` (altrimenti: ${i.alternative.join("; ")})` : ""}`)),
    ...bullets("PNG", current.png.map((n) => `${n.nome}: vuole ${n.vuole || "—"}; ${n.reazioni}`)),
    beats(current),
    ...secrets(current),
    ...onStage(current),
    ...bullets("Incontri possibili", current.incontri ?? []),
    current.tiri_probabili.length ? `Tiri probabili: ${current.tiri_probabili.join("; ")}` : "",
    exits(current) && `Uscite: ${exits(current)}`,
    ...next.flatMap((s) => ["", `Scena dopo: ${s.id}. ${s.titolo}${s.capitolo !== null ? ` (capitolo ${s.capitolo + 1})` : ""}`, ...detail(s), exits(s) && `Uscite: ${exits(s)}`]),
    "",
    "Altre scene preparate:",
    ...prep.scene.filter((s) => s.id !== current.id && !next.includes(s)).map((s) => `- ${s.id}. ${s.titolo}: ${s.scopo}${exits(s) ? ` [${exits(s)}]` : ""}`),
    ...bullets("Se i giocatori…", prep.reazioni_previste.map((r) => `${r.se} → ${r.allora}`)),
    prep.passaggio_capitolo?.quando ? `Passaggio al capitolo successivo: ${prep.passaggio_capitolo.quando}` : "",
    prep.ritmo && `Ritmo: ${prep.ritmo}`,
    o.wide && prep.note_per_il_master ? `Note per il Master: ${prep.note_per_il_master}` : "",
  ];
  return lines.filter((l): l is string => typeof l === "string" && l !== "").join("\n");
}

/** <scene_preparate> for the archivist: ids, titles and exits, nothing secret it does not need. */
export function renderScenesForArchivist(prep: Prep, current: Scene): string {
  return [
    `Scena in corso: ${current.id}`,
    ...prep.scene.map((s) => `${s.id}. ${s.titolo}${s.uscite.length ? ` (uscite: ${s.uscite.map((u) => `${u.se} → ${u.verso}`).join("; ")})` : ""}`),
  ].join("\n");
}

/** Readable preparation for the admin. */
export function prepMarkdown(prep: Prep, row: Pick<PrepRow, "version" | "trigger" | "based_on_turn" | "created_at">): string {
  const out = [`# Preparazione della sessione, versione ${row.version}`, "", `Dopo il turno ${row.based_on_turn} (${row.trigger}), ${row.created_at.slice(0, 16).replace("T", " ")}.`, "", `**Dove siamo:** ${prep.dove_siamo}`, "", `**Obiettivo:** ${prep.obiettivo_sessione}`, ""];
  for (const s of prep.scene) {
    out.push(`## ${s.id}. ${s.titolo}${s.id === prep.scena_corrente ? " (partenza)" : ""}`, "");
    out.push(renderPrepForTurn({ ...prep, scene: [s], reazioni_previste: [], passaggio_capitolo: undefined, ritmo: "", obiettivo_sessione: "" }, s).split("\n").slice(1).join("\n"), "");
  }
  if (prep.reazioni_previste.length) out.push("## Se i giocatori…", "", ...prep.reazioni_previste.map((r) => `- ${r.se} → ${r.allora}`), "");
  if (prep.passaggio_capitolo?.quando) out.push(`**Passaggio al capitolo successivo:** ${prep.passaggio_capitolo.quando}`, "");
  if (prep.note_per_il_master) out.push(`**Note:** ${prep.note_per_il_master}`, "");
  return out.join("\n");
}
