/**
 * No spoilers before the dice (Riccardo, 23/12/2026: "il Master non deve mai spoilerare cose che non sono successe").
 * On turn 19 of "Genius Loci" the button of a Spot Hidden said what the roll was meant to find, and the narration
 * had already told it. The prompts forbid it; here the server checks what the model wrote.
 */
import type { TurnPlan } from "./planner";
import { ownerOf } from "./ladder";

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Rough stems (first 5 letters of words of 4 or more), enough to match "manca" with "mancante". */
const stems = (s: string) => new Set((plain(s).match(/[a-z]{4,}/g) ?? []).map((w) => w.slice(0, 5)));

/** Words that say nothing about what is there to find. */
const NEUTRAL = stems("qualcosa qualcuno qualche altro altra meglio bene dettagli dettaglio indizi indizio tracce particolare strano insolito davvero mente mentendo sincero sincera verità nasconde nascosto dice dicendo della dello delle degli dalla dallo dalle dagli nella nello nelle negli sulla sullo sulle sugli alla allo alle agli questo questa quello quella cosa come dove quando perché intorno attorno senza prima dopo sono essere stato stata");

/** Rolls that find something out: here the purpose can give away the finding. */
const DISCOVERY = /^\s*(?:per\s+|a\s+)?(notare|vedere|scorgere|trovare|scoprire|capire|comprendere|sentire|udire|ascoltare|riconoscere|identificare|individuare|ricordar(?:e|si)|sapere|intuire|percepire|distinguere|osservare|leggere|accorgersi|rendersi conto|dedurre|cogliere|avvertire)(?![a-zà-ù])/i;
const GENERIC: Record<string, string> = {
  notare: "per notare qualcosa", vedere: "per vedere qualcosa", scorgere: "per notare qualcosa", trovare: "per trovare qualcosa",
  sentire: "per sentire qualcosa", udire: "per sentire qualcosa", ascoltare: "per sentire qualcosa",
  riconoscere: "per riconoscere qualcosa", ricordare: "per ricordare qualcosa", ricordarsi: "per ricordare qualcosa",
};

