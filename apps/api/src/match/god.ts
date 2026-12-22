// God mode (Riccardo, 20/12/2026): "serve per modificare qualsiasi errore LLM abbia mai commesso". The
// admin writes what to change in plain words; one call turns it into these operations, and the server
// checks and applies each one in a turn of its own, so "annulla" takes it back.

import { z } from "zod";
import { enemyKey } from "./wounds";

const Who = z.string().trim().min(1).max(80);
// Keys may hold a character id (condizioni.30phsjEh10He): capitals and dashes after the first dot.
// A name written as it reads ("nemici.Elia Moro", spell test 20/12/2026) becomes the key the server uses.
const Key = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const k = v.trim();
  if (/^nemici\.[^.]+$/.test(k) && !/^nemici\.[a-z0-9_]+$/.test(k)) return enemyKey(k.slice("nemici.".length));
  return k.split(".").map((part, i) => (i === 0 ? part.toLowerCase() : part.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_").replace(/[^A-Za-z0-9_-]/g, ""))).join(".");
}, z.string().regex(/^[a-z][a-z0-9_]*(\.[A-Za-z0-9_-]+){0,3}$/).max(80));

/** The name of a director's note: "ritmo", "descrizioni"… */
const Slug = z.preprocess((v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "nota", z.string().min(1));

export const GodOpSchema = z.discriminatedUnion("tipo", [
  // A dynamic value of a PC or party NPC (HP, Sanity, Luck, magic points…).
  z.object({ tipo: z.literal("stato_pg"), chi: Who, campo: z.string().max(100), valore: z.unknown(), motivo: z.string().max(200).default("God mode") }),
  // A field of the sheet itself (a characteristic, a skill value, the occupation…).
  z.object({ tipo: z.literal("scheda"), chi: Who, campo: z.string().max(100), valore: z.unknown() }),
  // A list of the sheet replaced whole (weapons, equipment, skills).
  z.object({ tipo: z.literal("scheda_lista"), chi: Who, gruppo: z.string().max(60), voci: z.array(z.record(z.string(), z.unknown())).max(80) }),
  // Any key of the world: enemies, the fight, rounds, ammunition, fire, conditions, scene, positions.
  z.object({ tipo: z.literal("mondo"), chiave: Key, valore: z.unknown().optional() }),
  // The fight: who is in it and in which order, the round, whose turn it is. Starts one if none is running.
  z.object({
    tipo: z.literal("scontro"), round: z.coerce.number().int().min(1).max(99).optional(),
    ordine: z.array(z.object({ nome: Who, des: z.coerce.number().int().min(0).max(200).optional() })).min(1).max(20).optional(),
    tocca_a: Who.optional(),
  }),
  z.object({ tipo: z.literal("fine_combattimento"), motivo: z.string().max(200).default("lo ha deciso il God mode") }),
  // A chase (chapter 7; chase.ts): who flees, who pursues, the locations. The server rolls every speed roll.
  z.object({
    tipo: z.literal("inseguimento"),
    fuggono: z.array(z.object({ nome: Who, mov: z.coerce.number().int().min(1).max(30).optional(), des: z.coerce.number().int().min(1).max(200).optional(), veicolo: z.string().max(40).optional() })).min(1).max(8),
    inseguono: z.array(z.object({ nome: Who, mov: z.coerce.number().int().min(1).max(30).optional(), des: z.coerce.number().int().min(1).max(200).optional(), veicolo: z.string().max(40).optional() })).min(1).max(8),
    luoghi: z.array(z.object({
      nome: z.string().trim().min(1).max(60),
      ostacolo: z.object({ tipo: z.enum(["pericolo", "barriera"]).catch("pericolo"), descrizione: z.string().max(120), prova: z.string().max(40), pf: z.coerce.number().int().min(0).max(200).optional() }).optional().catch(undefined),
    })).max(10).default([]),
  }),
  // 16.8: shows a handout or a map of the scenario now; `image` is filled by the server before applying.
  z.object({
    tipo: z.literal("mostra"),
    etichetta: z.string().trim().min(1).max(120),
    image: z.object({ id: z.string(), label: z.string(), description: z.string().nullable(), category: z.string() }).optional(),
  }),
  z.object({ tipo: z.literal("fine_inseguimento"), motivo: z.string().max(200).default("lo ha deciso il God mode") }),
  z.object({ tipo: z.literal("fatto"), testo: z.string().trim().min(3).max(400), importanza: z.coerce.number().int().min(1).max(5).catch(4), visibilita: z.enum(["party", "gm"]).catch("party") }),
  z.object({ tipo: z.literal("ritratta_fatto"), id: z.coerce.number().int() }),
  z.object({
    tipo: z.literal("entita"), id: z.string().max(60).optional(), genere: z.enum(["npc", "place", "item", "faction", "other"]).catch("other"),
    nome: Who, alias: z.array(z.string().max(80)).max(6).catch([]), scheda: z.string().trim().min(1).max(900), visibilita: z.enum(["party", "gm"]).catch("party"),
  }),
  z.object({ tipo: z.literal("elimina_entita"), id: z.string().max(80) }),
  z.object({
    tipo: z.literal("relazione"), da: Who, verso: Who,
    livello: z.enum(["ostile", "diffidente", "freddo", "neutro", "cordiale", "fiducioso", "legato"]), impressione: z.string().trim().min(10).max(700),
    pensa: z.string().max(300).catch(""), prova: z.string().max(300).catch(""), vuole: z.string().max(300).catch(""), diffida: z.string().max(300).catch(""),
    episodio: z.string().trim().min(5).max(300).catch("correzione del God mode"),
  }),
  z.object({ tipo: z.literal("elimina_relazione"), da: Who, verso: Who }),
  z.object({ tipo: z.literal("rianima"), chi: Who }),
  z.object({ tipo: z.literal("uccidi"), chi: Who, causa: z.string().trim().min(3).max(200) }),
  // A Master message that was wrong, out of the chat and of the Master's memory of the scene.
  z.object({ tipo: z.literal("nascondi_messaggio"), id: z.coerce.number().int() }),
  // Riccardo, 22/12/2026: "la god mode deve poter resettare la chat, riscrivere la sequenza narrativa
  // tornando indietro". Every turn after this message is undone; 0 takes the whole story back.
  z.object({ tipo: z.literal("torna_a"), messaggio: z.coerce.number().int().min(0) }),
  // A director's note the Master follows at every turn until it is taken away.
  z.object({ tipo: z.literal("regia"), id: Slug, testo: z.string().trim().min(3).max(600) }),
  z.object({ tipo: z.literal("togli_regia"), id: Slug }),
  // The long term (Riccardo, 22/12/2026): a direction for where the story goes, then the plan is redone.
  z.object({ tipo: z.literal("piano"), id: Slug, testo: z.string().trim().min(3).max(600) }),
  z.object({ tipo: z.literal("togli_piano"), id: Slug }),
]);
export type GodOp = z.infer<typeof GodOpSchema>;

/** The reply: a short answer and the operations; each one checked alone, so one mistake does not drop the rest. */
export function parseGod(raw: string): { risposta: string; ops: GodOp[]; invalid: string[] } {
  const text = raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let obj: { risposta?: unknown; operazioni?: unknown } = {};
  try {
    obj = JSON.parse(start >= 0 ? text.slice(start, end + 1) : text);
  } catch {
    return { risposta: "", ops: [], invalid: ["risposta non leggibile"] };
  }
  const ops: GodOp[] = [];
  const invalid: string[] = [];
  for (const o of Array.isArray(obj.operazioni) ? obj.operazioni : []) {
    const r = GodOpSchema.safeParse(asFight(o));
    if (r.success) ops.push(r.data);
    else invalid.push(`${JSON.stringify(o).slice(0, 160)}: ${r.error.issues[0]?.message ?? "non valida"}`);
  }
  return { risposta: typeof obj.risposta === "string" ? obj.risposta.slice(0, 1500) : "", ops: ops.slice(0, 40), invalid };
}

/** The LLM sometimes writes the fight as a world key ("combattimento", "combattimento.stato"): read it as "scontro". */
function asFight(o: unknown): unknown {
  const x = o as { tipo?: string; chiave?: string; valore?: { round?: unknown; ordine?: { nome?: string; des?: number }[]; indice?: number } } | null;
  if (x?.tipo !== "mondo" || !/^combattimento(\.stato)?$/.test(x.chiave ?? "") || !Array.isArray(x.valore?.ordine)) return o;
  const ordine = x.valore!.ordine!.filter((c) => typeof c?.nome === "string").map((c) => ({ nome: c.nome!, ...(typeof c.des === "number" ? { des: c.des } : {}) }));
  const turn = typeof x.valore!.indice === "number" ? ordine[x.valore!.indice]?.nome : undefined;
  return { tipo: "scontro", round: x.valore!.round, ordine, ...(turn ? { tocca_a: turn } : {}) };
}
