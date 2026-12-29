// First Aid and Medicine asked as a plain roll: outside a fight the planner often forgets "cure" (3 answers
// out of 19 had it, 29/12/2026), and a roll that went well left the patient dying. The server works out who
// is being treated, and in doubt nobody is.

const words = (s: string): string[] => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const ARTICLES = new Set(["il", "lo", "la", "gli", "le", "un", "uno", "una"]);

/** The healing skill a check asks for, in either language. */
export function cureSkill(check: string): "First Aid" | "Medicine" | undefined {
  const s = words(check).join(" ");
  if (/^(first aid|pronto soccorso|primo soccorso)\b/.test(s)) return "First Aid";
  return /^(medicine|medicina)\b/.test(s) ? "Medicine" : undefined;
}

/** "Mi fascio il braccio", "per medicarsi": the healer is the patient. Not "mi curvo su Bruno", "mi curo di lui". */
const TREATS = "(?:fasci|medic|cur(?!v|o d)|bend|tampon|ricuc|disinfett)";
const ONESELF = new RegExp(`\\bmi ${TREATS}|\\b${TREATS}\\p{L}*[ae]r[ms]i\\b`, "iu");

// What a roll is for: closing the wound itself. Verbs only: "per trovare delle bende" is a search.
const RESCUE = /\b(?:ferm|arrest|blocc|fren|rallent|tampon|chiud|comprim|prem)[ae]r\p{L}*\s+(?:\p{L}+['’]?\s*){0,3}?(?:emorragi|sangu|ferit[ae]\b)|\b(?:tampon|stabilizz|fasci|medic|bend|rianim)ar\p{L}+/iu;
/** Something else comes first: getting there, moving the patient, finding the bandages, understanding how bad it is. */
const BEFORE = /\b(?:raggiunger|arrivar|avvicinar|trascinar|spostar|portar|sollevar|trovar|cercar|prender|recuperar|capir|valutar)\p{L}*/iu;

/** A roll whose purpose is First Aid, whatever check it asks for (DEX or Luck in 9 answers out of 19, 29/12/2026). */
export const isRescue = (purpose: string) => RESCUE.test(purpose) && !BEFORE.test(purpose);

export interface Patient { name: string; wounded: boolean; dying: boolean }

/**
 * Who is treated. `texts`, the surest first: what the roll is for, then the healer's own words. The first one
 * that names somebody decides; when none does, it is the only one dying. `party`: who is there, without the
 * healer. `others`: anybody else who could be the patient, and whose points are not kept here.
 */
export function patientOf(texts: string[], party: Patient[], others: string[]): string | undefined {
  const shared = (w: string) => party.filter((p) => words(p.name).includes(w)).length > 1;
  for (const text of texts) {
    if (ONESELF.test(text)) return undefined;
    const said = new Set(words(text));
    const named = party.filter((p) => words(p.name).some((w) => w.length > 2 && !ARTICLES.has(w) && !shared(w) && said.has(w)));
    const wounded = named.filter((p) => p.wounded);
    if (wounded.length) return wounded.length === 1 ? wounded[0]!.name : undefined;
    const stranger = others.some((n) => { const w = words(n).find((x) => !ARTICLES.has(x) && x.length > 2); return !!w && said.has(w); });
    if (named.length || stranger) return undefined;
  }
  const dying = party.filter((p) => p.dying);
  return dying.length === 1 ? dying[0]!.name : undefined;
}
