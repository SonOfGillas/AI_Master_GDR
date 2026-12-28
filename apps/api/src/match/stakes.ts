// Why a roll is asked and why somebody is in the scene, in both games (docs/PIANO_POKEROLE.md, chapter 24). Riccardo, 28/12/2026:
// a roll must be worth its dice, with what success and failure bring decided before they fall; and whoever or
// whatever is put in the scene must be there for a reason, that sooner or later comes to something.

// ---------- rolls ----------

/** Written with the request, before the dice. Only `risk` is for the player to read. */
export interface Stakes { why: string; win: string; lose: string; /** HP lost by who fails. */ hurt: number }

/** A failure that costs nothing, or a success that gives nothing: then there was nothing to roll for. */
const EMPTY = /\b(nessuna? conseguenz\p{L}*|nessun (?:danno|effetto|problema)|(?:non|niente) (?:succede|cambia|accade)(?: (?:nulla|niente|granché))?|senza conseguenze|tutto (?:resta|rimane) (?:com|ugual)\p{L}*|(?:può|potrà|deve) riprovare|semplicemente non (?:ci )?riesce)/iu;
const hollow = (t: string) => t.trim().split(/\s+/).length < 4 || EMPTY.test(t);

/** What is missing in the rolls a plan asks for; null = each is worth making. */
export function idleRoll(tiri: { chi: string; se_riesce?: string; se_fallisce?: string }[], field = "tiri"): string | null {
  for (const t of tiri) {
    const who = t.chi || "un personaggio";
    if (!t.se_riesce || !t.se_fallisce) return `in "${field}", per ${who}, mancano "se_riesce" e "se_fallisce": decidi adesso, prima dei dadi, che cosa succede di preciso nei due casi`;
    if (hollow(t.se_fallisce)) return `il tiro di ${who} non rischia niente («${t.se_fallisce}»): o fallire costa qualcosa di vero, o la giocata riesce senza tiro e la racconti`;
    if (hollow(t.se_riesce)) return `il tiro di ${who} non dà niente («${t.se_riesce}»): scrivi che cosa ottiene di preciso, o falla riuscire senza tiro`;
  }
  return null;
}

/** What a roll has come to: what the plan says of it, else what was decided before. */
export const settled = (said: string, stakes: Stakes | undefined, ok: boolean): string => (said && !hollow(said) ? said : (ok ? stakes?.win : stakes?.lose) || said).trim()
  // "Riesce: ..." is already said by who shows it.
  .replace(/^(?:tiro )?(?:riesce|riuscit[oa]|fallisce|fallit[oa]|successo|fallimento|disastro)(?: alla grande)?\s*[:.,]\s*/iu, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase());

// ---------- who and what is in the scene ----------

/** `since`: the turn it came in. Never shown to the players. */
export interface Purpose { name: string; why: string; leads: string; since: number }
/** After so many turns without coming to anything, it does or it goes. */
export const PATIENCE = 4;
const MOST = 14;

const DULL = new Set(["con", "che", "del", "dei", "della", "dello", "delle", "degli", "dal", "dalla", "nel", "nella", "sul", "sulla", "alla", "allo", "per", "una", "uno", "gli", "pokemon", "suo", "sua", "suoi"]);
const ANYBODY = new Set(["uomo", "donna", "ragazzo", "ragazza", "bambino", "bambina", "signore", "signora", "signor", "vecchio", "vecchia", "giovane", "tizio", "persona", "dottor", "dottore", "dottoressa", "professor", "professore"]);
const wordsOf = (t: string) => (t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !DULL.has(w));
/** "Un ragazzo con un Nebulone" is "Il ragazzo": what comes after "con" is not who they are. */
export const mainName = (n: string) => n.split(/[,(]|\s+con\s+/i)[0]!.trim();
/** The same one, by what they are called: a word in common, not one that anybody has. */
export function sameOne(a: string, b: string): boolean {
  const [x, y] = [wordsOf(mainName(a)), wordsOf(mainName(b))];
  const own = (ws: string[]) => ws.filter((w) => !ANYBODY.has(w));
  if (own(x).some((w) => own(y).includes(w))) return true;
  // "L'uomo" is "un uomo in grigio", who is not "un uomo anziano".
  return (!own(x).length || !own(y).length) && x.some((w) => y.includes(w));
}

/** Those of before, with what this plan says: new ones come in, those that have done their part or left go. */
export function updatePurposes(old: Purpose[], plan: { scopi: { nome: string; perche: string; porta_a: string; stato: string }[] }, turn: number): Purpose[] {
  let list = [...old];
  for (const s of plan.scopi) {
    const was = list.find((p) => sameOne(p.name, s.nome));
    list = list.filter((p) => p !== was);
    if (s.stato !== "aperto") continue;
    // Said again in other words it is still as old as it was.
    list.push({ name: s.nome, why: s.perche || was?.why || "", leads: s.porta_a || was?.leads || "", since: was?.since ?? turn });
  }
  return list.slice(-MOST);
}

/** Of those present, who has no reason written: for the planner to give one, or let them go. */
export const aimless = (present: string[], list: { name: string }[]) => present.filter((n) => !list.some((p) => sameOne(p.name, n)));

/** `age`: turns gone by since. */
export function purposesText(list: Purpose[], present: string[], age: (since: number) => number): string[] {
  const lost = aimless(present, list);
  return [
    ...list.map((p) => {
      const n = age(p.since);
      return `- ${p.name}: è qui perché ${p.why.replace(/[.\s]+$/, "")}. Porta a: ${p.leads.replace(/[.\s]+$/, "")}.${n >= PATIENCE ? ` DA ${n} TURNI: in questo turno porta davvero a questo, o esce di scena.` : ""}`;
    }),
    ...(lost.length ? [`Senza uno scopo scritto: ${lost.join(", ")}. Dagliene uno vero in "scopi", o in questo turno se ne vanno.`] : []),
  ];
}
