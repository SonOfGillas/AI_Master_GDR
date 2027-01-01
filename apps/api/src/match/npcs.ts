/**
 * NPCs with plans of their own, and an ending that gives the word back to the players (Riccardo, 23/12/2026, after
 * "The Darkness Beneath the Hill": "gli altri personaggi non hanno praticamente mai aiutato il giocatore, non hanno
 * mai avuto iniziativa"; "la risposta del Master deve concludersi con un invito a fare qualcosa, senza spoiler").
 * In 31 turns one companion looked at his watch, one out of the window, one kept a hand in his pocket: the prompts
 * asked for life, and gestures were enough. Here an NPC has an aim, a next step and what it has already done; the
 * server refuses a plan where nobody does anything, and closes the answer when the Master forgot to.
 *
 * Then (same day): "devono essere come dei giocatori che cercano di vincere lo scenario", "anche i PNG principali della
 * trama", "devono correre". Each has an agenda written by a call of its own: the companions' one never sees the
 * scenario, so they cannot know too much; the plot characters' one does. A step ends at a date and time of the story (clock.ts), and
 * then the server takes it as done: the story goes on whether the players follow it or not.
 *
 * On the same threads as the rest of the story (1/1/2027: "agende e filoni strettamente correlate, niente cose contrastanti"):
 * a plot character's agenda says which thread it serves, and a step that is a beat of it waits for the beat (threads.ts).
 */
import { z } from "zod";
import type { CheckOutcomes, TurnPlan } from "./planner";
import { addMinutes, parseTime, sameAge, sayTime } from "./clock";
import { coverage, told, type Told } from "./repeats";
import { agendaThread, beatOf, type Mover, type Weave } from "./threads";

/** What of a turn's plan the agendas look at. */
export type Acts = Pick<TurnPlan, "iniziative" | "fuori_scena" | "png">;

export const NPC_PLAN_PREFIX = "piani_png.";

const T = (max: number) => z.preprocess((v) => (v === null || v === undefined ? "" : typeof v === "string" ? v.trim() : JSON.stringify(v)), z.string().transform((x) => (x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x)));
const StepSchema = z.object({ passo: T(220).pipe(z.string().min(1)), come: T(160), entro: z.preprocess(parseTime, z.string()).default(""), traccia: T(200), fatto: z.boolean().catch(false),
  /** The step is a beat of its thread: its id. */
  tappa: T(12) });
export type AgendaStep = z.infer<typeof StepSchema>;
const some = <X extends z.ZodTypeAny>(t: X, max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.unknown())).transform((xs) => xs.flatMap((x) => { const p = t.safeParse(x); return p.success ? [p.data as z.infer<X>] : []; }).slice(0, max));
const AgendaSchema = z.object({
  nome: T(80).pipe(z.string().min(1)),
  /** How the character talks and faces things: the narrator reads this too, so no secrets here. */
  /** The thread it serves, "" = background (threads.ts). */
  filone: T(60),
  carattere: T(260), obiettivo: T(260).pipe(z.string().min(1)), crede: T(260), dove: T(120),
  piano: some(StepSchema, 5), se_va_male: T(220), contrasto: T(260), limite: T(160),
});
export type Agenda = Omit<z.infer<typeof AgendaSchema>, "nome"> & { turno: number };
/** A minor character (Riccardo, 23/12/2026: "mini agende anche ai PNG secondari… non passivi"): no steps, no hours. */
const MiniSchema = z.object({ nome: T(80).pipe(z.string().min(1)), carattere: T(120), vuole: T(160).pipe(z.string().min(1)), reazione: T(220) });
export type Mini = { carattere: string; reazione: string };
export type AgendaKind = "party" | "trama";
export const AGENDA = { every: 8, retry: 3, maxPlot: 6, maxMinor: 8, maxTokens: 7000, temperature: 0.7, scenario: 60_000 } as const;

