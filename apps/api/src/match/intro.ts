import { z } from "zod";

import { askJson, type Llm } from "../games/pokerole/calls";
import { sha256Hex } from "../auth";
import { block, render, type Block } from "../context/budget";
import { LlmError } from "../llm/client";
import { INTRO_BACK, INTRO_CHECK_V1, INTRO_EYES, INTRO_READ_V1, INTRO_SHEET_V1, INTRO_V2, type Prompt } from "../prompts/index";
import { stems } from "./npcs";

/**
 * The talk before playing (Riccardo, 26/12/2026: "quando si seleziona un personaggio … si deve aprire una piccola finestra
 * di dialogo … in cui il master introduce al giocatore senza spoiler il contesto della storia e decide con lui che posizione
 * di partenza ha"). The same for every game: the match says what the Master reads (`IntroHost.sources`), here is the talk.
 *
 * No spoilers ("è molto importante"): who talks with the player has never read the scenario, so it has nothing to let slip.
 *   1. sheet: from the whole scenario, what anyone living there would tell a stranger; two readers clean it. Once a match.
 *   2. talk: the sheet, the character, the dialogue.
 *   3. check: the whole scenario again, on every answer: guessed secrets, starts that do not hold. Who talks is told which
 *      sentences to drop, never why. The check also writes how the start weaves into the plot, for the Master alone.
 * The scenario comes first in 1 and 3 and never changes, so the provider keeps it from one call to the next.
 */
export const INTRO = {
  /** Messages a player can write in one talk: then what was agreed is confirmed, or the Master decides. */
  most: 12, length: 600, out: 2_500, check: 8_000, sheet: 16_000,
  /** Answers written before the spoiling sentences are cut out: each is read again by the check. */
  tries: 3,
} as const;
/** When nothing else could be said. */
const PLAIN = "Questo lo scoprirai giocando. Dimmi del tuo personaggio: che cosa lo porta da queste parti, e da dove vorresti farlo cominciare?";
const PLAIN_START = "Questo lo scoprirai giocando. Intanto ti propongo questo inizio: dimmi se va bene, o che cosa cambieresti.";
/** An empty or unreadable answer is asked for once more, with twice the room to think; a refusal by the provider is not. */
const refused = (err: unknown) => err instanceof LlmError && (err.code === "provider_error" || err.code === "network");
const again = <T>(f: (room: number) => Promise<T>) => f(1).catch((err) => {
  if (refused(err)) throw err;
  return f(2);
});
/** From this message on the Master puts the start in writing. */
const CLOSE_AT = 3;