/** What the roll is for, without what comes of it ("per aprire la porta, altrimenti lo sentono"): that is known after the dice. */
export const onlyTry = (purpose: string): string =>
  purpose.replace(/[\s,;:.(–-]*(?<![\p{L}])(?:altrimenti|sennò|se no|pena|rischiando|a rischio di|col rischio|con il rischio)(?!\p{L}).*$/isu, "")
    // "per capire se riesce a camminare" is a purpose; ", se fallisce cade" is not.
    .replace(/(?:\s*[,;:.(–-]\s*|\s+ma\s+)se (?:non )?(?:ci )?(?:fallisc|riesc|va (?:male|bene|storto)).*$/isu, "").trim();

/**
 * A narration that waits for a roll never says what comes of it either way (Riccardo, 29/12/2026): "Se fallisci, il
 * custode ti sentirà." is taken out. What somebody says between quotes is theirs.
 */
export function noOdds(text: string): string {
  const out = text.replace(/(^|[.!?…»]\s+|\n)Se (?:[^.!?…«»\n,]{0,40}\s)?(?:fallir|fallisc|riesc|riuscir|va (?:male|bene|storto))[^.!?…«»\n,]*,[^.!?…«»\n]*[.!?…]+/giu, "$1")
    .replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return out || "Serve un tiro.";
}

/**
 * The purpose of a roll as the player may read it. A discovery roll never states the finding ("per notare che…"),
 * nor names anything the players have not seen yet, when `known` (their words and the visible chat) is given.
 */
export function safePurpose(whole: string, known?: string): string {
  const purpose = onlyTry(whole);
  const m = DISCOVERY.exec(purpose);
  if (!m) return purpose;
  const generic = GENERIC[m[1]!.toLowerCase()] ?? "per capire qualcosa di più";
  if (/(^|\s)che\s/i.test(purpose.slice(m[0].length))) return generic;
  if (known === undefined) return purpose;
  const seen = stems(known);
  const rest = [...stems(purpose.slice(m[0].length))];
  return rest.every((w) => seen.has(w) || NEUTRAL.has(w)) ? purpose : generic;
}

/**
 * "Everything waits for its roll": the plan says so, and every player who acted is about to roll. Then nothing is
 * told yet, whatever beats it also wrote: those that react to the play would give its outcome away.
 */
export function holdAll(plan: TurnPlan, players: string[]): boolean {
  if (!plan.attendi_tiri || !plan.richieste_tiro.length || !players.length || plan.cambio_scena.serve || plan.valutazione.esito === "rifiuta") return false;
  if (plan.mostra.length || plan.reazioni.length || plan.attacchi.length || plan.incantesimi.length || plan.cure.length || plan.effetti.length || plan.prove_png.length || plan.combattimento.azione !== "nessuna" || plan.inseguimento.azione !== "nessuna") return false;
  const waits = (p: string) => plan.giocate.some((g) => ownerOf(g.chi, players) === p) && plan.giocate.every((g) => ownerOf(g.chi, players) !== p || !!g.aspetta);
  if (!players.every((p) => plan.richieste_tiro.some((r) => ownerOf(r.chi, players) === p || /^tutt/i.test(r.chi.trim())) || waits(p))) return false;
  plan.iniziative = [];
  plan.azioni_png_party = [];
  plan.giocate = [];
  return true;
}

/**
 * Cleans the plan of a turn that still waits for rolls: safe purposes, and no beat or detail that tells what a
 * roll has yet to find ("scoperta", and the finding the model put in the purpose). Returns what was held back.
 */
export function withholdSpoilers(plan: TurnPlan, known: string): string[] {
  const held: string[] = [];
  const seen = stems(known);
  const secrets: Set<string>[] = [];
  const subjects: Set<string>[] = [];
  for (const r of plan.richieste_tiro) {
    // What success finds is a secret too, wherever the plan wrote it.
    if (!r.scoperta && r.se_riesce && r.scopo && DISCOVERY.test(r.scopo)) r.scoperta = r.se_riesce;
    const safe = r.scopo ? safePurpose(r.scopo, known) : undefined;
    const finding = [r.scoperta, safe !== r.scopo ? r.scopo : ""].filter(Boolean).join(" ");
    if (safe !== r.scopo) {
      held.push(`scopo: ${r.scopo}`);
      r.scopo = safe;
    }
    const subject = new Set([...stems(finding)].filter((w) => !NEUTRAL.has(w)));
    if (subject.size) subjects.push(subject);
    const words = new Set([...stems(finding)].filter((w) => !seen.has(w) && !NEUTRAL.has(w)));
    if (words.size) secrets.push(words);
    // Nor what was decided for either result (stakes.ts): "Chi è?", said the keeper before the Stealth was rolled.
    for (const t of [r.se_riesce, r.se_fallisce]) {
      const fresh = new Set([...stems(t ?? "")].filter((w) => !seen.has(w) && !NEUTRAL.has(w)));
      if (fresh.size) secrets.push(fresh);
    }
  }
  // A detail is easy to give up: any one about the thing to find is held back, whatever its words (on turn 19 the
  // purpose said "metà dell'orecchio le manca" and the detail "una cicatrice irregolare, come strappata").
  plan.dettagli = plan.dettagli.filter((d) => {
    const t = stems(d);
    if (!subjects.some((s) => [...s].filter((w) => t.has(w)).length >= Math.min(2, s.size))) return true;
    held.push(`dettaglio: ${d}`);
    return false;
  });
  if (!secrets.length && !subjects.length) return held;
  // Two of the finding's new words (or its only one) make a leak.
  const leaks = (text: string) => {
    const t = stems(text);
    return secrets.some((s) => [...s].filter((w) => t.has(w)).length >= Math.min(2, s.size))
      // The finding itself, told with words already seen (turn 21: the nurse answered before the Persuade was rolled).
      || subjects.some((s) => [...s].filter((w) => t.has(w)).length >= Math.max(4, s.size * 0.4));
  };
  const keep = (what: string, text: string) => {
    if (!leaks(text)) return true;
    held.push(`${what}: ${text}`);
    return false;
  };
  plan.continuita = plan.continuita.filter((d) => keep("continuità", d));
  plan.sentire = plan.sentire.filter((x) => keep("dentro", x.cosa));
  for (const x of plan.atteggiamenti) if (x.si_pone && !keep("atteggiamento", `${x.si_pone} ${x.cambia}`)) x.si_pone = x.cambia = "";
  plan.battute = plan.battute.filter((b) => keep("battuta", b.testo));
  plan.giocate = plan.giocate.filter((g) => keep("giocata", g.cosa_cambia));
  plan.azioni_png_party = plan.azioni_png_party.filter((a) => keep("PNG del party", a.cosa_fa));
  plan.iniziative = plan.iniziative.filter((a) => keep("iniziativa", `${a.fa} ${a.cosa_cambia}`));
  return held;
}