/** What an NPC is up to: kept in the world state, so an undone turn takes it back. */
export interface NpcPlan {
  nome: string;
  vuole: string;
  prossimo: string;
  /** The last things it did, newest last: not to be done again. */
  fatto: string[];
  turno: number;
  tipo?: AgendaKind;
  agenda?: Agenda;
  mini?: Mini;
  /** Why the current step cannot go on: a new agenda is needed. */
  blocco?: string;
}
/** NPCs without an agenda are forgotten after this many turns without doing anything; a minor one comes back later. */
const FORGET = 15;
const FORGET_MINOR = 60;
const lasts = (p: NpcPlan) => (p.mini ? FORGET_MINOR : FORGET);

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const TITLES = new Set(["the", "dott", "dottor", "dottore", "dottoressa", "doctor", "prof", "professor", "professore", "professoressa", "signor", "signore", "signora", "mister", "mrs", "miss", "padre", "del", "dello", "della", "dell", "dei", "degli", "delle", "con", "nel", "nella", "png", "party"]);
/** One name inside the other ("Neri", "Dr. Bruno Neri"); a common word is not enough ("l'uomo del porto", "l'uomo in nero"). */
export const samePerson = (a: string, b: string) => {
  const parts = (s: string) => (plain(s).match(/[a-z]{3,}/g) ?? []).filter((w) => !TITLES.has(w));
  const [x, y] = [parts(a), parts(b)].sort((p, q) => p.length - q.length) as [string[], string[]];
  return x.length > 0 && x.every((w) => y.includes(w));
};
/** Whose name is exactly this comes first: "Conti" may be there beside "Carla Conti". */
const agendaOf = (known: [string, NpcPlan][], name: string) => known.find(([, v]) => v.nome === name) ?? known.find(([, v]) => samePerson(v.nome, name));
export const npcPlanKey = (name: string) => NPC_PLAN_PREFIX + plain(name).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Watching, waiting, touching one's hat: presence, not initiative. */
const IDLE = /^(?:(?:poi|intanto|ora|si limita a)\s+)?(?:non (?:si muove|dice|risponde|parla|interviene)|(?:si )?(?:guarda|osserva|fissa|scruta|resta|rimane|aspetta|attende|annuisce|tace|sospira|esita|ascolta|controlla (?:l'ora|l'orologio|la strada)|tiene d'occhio|tiene la mano|tiene le mani|sorveglia|si (?:volta|gira|ferma|appoggia|siede|alza|sistema|tocca|irrigidisce|stringe)|apre e (?:ri)?chiude|(?:ri)?apre l'orologio|(?:ri)?chiude (?:l'orologio|la valigetta)|(?:tira fuori|estrae) l'orologio|commenta|mormora|borbotta))(?![a-zà-ù])/i;
/** After the idle gesture, something that does count. */
const DOES = /\b(prende|afferra|(?<!(?:la|una|alla|sulla|dalla|nella|della) )porta|consegna|offre|da a|cerca|fruga|apre (?:la porta|il cassetto|la scatola|il faldone)|blocca|ferma (?:il|la|lo|l'|un)|distrae|convince|chiede a|parla con|segue|insegue|raggiunge|va (?:a|da|in|su|verso|al\w*|dal\w*|nel\w*)|corre|legge(?!,| l'ora| e )|copia|scrive|traduce|spiega|cura|medica|benda|aiuta|solleva|sposta|rompe|forza|scassina|nasconde|ruba|mente|minaccia|ordina|propone|racconta|confessa|ammette|rifiuta|chiama|telefona|paga|compra|accende|spegne|lega|tende|spinge|tira (?:la|il|su|via)|scende|sale|entra|esce|scappa|attacca|chiude (?:la porta|a chiave)|mostra|indica|trova|misura|disegna|fotografa)\b/i;

export const isIdle = (what: string) => {
  const w = plain(what.trim());
  return !w || (IDLE.test(w) && !DOES.test(w));
};

/** "Offrire da bere ai pescatori" and "offre un bicchiere a un pescatore": the words by how they begin. `least`: how many of the step's. */
const sameDeed = (step: string, deed: string, least: number) => {
  const begin = (s: string) => new Set((plain(s).match(/[a-z]{4,}/g) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 4)));
  const [want, has] = [begin(step), begin(deed)];
  const hit = [...want].filter((w) => has.has(w)).length;
  return hit >= 2 && hit / want.size >= least;
};
const COMMON = new Set(["della", "dello", "delle", "degli", "dalla", "dallo", "dalle", "alla", "allo", "alle", "agli", "nella", "nello", "nelle", "sulla", "sullo", "sulle", "prima", "dopo", "verso", "senza", "come", "dove", "quando", "anche", "ancora", "tutti", "tutto", "loro", "sono", "questo", "quello", "altro", "altri"]);