const Text = (max: number) => z.string().trim().transform((s) => s.slice(0, max));
const Start = z.object({
  luogo: Text(160), situazione: Text(700), legame: Text(400).default(""), sa: z.array(Text(240)).default([]).transform((a) => a.slice(0, 4)),
  /** For the Master alone: how to weave the character into what the player does not know. */
  trama: Text(700).default(""),
});
export const IntroSchema = z.object({
  risposta: z.string().trim().min(20).transform((s) => s.slice(0, 2_400)),
  proposte: z.array(Text(120)).default([]).transform((a) => a.filter(Boolean).slice(0, 3)),
  inizio: Start.nullable().default(null),
});
export type Start = z.infer<typeof Start>;
type Answer = z.infer<typeof IntroSchema>;
/** A verdict on every line: the reader has to say where each thing comes from. */
const CheckSchema = z.object({ righe: z.array(z.object({ riga: z.coerce.number().int(), esito: z.string().trim().toLowerCase() })).min(1), trama: Text(700).default("") });
const named = (most: number, length: number) => z.array(z.object({ nome: Text(120), pubblico: Text(length).default(""), nascosto: Text(400).nullish().transform((x) => x ?? "") })).default([]).transform((a) => a.slice(0, most));
/** What the model writes for "there is nothing to hide". */
const NOTHING = /^(|["'«»\s.-]*|(niente|nulla|nessuno|nessun segreto|no)\.?)$/i;
export const SheetSchema = z.object({
  segreti: z.array(Text(300)).default([]).transform((a) => a.slice(0, 30)),
  contesto: z.string().trim().min(20).transform((s) => s.slice(0, 2_000)), luoghi: named(7, 260), persone: named(8, 100),
  ingressi: z.array(Text(400)).default([]).transform((a) => a.slice(0, 8)), limiti: z.array(Text(300)).default([]).transform((a) => a.slice(0, 5)), adesso: Text(700).nullish().transform((x) => x ?? ""),
});
type Status = "thinking" | "waiting" | "failed" | "done" | "skipped";
interface Line { who: "master" | "player"; text: string }
type Row = { who: string; key_hash: string; status: Status; lines_json: string; choices_json: string; offer_json: string | null; start_json: string | null; error: string | null; used_turn: number | null };

export interface Sources {
  /** The scenario, whole, and the story so far when it has begun: never for who talks with the player. */
  scenario: Block[];
  /** What the others have agreed: for the check alone. */
  starts: Block;
  /** The character and who else plays: who talks reads this and the public sheet. */
  about: Block[];
  /** Begun: the sheet is this character's own, on where the group is now. */
  begun: boolean;
  /** What the player can read already: it is no spoiler. */
  known: string;
}
export interface IntroHost {
  sql: SqlStorage;
  tx: <T>(f: () => T) => T;
  llm: Llm;
  /** The public sheet, kept for the match. */
  keep: { get(): string | null; put(v: string): void };
  enqueue(kind: string, payload: Record<string, unknown>): void;
  /** Whether this character's start is still to be decided. */
  open(who: string): boolean;
  /** `small`: a provider refused the long prompt. */
  sources(who: string, small: boolean): Promise<Sources>;
  /** The talk is over: with a start, or without. */
  settled(who: string): void;
}
export type IntroAct = { do: "open" } | { do: "say"; text: string } | { do: "accept" } | { do: "skip" } | { do: "retry" };

const now = () => new Date().toISOString();
const bad = (text: string) => new Error(`bad_request: ${text}`);

/** The sentences that give away one of the secrets: most of its words, which the player has never read. */
export function givenAway(text: string, secrets: string[], known: string): string[] {
  const seen = stems(known);
  const hidden = secrets.map((s) => [...stems(s)].filter((w) => !seen.has(w))).filter((s) => s.length > 1);
  return text.split(/(?<=[.!?…])\s+/).filter((sentence) => {
    const words = stems(sentence);
    return hidden.some((s) => s.filter((w) => words.has(w)).length >= Math.max(2, Math.ceil(s.length * 0.6)));
  });
}

/** The sheet as its readers see it, a line for each thing said. */
interface Told { head: string; text: string }
const TITLES = new Set(["dottor", "dottore", "dottoressa", "dott", "signor", "signora", "sorella", "fratello", "padre", "madre", "capitano", "maestro", "maestra", "professor", "professore", "reverendo", "della", "dello", "degli", "delle"]);
const LAST_WORDS = "Nient'altro: il resto si scopre giocando.";
export function sheetLines(v: z.infer<typeof SheetSchema>): Told[] {
  const all = (head: string, a: string[]) => a.filter(Boolean).map((text) => ({ head, text }));
  const named = (head: string, a: { nome: string; pubblico: string }[]) => all(head, a.filter((x) => x.nome).map((x) => (x.pubblico ? `${x.nome}: ${x.pubblico}` : x.nome)));
  // Who has something to hide is not on the sheet, and no line names them.
  const hiding = v.persone.filter((x) => !NOTHING.test(x.nascosto)).flatMap((x) => x.nome.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !TITLES.has(w));
  const free = (l: Told) => !(l.text.toLowerCase().match(/\p{L}+/gu) ?? []).some((w) => hiding.includes(w));
  return [...all("Contesto", sentences(v.contesto)), ...named("Luoghi", v.luoghi), ...named("Persone", v.persone), ...all("Ingressi", v.ingressi), ...all("Limiti", v.limiti), ...all("Adesso", sentences(v.adesso))].filter(free);
}
const sheetText = (lines: Told[]) => [...new Set(lines.map((l) => l.head))].map((h) => `${h}:\n${lines.filter((l) => l.head === h).map((l) => `- ${l.text}`).join("\n")}`).join("\n");

/** Sentence by sentence, as the check reads it: each piece knows where it comes from. */
interface Piece { where: "risposta" | "proposte" | "inizio"; text: string }
const sentences = (t: string) => t.split(/\n+|(?<=[.!?…][»”"]?)(?<!\b(?:Dr|Dott|Mr|Mrs|Sig|Prof|Rev|St)\.)\s+(?=\S)/).map((x) => x.trim()).filter(Boolean);
export function pieces(v: Answer): Piece[] {
  return [
    ...sentences(v.risposta).map((text) => ({ where: "risposta" as const, text })), ...v.proposte.map((text) => ({ where: "proposte" as const, text })),
    ...(v.inizio ? [v.inizio.luogo, ...sentences(v.inizio.situazione), ...sentences(v.inizio.legame), ...v.inizio.sa].filter(Boolean).map((text) => ({ where: "inizio" as const, text })) : []),
  ];
}
/** Without those sentences. A start with nothing left of its place or its situation is no start. */
export function without(v: Answer, spoilt: Piece[]): Answer {
  const of = (where: Piece["where"]) => spoilt.filter((p) => p.where === where).map((p) => p.text);
  const cut = (t: string, out: string[]) => out.reduce((x, l) => x.replace(l, ""), t).replace(/[ \t]{2,}/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  const bad = of("inizio");
  const s = v.inizio && { ...v.inizio, luogo: cut(v.inizio.luogo, bad), situazione: cut(v.inizio.situazione, bad), legame: cut(v.inizio.legame, bad), sa: v.inizio.sa.filter((x) => !bad.includes(x)) };
  return { ...v, risposta: cut(v.risposta, of("risposta")), proposte: v.proposte.filter((p) => !of("proposte").includes(p)), inizio: s?.luogo && s.situazione ? s : null };
}

/** A reply with holes in it says that something was there: only the first message, long, can lose a sentence. */
export function afterCut(v: Answer, clean: Answer, first: boolean): string {
  if (clean.risposta === v.risposta || (first && clean.risposta.length > 80)) return clean.risposta;
  return clean.inizio ? PLAIN_START : PLAIN;
}

/** The start as the players may know it, or with what only the Master knows. */
export const startText = (s: Start, secret: boolean) => [
  `${s.luogo}. ${s.situazione}`, s.legame && `Legame: ${s.legame}`, s.sa.length ? `Sa già: ${s.sa.join("; ")}` : "",
  secret && s.trama ? `Solo per te, come intrecciarlo alla trama: ${s.trama}` : "",
].filter(Boolean).join(" ");

export class Intro {
  constructor(private h: IntroHost) {}

  private row(who: string): Row | undefined {
    return this.h.sql.exec<Row>("SELECT * FROM intros WHERE who = ?", who).toArray()[0];
  }
  private put(who: string, v: Partial<Omit<Row, "who">>) {
    const keys = Object.keys(v) as (keyof typeof v)[];
    this.h.sql.exec(`UPDATE intros SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE who = ?`, ...keys.map((k) => v[k] as SqlStorageValue), now(), who);
  }
  private think(who: string) {
    this.put(who, { status: "thinking", error: null });
    this.h.enqueue("intro", { who });
  }

  view(who: string, key: string) {
    const r = this.row(who);
    const mine = r?.key_hash === key ? r : undefined;
    const lines = mine ? (JSON.parse(mine.lines_json) as Line[]) : [];
    const shown = (json: string | null | undefined) => {
      if (!json) return null;
      const { trama: _secret, ...s } = JSON.parse(json) as Start;
      return s;
    };
    return {
      who, open: this.h.open(who), status: mine?.status ?? null, lines, choices: mine ? (JSON.parse(mine.choices_json) as string[]) : [],
      offer: shown(mine?.offer_json), start: shown(mine?.start_json), error: mine?.error ?? null, left: INTRO.most - lines.filter((l) => l.who === "player").length,
    };
  }
  /** Who is still talking with the Master, for who is about to begin. */
  talking(): string[] {
    return this.h.sql.exec<{ who: string }>("SELECT who FROM intros WHERE status IN ('thinking','waiting','failed')").toArray().map((r) => r.who);
  }

  act(who: string, key: string, a: IntroAct) {
    if (!this.h.open(who)) throw new Error("stale: la storia è già andata avanti: il punto di partenza non si cambia più");
    this.h.tx(() => {
      let r = this.row(who);
      if (r && r.key_hash !== key) {
        this.forget(who);
        r = undefined;
      }
      if (a.do === "open") {
        if (r) return;
        this.h.sql.exec("INSERT INTO intros (who, key_hash, status, created_at, updated_at) VALUES (?, ?, 'thinking', ?, ?)", who, key, now(), now());
        this.h.enqueue("intro", { who });
        return;
      }
      if (!r) throw bad("prima apri il dialogo con il Master");
      if (r.status === "thinking" && a.do !== "skip") throw new Error("stale: il Master sta ancora rispondendo");
      if (a.do === "retry") {
        if (r.status === "failed") this.think(who);
        return;
      }
      if (a.do === "say") {
        const lines = JSON.parse(r.lines_json) as Line[];
        if (lines.filter((l) => l.who === "player").length >= INTRO.most) throw bad("il dialogo è finito: conferma l'inizio proposto, o lascia decidere al Master");
        this.put(who, { lines_json: JSON.stringify([...lines, { who: "player", text: a.text }]), choices_json: "[]" });
        this.think(who);
        return;
      }
      if (a.do === "accept") {
        if (!r.offer_json) throw bad("il Master non ha ancora proposto un inizio");
        this.put(who, { status: "done", start_json: r.offer_json, choices_json: "[]", error: null });
      } else this.put(who, { status: "skipped", start_json: null, offer_json: null, choices_json: "[]", error: null });
      this.h.settled(who);
    });
  }

  forget(who: string | null) {
    if (who === null) this.h.sql.exec("DELETE FROM intros");
    else this.h.sql.exec("DELETE FROM intros WHERE who = ?", who);
  }

  /** What was agreed for a character, or null. */
  start(who: string): Start | null {
    const r = this.row(who);
    return r?.status === "done" && r.start_json ? (JSON.parse(r.start_json) as Start) : null;
  }
  /** Those among `ids` whose start the story has not told yet; `turn` is the one about to tell it. */
  arriving(ids: string[], turn: number): { who: string; start: Start }[] {
    return ids.flatMap((id) => {
      const start = this.start(id);
      if (!start || !this.untold(id, turn)) return [];
      this.put(id, { used_turn: turn });
      return [{ who: id, start }];
    });
  }
  /** A turn that failed or was taken back has told nothing. */
  untold(who: string, turn = 0): boolean {
    const used = this.row(who)?.used_turn ?? null;
    return used === null || used === turn || !this.h.sql.exec("SELECT 1 FROM turns WHERE id = ? AND status = 'done'", used).toArray().length;
  }

  /** Two of them, each with their own eye. */
  private readers = (role: string, p: Prompt, base: Block[], lines: string[]) => Promise.all(INTRO_EYES.map((eye) => this.read(role, p, eye, base, lines)));
  /** Someone who has read the scenario goes through `lines`. If they cannot answer nothing is shown. */
  private async read(role: string, p: Prompt, eye: string, base: Block[], lines: string[]) {
    const v = await again((room) => askJson(this.h.llm, null, role, { version: p.version, text: INTRO_BACK }, render([
      ...base, block("istruzioni", `${p.text}\n\n${eye}`), block("da_controllare", lines.map((l, k) => `${k + 1}. ${l}`).join("\n")),
    ]), CheckSchema, { maxTokens: INTRO.check * room, temperature: 0.2, reasoning: "low" }));
    // A line nobody has vouched for does not pass.
    const ok = new Set(v.righe.filter((x) => x.esito === "ok").map((x) => x.riga - 1));
    for (const x of v.righe) if (x.esito !== "ok") ok.delete(x.riga - 1);
    return { bad: lines.map((_, k) => k).filter((k) => !ok.has(k)), trama: v.trama };
  }

  private making = new Map<string, Promise<{ text: string; secrets: string[] }>>();
  /** What can be told of the story, written once for the whole table and cleaned by two readers. */
  private async sheet(who: string, s: Sources): Promise<{ text: string; secrets: string[] }> {
    // Once the story goes on it changes at every turn: one sheet for each who comes in.
    const key = s.begun ? `dopo:${who}` : await sha256Hex(`${INTRO_SHEET_V1.version}\n${render(s.scenario)}`);
    const kept = JSON.parse(this.h.keep.get() || "null") as { key: string; text: string; secrets: string[] } | null;
    if (kept?.key === key) return kept;
    const write = async () => {
      const v = await again((room) => askJson(this.h.llm, null, "intro_sheet", { version: INTRO_SHEET_V1.version, text: INTRO_BACK }, render([...s.scenario, block("istruzioni", INTRO_SHEET_V1.text)]), SheetSchema, { maxTokens: INTRO.sheet * room, temperature: 0.4, reasoning: "low" }));
      const all = sheetLines(v);
      const found = (await this.readers("intro_read", INTRO_READ_V1, s.scenario, all.map((l) => `[${l.head}] ${l.text}`))).flatMap((c) => c.bad);
      const left = all.filter((_, k) => !found.includes(k));
      console.warn("intro_sheet", all.length, all.length - left.length);
      return { ways: left.filter((l) => l.head === "Ingressi").length, had: v.ingressi.length, text: `${sheetText(left)}\n${LAST_WORDS}`, secrets: v.segreti };
    };
    const make = async () => {
      let made = await write();
      // The readers took away almost every way in: another sheet, and the richer of the two.
      if (made.had > 2 && made.ways < 3) {
        const other = await write();
        if (other.ways > made.ways) made = other;
      }
      const sheet = { key, text: made.text, secrets: made.secrets };
      this.h.keep.put(JSON.stringify(sheet));
      return sheet;
    };
    // Two players open their talk together: one sheet.
    const going = this.making.get(key) ?? make().finally(() => this.making.delete(key));
    this.making.set(key, going);
    return going;
  }

  /** The Master's answer. Never throws: the page offers to try again. */
  async run(who: string): Promise<void> {
    const r = this.row(who);
    if (!r || r.status !== "thinking") return;
    const lines = JSON.parse(r.lines_json) as Line[];
    const said = lines.filter((l) => l.who === "player");
    const ask = async (small: boolean) => {
      const s = await this.h.sources(who, small);
      const sheet = await this.sheet(who, s);
      const open = block("scheda_pubblica", sheet.text);
      const offer = block("inizio_proposto", r.offer_json ? startText(JSON.parse(r.offer_json) as Start, false) : "");
      const known = [sheet.text, s.known, ...lines.map((l) => l.text)].join("\n");
      const task = !lines.length ? "È il primo messaggio: presenta il contesto e proponi da dove può partire."
        : said.length >= INTRO.most ? "È l'ultimo messaggio: rispondi e compila \"inizio\" con ciò che avete deciso."
        : said.length >= CLOSE_AT ? "Rispondi all'ultimo messaggio e compila \"inizio\"." : "Rispondi all'ultimo messaggio. Se il punto di partenza è chiaro, compila \"inizio\".";
      const talk = block("dialogo", lines.map((l) => `[${l.who === "master" ? "Master" : "Giocatore"}] ${l.text}`).join("\n"));
      let v!: Answer;
      let wrong: Piece[] = [];
      let notes = "";
      for (let i = 0; i < INTRO.tries; i++) {
        v = await again(() => askJson(this.h.llm, null, "intro", INTRO_V2, render([open, ...s.about, talk, offer, block("compito", task), block("da_rifare", notes)]), IntroSchema, { maxTokens: INTRO.out, temperature: 0.7, reasoning: "low" }, (x) => {
          if (said.length >= CLOSE_AT && !x.inizio) return "manca \"inizio\": compilalo con ciò che avete deciso";
          return offer.text && !x.inizio ? "manca \"inizio\": riscrivilo, uguale o cambiato" : null;
        }));
        const all = pieces(v);
        const [facts, hints] = await this.readers("intro_check", INTRO_CHECK_V1, [...s.scenario, open, ...s.about, s.starts, talk], all.map((p) => `[${p.where}] ${p.text}`));
        const bad = new Set([...facts!.bad, ...hints!.bad]);
        all.forEach((p, k) => {
          if (givenAway(p.text, sheet.secrets, known).length) bad.add(k);
        });
        if (v.inizio) v.inizio.trama = facts!.trama || hints!.trama;
        wrong = all.filter((_, k) => bad.has(k));
        if (!wrong.length) break;
        console.warn("intro_check", who, i, wrong.length);
        // Never the reason: it would be the secret itself.
        notes = `Nella battuta che avevi scritto queste frasi non vanno d'accordo con la storia. Riscrivila intera senza dirle, né dire il contrario, né parlarne: scegli altro dalla scheda pubblica.\n${wrong.map((p) => `- ${p.text}`).join("\n")}`;
      }
      // Still there after the last try: those sentences go.
      const clean = wrong.length ? without(v, wrong) : v;
      return { text: afterCut(v, clean, !lines.length), choices: clean.proposte, start: clean.inizio };
    };
    try {
      let v;
      try {
        v = await ask(false);
      } catch (err) {
        // A provider with a smaller window refuses the long prompt: once more, with less scenario.
        if (!refused(err)) throw err;
        v = await ask(true);
      }
      this.h.tx(() => {
        // Closed meanwhile, or the character has gone.
        if (this.row(who)?.status !== "thinking") return;
        this.put(who, {
          status: "waiting", lines_json: JSON.stringify([...lines, { who: "master", text: v.text }]), choices_json: JSON.stringify(v.start ? [] : v.choices),
          ...(v.start ? { offer_json: JSON.stringify(v.start) } : {}),
        });
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      console.warn("intro", who, text);
      if (this.row(who)?.status === "thinking") this.put(who, { status: "failed", error: text.slice(0, 300) });
    }
  }
}