const plansOf = (world: Record<string, unknown>) => Object.entries(world).filter(([k, v]) => k.startsWith(NPC_PLAN_PREFIX) && v && typeof v === "object") as [string, NpcPlan][];
const stepNow = (p: NpcPlan) => p.agenda?.piano.find((x) => !x.fatto);
/** The beat the step under way would bring about, still to come: it happens when the story calls it, never off stage. */
const beatNow = (p: NpcPlan, weave?: Weave) => {
  const step = weave && p.agenda?.filone ? stepNow(p) : undefined;
  const b = step ? beatOf(step, p.agenda!.filone, weave!) : null;
  return b && !b.done ? b.beat : null;
};
/** The plot characters with an agenda, each with its thread and the next of its beats. */
export const agendaMovers = (world: Record<string, unknown>, weave: Weave): Mover[] =>
  plansOf(world).flatMap(([, p]) => {
    if (p.tipo !== "trama" || !p.agenda) return [];
    const ties = p.agenda.piano.filter((x) => !x.fatto).map((x) => beatOf(x, p.agenda!.filone, weave)).filter((b) => b && !b.done);
    return [{ name: p.nome, thread: p.agenda.filone ?? "", ...(ties[0] ? { beat: ties[0].beat.id } : {}) }];
  });
/** A character has just finished, before the players' eyes, the step that is a beat: the beat has happened too. */
export function beatActed(plan: Pick<Acts, "iniziative">, world: Record<string, unknown>, weave: Weave, called: (said: string) => string = (said) => said): { id: string; filone: string; fatto: string; stimolo: string } | null {
  for (const i of plan.iniziative) {
    const p = i.passo_compiuto ? agendaOf(plansOf(world), called(i.chi))?.[1] : undefined;
    const b = p && p.tipo === "trama" ? beatNow(p, weave) : null;
    if (b) return { id: b.id, filone: p!.agenda!.filone, fatto: `${i.fa}. ${i.cosa_cambia}`, stimolo: "" };
  }
  return null;
}

/**
 * The <piani_png> block: aims, next steps, what was done, and who has been still for too long. The companions first,
 * then the plot's characters, on stage or not. `short`: fights and chases, only who may matter there. Who has no
 * agenda of steps is read only when on stage (`present`) or talked about (`named`), not at every turn.
 */
export function renderNpcPlans(world: Record<string, unknown>, party: string[], turn: number, o: { short?: boolean; present?: string[]; named?: string[]; weave?: Weave; /** How an hour is written in this world. */ say?: (time: string) => string } = {}): string {
  const say = o.say ?? sayTime;
  const plans = plansOf(world).map(([, v]) => v);
  const line = (p: NpcPlan, mine: boolean) => {
    const a = p.agenda;
    const step = stepNow(p);
    const later = a?.piano.filter((x) => !x.fatto).slice(1) ?? [];
    const beat = beatNow(p, o.weave);
    const serves = !o.weave?.threads.length || !a ? "" : a.filone ? `, per il filone [${a.filone}]` : ", di sfondo";
    const tag = mine ? " (PNG del party)" : p.tipo === "trama" ? ` (PNG della trama${serves})` : p.mini ? " (PNG secondario)" : "";
    return [
      `- ${p.nome}${tag}: vuole ${(a?.obiettivo || p.vuole || "(da decidere)").replace(/[.\s]+$/, "")}.`,
      a?.carattere && !o.short ? ` Carattere: ${a.carattere}` : "",
      a?.crede && !o.short ? ` Crede: ${a.crede}` : "",
      a?.dove && !mine ? ` Dov'è: ${a.dove.replace(/[.\s]+$/, "")}.` : "",
      step ? ` ADESSO: ${step.passo}${step.come ? ` (${step.come})` : ""}${mine ? "" : `${step.entro ? `, finisce ${say(step.entro)}` : ""}${step.traccia ? `; traccia che lascia: ${step.traccia}` : ""}`}.${beat ? ` È LA TAPPA [${beat.id}]: succede davanti ai PG quando la chiama <copione>, non prima e non fuori scena.` : ""}` : p.prossimo ? ` Prossimo passo: ${p.prossimo}.` : "",
      later.length && !o.short ? ` Poi: ${later.map((x) => `${x.passo}${!mine && x.entro ? ` (entro ${say(x.entro)})` : ""}`).join(" → ")}.` : "",
      a?.se_va_male ? ` Se va male: ${a.se_va_male}` : "",
      a?.contrasto ? ` ${mine ? "Contro i PG" : "Verso i PG"}: ${a.contrasto}` : "",
      p.mini?.carattere && !o.short ? ` Carattere: ${p.mini.carattere}` : "",
      p.mini?.reazione ? ` Con i PG: ${p.mini.reazione}` : "",
      a?.limite ? ` Non farà mai: ${a.limite}` : "",
      p.blocco ? ` BLOCCATO: ${p.blocco}: cambia strada.` : "",
      p.fatto.length ? ` Ha già fatto: ${p.fatto.join("; ")}.` : "",
      mine && !o.short && turn - p.turno >= 3 ? ` FERMO DA ${turn - p.turno} TURNI: adesso tocca a lui.` : "",
    ].join("");
  };
  const mine = party.map((name) => {
    const p = plans.find((x) => samePerson(x.nome, name));
    return p ? line(p, true) : `- ${name} (PNG del party): non ha ancora uno scopo suo. Daglielo ora, dalla sua scheda e da ciò che è successo in gioco.`;
  });
  const near = (p: NpcPlan) => (o.present ?? []).some((n) => samePerson(n, p.nome));
  const others = plans.filter((x) => !party.some((n) => samePerson(x.nome, n)) && (x.agenda ? !o.short || near(x) : turn - x.turno < lasts(x) && (near(x) || (!o.short && (o.named ?? []).some((n) => samePerson(n, x.nome))))))
    .sort((a, b) => Number(near(b)) - Number(near(a)) || Number(!!b.agenda) - Number(!!a.agenda) || b.turno - a.turno).slice(0, o.short ? 4 : 10).map((p) => line(p, false));
  return [...mine, ...others].join("\n");
}

/** How the characters on stage talk and behave, for the narrator: never their aims, which show in what they do. */
export const renderCharacters = (world: Record<string, unknown>, names: string[]) =>
  plansOf(world).flatMap(([, p]) => { const voice = p.agenda?.carattere || p.mini?.carattere; return voice && names.some((n) => samePerson(n, p.nome)) ? [`- ${p.nome}: ${voice}`] : []; }).join("\n");

/**
 * The world keys to write after a turn: null = forgotten. `now`: the time of the story after the turn; a plot
 * character out of the scene (`present`) has ended by then the steps whose time is over, planner or not.
 */
export function nextNpcPlans(world: Record<string, unknown>, plan: Acts, outcomes: CheckOutcomes, party: string[], turn: number, o: { now?: string; present?: string[]; called?: (said: string) => string; weave?: Weave; stage?: { nome: string; thread?: string }[] } = {}): Record<string, NpcPlan | null> {
  // Whoever is meant, by the name their agenda is under.
  const called = o.called ?? ((said: string) => said);
  const out: Record<string, NpcPlan | null> = {};
  const known = plansOf(world);
  /** Of the steps ahead, the one this deed is, when it is not the one under way: those before it are behind. Never past a beat. */
  const jumpTo = (p: NpcPlan, fa: string) => {
    if (p.tipo !== "trama" || !p.agenda) return 0;
    const left = p.agenda.piano.filter((x) => !x.fatto);
    for (let i = 0; i < left.length; i++) {
      if (sameDeed(left[i]!.passo, fa, i ? 0.6 : 0.3)) return i;
      const b = o.weave ? beatOf(left[i]!, p.agenda.filone, o.weave) : null;
      if (b && !b.done) return 0;
    }
    return 0;
  };
  const done = (p: NpcPlan): NpcPlan => {
    const i = p.agenda?.piano.findIndex((x) => !x.fatto) ?? -1;
    return i < 0 ? p : { ...p, agenda: { ...p.agenda!, piano: p.agenda!.piano.map((x, k) => (k === i ? { ...x, fatto: true } : x)) } };
  };
  /**
   * A plot character's step is over when what it does is that step, not because the plan says so (1/1/2027: four steps of
   * a brigadier "done" in four turns in which he went on writing the same telegram). Off stage, never a beat. Once its
   * hour has come the plan's word is enough, unless it is a beat: the same thing may be said in other words.
   */
  const finished = (p: NpcPlan, fa: string, away: boolean) => {
    const step = stepNow(p);
    const due = !!step?.entro && !!o.now && step.entro <= o.now;
    return p.tipo !== "trama" || !step || (due && !beatNow(p, o.weave)) || ((coverage(step.passo, told([fa])) >= 0.3 || sameDeed(step.passo, fa, 0.3)) && !(away && beatNow(p, o.weave)));
  };
  const act = (chi: string, x: { vuole?: string; fa: string; prossimo?: string; compiuto: boolean; blocco?: string; failed?: boolean; away?: boolean }) => {
    const name = party.find((n) => n === chi) ?? party.find((n) => samePerson(n, chi)) ?? chi;
    const [key, saved] = agendaOf(known, name) ?? [npcPlanKey(name), null];
    const old = out[key] ?? saved;
    const { blocco: _old, ...rest } = old ?? ({} as NpcPlan);
    const next: NpcPlan = {
      ...rest, nome: old?.nome ?? name, vuole: x.vuole || old?.vuole || "", prossimo: x.prossimo ?? old?.prossimo ?? "",
      fatto: x.fa && coverage(x.fa, told(old?.fatto.slice(-1) ?? [])) < 0.85 ? [...(old?.fatto ?? []), `${x.fa}${x.failed ? " (non riuscito)" : ""}`].slice(-3) : old?.fatto ?? [], turno: turn,
      ...(x.blocco ? { blocco: x.blocco } : {}),
    };
    let at = next;
    if (x.compiuto && !x.failed && !x.blocco) {
      for (let n = jumpTo(next, x.fa); n > 0; n--) at = done(at);
      if (finished(at, x.fa, !!x.away)) at = done(at);
    }
    out[key] = at;
  };
  for (const i of plan.iniziative) act(called(i.chi), { vuole: i.vuole, fa: i.fa, prossimo: i.prossimo_passo, compiuto: i.passo_compiuto, failed: !!i.prova && outcomes[i.prova] === false });
  for (const f of plan.fuori_scena) if (!party.some((n) => samePerson(n, f.chi))) act(called(f.chi), { fa: f.fa, compiuto: f.passo_compiuto, blocco: f.bloccato, away: true });
  // Someone met now, invented by the Master or not prepared: what they want stays with them from here on.
  for (const n of plan.png.map((x) => ({ ...x, nome: called(x.nome) }))) {
    if (!n.obiettivo || party.some((x) => samePerson(x, n.nome))) continue;
    const found = [...Object.entries(out), ...known].find(([, v]) => v && samePerson(v.nome, n.nome)) as [string, NpcPlan] | undefined;
    if (found?.[1].agenda || found?.[1].mini) continue;
    const [key, old] = found ?? [npcPlanKey(n.nome), null];
    out[key] = { nome: n.nome, prossimo: "", fatto: [], ...old, vuole: old?.vuole || n.obiettivo, turno: turn, mini: { carattere: n.tono, reazione: n.reazione } };
  }
  for (const [key, v] of known) {
    const mine = party.some((n) => samePerson(v.nome, n));
    if (!v.agenda && !(key in out) && turn - v.turno >= lasts(v) && !mine) out[key] = null;
    const p = out[key] === undefined ? v : out[key];
    if (!o.now || mine || !p || p.blocco || (o.present ?? []).some((n) => samePerson(n, v.nome))) continue;
    for (let q = p, step = stepNow(q); step?.entro && step.entro <= o.now && !beatNow(q, o.weave); step = stepNow(q)) {
      q = done({ ...q, turno: turn, fatto: [...q.fatto, `${step.passo}${step.traccia ? ` (traccia: ${step.traccia})` : ""}`].slice(-3) });
      out[key] = q;
    }
  }
  // One story: who is on stage for a thread has its agenda there too, and a beat that has happened takes along the steps
  // that led to it.
  if (o.weave?.threads.length) for (const key of new Set([...known.map(([k]) => k), ...Object.keys(out)])) {
    let p = out[key] === undefined ? known.find(([k]) => k === key)?.[1] : out[key];
    if (!p?.agenda || p.tipo !== "trama") continue;
    const now = o.stage?.find((x) => x.thread && samePerson(x.nome, p!.nome))?.thread;
    if (now && now !== p.agenda.filone) p = out[key] = { ...p, agenda: { ...p.agenda, filone: now, piano: p.agenda.piano.map((x) => ({ ...x, tappa: "" })) } };
    const { agenda } = p, last = agenda!.piano.reduce((n, x, i) => (beatOf(x, agenda!.filone, o.weave!)?.done ? i : n), -1);
    if (agenda!.piano.slice(0, last + 1).some((x) => !x.fatto)) out[key] = { ...p, agenda: { ...agenda!, piano: agenda!.piano.map((x, i) => (i <= last ? { ...x, fatto: true } : x)) } };
  }
  return out;
}

/** The agendas as the admin's pages show them. */
export const agendasView = (world: Record<string, unknown>, say: (time: string) => string = sayTime) =>
  plansOf(world).flatMap(([, p]) => (p.agenda ? [{
    name: p.nome, party: p.tipo === "party", thread: p.agenda.filone, wants: p.agenda.obiettivo, believes: p.agenda.crede, where: p.agenda.dove, limit: p.agenda.limite, blocked: p.blocco ?? "", did: p.fatto,
    steps: p.agenda.piano.map((x) => ({ what: x.passo, by: x.entro ? say(x.entro) : "", trace: x.traccia, beat: x.tappa, done: x.fatto })),
  }] : []));

// ======================= the agendas =======================

/**
 * Which agendas to write again now. `withPlot`: there are a scenario and a clock. `tried`: the last turn of an attempt, so a
 * failure does not pay at every turn. `stale`: the threads have beats these agendas were written without.
 */
export function agendasDue(world: Record<string, unknown>, party: string[], turn: number, withPlot: boolean, tried: Partial<Record<AgendaKind, number>> = {}, stale = false): AgendaKind[] {
  const plans = plansOf(world).map(([, v]) => v);
  const over = (p: NpcPlan) => !!p.blocco || !stepNow(p);
  const need = (list: NpcPlan[], missing: boolean) => missing || list.some(over) || list.some((p) => turn - (p.agenda?.turno ?? 0) >= AGENDA.every);
  const mine = plans.filter((p) => p.agenda && party.some((n) => samePerson(n, p.nome)));
  const plot = plans.filter((p) => p.agenda && !party.some((n) => samePerson(n, p.nome)));
  const rested = (k: AgendaKind) => tried[k] === undefined || turn < tried[k]! || turn - tried[k]! >= AGENDA.retry;
  return [
    ...(party.length && need(mine, mine.length < party.length) && rested("party") ? ["party" as const] : []),
    ...(withPlot && need(plot, !plot.length || stale) && rested("trama") ? ["trama" as const] : []),
  ];
}

/** The model's agendas as world keys: known people keep what they did; a plot character left out leaves the stage. */
export function agendasToWorld(raw: unknown, kind: AgendaKind, world: Record<string, unknown>, party: string[], turn: number, now = "", called: (said: string) => string = (said) => said, weave: Weave = { threads: [], w: {} }): Record<string, NpcPlan | null> {
  const list = some(AgendaSchema, kind === "party" ? party.length : AGENDA.maxPlot).parse((raw as { agende?: unknown } | null)?.agende);
  const known = plansOf(world);
  const out: Record<string, NpcPlan | null> = {};
  for (const { nome: said, ...a } of list) {
    const nome = called(said);
    a.filone = kind === "trama" ? agendaThread(a.filone, weave.threads) : "";
    // What has already happened in the story is nobody's next step.
    if (a.filone) a.piano = a.piano.filter((x) => x.fatto || !beatOf(x, a.filone, weave)?.done);
    const mine = party.find((n) => n === nome) ?? party.find((n) => samePerson(n, nome));
    if ((kind === "party") !== !!mine || !a.piano.some((x) => !x.fatto)) continue;
    const name = mine ?? nome;
    const [key, old] = agendaOf(known, name) ?? [npcPlanKey(name), null];
    // Every plot step has its hour, each after the one before.
    let from = now;
    if (kind === "trama" && now) for (const x of a.piano) if (!x.fatto) { const at = sameAge(x.entro, now); from = x.entro = at > from ? at : addMinutes(from, 60); }
    out[key] = { nome: old?.nome ?? name, vuole: a.obiettivo, prossimo: "", fatto: old?.fatto ?? [], turno: old?.turno ?? turn, tipo: kind, agenda: { ...a, turno: turn } };
  }
  // The minor ones, in the same answer: they keep what they did.
  if (kind === "trama") for (const m of some(MiniSchema, AGENDA.maxMinor).parse((raw as { secondari?: unknown } | null)?.secondari).map((x) => ({ ...x, nome: called(x.nome) }))) {
    const [key, old] = agendaOf(known, m.nome) ?? [npcPlanKey(m.nome), null];
    if (party.some((n) => samePerson(n, m.nome)) || Object.values(out).some((v) => v && samePerson(v.nome, m.nome))) continue;
    out[key] = { nome: old?.nome ?? m.nome, vuole: m.vuole, prossimo: old?.prossimo ?? "", fatto: old?.fatto ?? [], turno: turn, mini: { carattere: m.carattere, reazione: m.reazione } };
  }
  if (kind === "trama" && Object.values(out).some((v) => v?.agenda)) for (const [key, v] of known) if (v.agenda && v.tipo === "trama" && !(key in out)) out[key] = null;
  return out;
}

/**
 * Why nobody but the players would be doing anything in this turn; null = fine. `here`: party NPCs with the one who
 * acts; when there are some, one of them must act, not only the people they meet. A turn that waits for a player's roll may leave the initiative for after it.
 */
export function nobodyActs(plan: TurnPlan, here: string[], done: Told, past: Told): string | null {
  if (plan.valutazione.esito === "rifiuta" || plan.cambio_scena.serve || plan.richieste_tiro.length || plan.reazioni.length) return null;
  if (!here.length && !plan.png.length) return null;
  const good = plan.iniziative.filter((i) => !isIdle(i.fa) && (i.cosa_cambia || i.prova) && coverage(i.fa, done) < 0.7 && !(i.cosa_cambia && coverage(i.cosa_cambia, past) >= 0.6));
  if (here.length ? good.some((i) => here.some((n) => samePerson(n, i.chi))) : good.length) return null;
  if (good.length) return `in "iniziative" agisce solo ${good.map((i) => i.chi).join(", ")}: anche almeno uno tra ${here.join(", ")} porta avanti il passo della sua agenda in <piani_png> con un'azione concreta e nuova`;
  const who = here.length ? here.join(", ") : plan.png.map((n) => n.nome).join(", ");
  return plan.iniziative.length
    ? `in "iniziative" ${plan.iniziative.map((i) => `${i.chi} («${i.fa}»)`).join(", ")} non fa niente di utile o rifà una cosa già fatta: guardare, aspettare e commentare non bastano. Almeno uno tra ${who} fa un'azione concreta e nuova che cambia la scena, per aiutare i PG, ostacolarli o per uno scopo suo`
    : `"iniziative" è vuoto: almeno uno tra ${who} fa di testa sua un'azione concreta e nuova che cambia la scena, per aiutare i PG, ostacolarli o per uno scopo suo`;
}

/** The initiatives as the narrator reads them, each with the branch that happened. */
export function initiativeLines(plan: TurnPlan, outcomes: CheckOutcomes): string[] {
  const HOW = { aiuta: "per aiutare i PG", ostacola: "contro i PG, senza dirlo se non si vede", per_se: "per uno scopo suo" } as const;
  return plan.iniziative.map((i) => {
    const failed = !!i.prova && outcomes[i.prova] === false;
    return `  · ${i.chi} (${HOW[i.ruolo]}): ${i.fa}. ${failed ? `NON RIESCE: ${i.se_fallisce || "ottiene il contrario di ciò che voleva"}` : `Cosa cambia: ${i.cosa_cambia || "la situazione si sposta"}`}`;
  });
}

// ======================= the invitation at the end =======================

export const stems = (s: string) => new Set((plain(s).match(/[a-z]{4,}/g) ?? []).map((w) => w.slice(0, 5)));

/** Sheets often have the name in capitals. */
const calmCase = (n: string) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : n);

/** "Che cosa fa Ada?", "Che cosa fate?": always safe. */
export const plainInvite = (players: string[]) => (players.length === 1 ? `Che cosa fa ${calmCase(players[0]!)}?` : "Che cosa fate?");

/** The text says something of a secret that `known` does not. */
export function leaks(text: string, secrets: string[], known: string): boolean {
  const seen = stems(known);
  const words = stems(text);
  return secrets.some((s) => {
    const hidden = [...stems(s)].filter((w) => !seen.has(w));
    return hidden.length > 0 && hidden.filter((w) => words.has(w)).length >= Math.min(2, hidden.length);
  });
}

/** The planner's invitation, or a plain one when it would give away something the players do not know. */
export function safeInvite(invite: string, secrets: string[], known: string, players: string[]): string {
  let text = invite.replace(/^[(\s]+|[)\s]+$/g, "");
  // Cut by the limit: only its whole sentences.
  if (text.endsWith("…")) text = /^[\s\S]*[.!?]["»”']?(?=\s)/.exec(text)?.[0] ?? "";
  if (!text) return "";
  if (leaks(text, secrets, known)) return plainInvite(players);
  return /\?["»”')\s]*$/.test(text) ? text : `${text.replace(/[.…\s]+$/, "")}. ${plainInvite(players)}`;
}

/** The word is already back to the players: the text ends with a question. */
export const invites = (text: string) => /\?["»”')\s]*$/.test(text.trim());

/** The answer, ended with an invitation when the Master did not. */
export function withInvite(text: string, players: string[], proposal = ""): string {
  // The plain one: the planner's was written before the dice and may contradict what has just been told. The Master's
  // proposal to go on is never lost.
  return !text.trim() || invites(text) ? text : `${text.trimEnd()}\n\n${proposal.includes("?") ? proposal : plainInvite(players)}`;
}
