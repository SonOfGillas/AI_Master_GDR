// Attacks as the rulebook resolves them (Riccardo, 20/12/2026: "se leggi bene il manuale…"): firearms
// with range, bonus and penalty dice, aiming, several shots, bursts, malfunctions; impales; fighting
// maneuvers with the Build comparison; the opposed rolls of a defender who dodges or fights back; the
// outnumbered bonus. Pure functions: the Durable Object rolls the dice and records the results.

import { RANK_OF, type D100Result, type Difficulty, type Level } from "../dice/d100";

export type AttackKind = "mischia" | "fuoco" | "manovra" | "ambiente" | "magia";
export type Range = "bruciapelo" | "base" | "lunga" | "molto_lunga";
export type Condition =
  | "riparo_parziale" | "bersaglio_al_riparo" | "bersaglio_veloce" | "bersaglio_piccolo" | "bersaglio_grande"
  | "in_mischia" | "ricarica_e_spara" | "in_movimento" | "buio";
export type Defense = "schiva" | "contrattacca" | "riparo" | "nessuna";
/** raffica: full auto, the player declares the bullets (volleys); raffica_breve: one burst of 2 or 3 bullets. */
export type FireMode = "singolo" | "mira" | "due_colpi" | "tre_colpi" | "raffica" | "raffica_breve";

export const CONDITIONS: Condition[] = [
  "riparo_parziale", "bersaglio_al_riparo", "bersaglio_veloce", "bersaglio_piccolo", "bersaglio_grande",
  "in_mischia", "ricarica_e_spara", "in_movimento", "buio",
];

const FIRE = /\b(spar|pistol|revolver|rivoltell|fucil|carabin|mitra|mitragliett|thompson|shotgun|rifle|handgun|gun|firearm|fuoco|colt\b|luger|derringer|winchester)/i;
const HANDGUN = /\b(pistol|revolver|rivoltell|handgun|colt\b|luger|derringer|\.38|\.45|\.32|9 ?mm)/i;
export const IMPALING = /\b(coltell|pugnal|spad|sciabol|lancia|baionett|frecci|dard|ascia|accett|machete|stiletto|rasoio|forcon|piccon|tridente|knife|sword|spear|axe|bayonet|arrow)/i;

/** The kind of an attack: the planner's word, else the weapon's. */
export function attackKind(tipo: string | undefined, arma: string, manovra: string): AttackKind {
  // The scene as a weapon (crates pushed down, a lamp dropped): the Master decides whether it can be dodged.
  if (tipo === "ambiente") return "ambiente";
  if (tipo === "manovra" || manovra.trim()) return "manovra";
  // A gun shoots whatever the planner wrote (live test 13): only a blow with the butt is melee.
  if (FIRE.test(arma) && !/\b(calcio|impugnatura|manico|butt)\b/i.test(arma)) return "fuoco";
  return tipo === "fuoco" ? "fuoco" : "mischia";
}

export const isHandgun = (arma: string, skill: string) => HANDGUN.test(arma) || /handgun|pistola/i.test(skill);

/** Machine guns fire from a bipod or tripod, with their own skill and belts (pp. 54, 113). */
export const MACHINE_GUN = /\b(mitragliatric|machine ?gun|lewis|vickers|gatling|maxim|bren\b|m1917|m1919|browning (m1917|m1919|\.30|\.50)|\.30 browning|mg ?\d|hotchkiss)/i;
const SEMI_AUTO = /\b(semiautomatic|semi-automatic|semiautomatico|garand|m1 carbine|carabina m1|sks|svt|fn fal|m14|ar-?15)/i;

/**
 * The malfunction number of well-known automatic weapons (weapons table, rulebook pp. 401–404), when the
 * planner left 100 (live test 19: a Thompson fumbled on 97 and the narrator said it jammed; it had not).
 */
export function knownMalfunction(arma: string, planner: number): number {
  if (planner < 100) return planner;
  const a = arma.toLowerCase();
  if (/\b(thompson|tommy|lewis|bren|gatling|vickers|maxim|m1917|m1919)\b|\.30 browning|browning (m1917|m1919)/.test(a)) return 96;
  if (/\b(mp5|ak-?47|ak-?74|skorpion)\b/.test(a)) return /skorpion/.test(a) ? 96 : 97;
  if (/\buzi\b/.test(a)) return 98;
  return planner;
}

/** Several single shots in a round: a handgun, and any semi-automatic or automatic weapon (p. 113). */
export const canFireSeveral = (arma: string, skill: string, automatic: boolean) => isHandgun(arma, skill) || automatic || SEMI_AUTO.test(arma);

/**
 * The skill of a shot (p. 54): bursts from a submachine gun or an assault rifle use Submachine Gun, from a
 * machine gun Machine Gun; single shots from a machine gun use Rifle. Otherwise the planner's skill.
 */
export function fireSkill(arma: string, skill: string, mode: FireMode, automatic: boolean): string {
  const burst = mode === "raffica" || mode === "raffica_breve";
  if (burst && MACHINE_GUN.test(arma)) return "Firearms (Machine Gun)";
  if (burst && (automatic || /\b(mitra|thompson|tommy|smg|submachine|assalto|assault)/i.test(arma))) return "Firearms (Submachine Gun)";
  if (!burst && MACHINE_GUN.test(arma)) return "Firearms (Rifle/Shotgun)";
  return skill;
}

export type VolleyDifficulty = Difficulty | "critical" | "impossible";
const HARDER: Record<VolleyDifficulty, VolleyDifficulty> = { regular: "hard", hard: "extreme", extreme: "critical", critical: "impossible", impossible: "impossible" };

/**
 * The dice of the k-th attack roll of full auto (k from 0, p. 113): each roll after the first takes one
 * penalty die more (or one bonus die less); past two penalty dice the difficulty rises one step instead.
 */
export function volleyDice(k: number, base: { difficulty: Difficulty; bonus: number; penalty: number }): { difficulty: VolleyDifficulty; bonus: number; penalty: number } {
  let net = Math.max(-2, Math.min(2, base.bonus - base.penalty)) - k;
  let difficulty: VolleyDifficulty = base.difficulty;
  while (net < -2) {
    net++;
    difficulty = HARDER[difficulty];
  }
  return { difficulty, bonus: Math.max(0, net), penalty: Math.max(0, -net) };
}

/** The bullets declared on each target, cut into volleys of at most `size` (a smaller last one is allowed). */
export function splitVolleys(targets: { bersaglio: string; colpi: number }[], size: number): { bersaglio: string; colpi: number }[] {
  const out: { bersaglio: string; colpi: number }[] = [];
  for (const t of targets) for (let left = t.colpi; left > 0; left -= size) out.push({ bersaglio: t.bersaglio, colpi: Math.min(size, left) });
  return out;
}

/** Bullets and blades impale on an extreme success (p. 103); blunt weapons and fists do not. */
export const impales = (kind: AttackKind, arma: string) => kind === "fuoco" || IMPALING.test(arma);

const COND_IT: Record<Condition, string> = {
  riparo_parziale: "bersaglio parzialmente coperto", bersaglio_al_riparo: "bersaglio che si è gettato al riparo",
  bersaglio_veloce: "bersaglio veloce (MOV 8+)", bersaglio_piccolo: "bersaglio piccolo (Corporatura −2)",
  bersaglio_grande: "bersaglio grande (Corporatura 4+)", in_mischia: "sparo dentro una mischia",
  ricarica_e_spara: "ricarica e spara nello stesso round", in_movimento: "spara mentre si muove", buio: "buio",
};

/**
 * A firearm shot (pp. 112–113, summary p. 409): the range sets the difficulty (base: normal, long: hard,
 * very long: extreme); the rest are bonus or penalty dice, which cancel one for one, at most two.
 */
export function firearmDice(range: Range, conditions: Condition[], o: { aimed?: boolean; shots?: number } = {}): {
  difficulty: Difficulty; bonus: number; penalty: number; notes: string[];
} {
  const difficulty: Difficulty = range === "lunga" ? "hard" : range === "molto_lunga" ? "extreme" : "regular";
  const notes: string[] = [range === "lunga" ? "gittata lunga: difficile" : range === "molto_lunga" ? "gittata molto lunga: estrema" : range === "bruciapelo" ? "a bruciapelo: un dado bonus" : "gittata base"];
  let bonus = range === "bruciapelo" ? 1 : 0;
  let penalty = 0;
  if (o.aimed) (bonus++, notes.push("ha preso la mira: un dado bonus"));
  if ((o.shots ?? 1) >= 2) (penalty++, notes.push(`${o.shots} colpi in un round: un dado penalità su ogni colpo`));
  for (const c of new Set(conditions)) {
    if (c === "bersaglio_grande") bonus++;
    else penalty++;
    notes.push(`${COND_IT[c]}: un dado ${c === "bersaglio_grande" ? "bonus" : "penalità"}`);
  }
  return { difficulty, bonus, penalty, notes };
}

/** A fighting maneuver against a bigger opponent (p. 105): a penalty die per point of Build, impossible from 3. */
export function maneuverDice(attackerBuild: number, targetBuild: number): { penalty: number; impossible: boolean; note: string } {
  const diff = targetBuild - attackerBuild;
  if (diff >= 3) return { penalty: 0, impossible: true, note: `Corporatura ${attackerBuild} contro ${targetBuild}: la manovra è impossibile` };
  if (diff > 0) return { penalty: diff, impossible: false, note: `Corporatura ${attackerBuild} contro ${targetBuild}: ${diff} dad${diff > 1 ? "i" : "o"} penalità` };
  return { penalty: 0, impossible: false, note: `Corporatura ${attackerBuild} contro ${targetBuild}` };
}

/** Bullets in a volley: a tenth of the skill, never fewer than 3 (p. 410). */
export const volleySize = (skill: number) => Math.max(3, Math.floor(skill / 10));

/**
 * How many bullets of a burst hit, and how many of them impale: half on a success (at least one); all on
 * an extreme success, the first half impaling, unless the shot was already at extreme difficulty.
 */
export function burstHits(level: Level, success: boolean, bullets: number, difficulty: Difficulty): { hits: number; impaling: number } {
  if (!success) return { hits: 0, impaling: 0 };
  const half = Math.max(1, Math.floor(bullets / 2));
  if ((level === "extreme" || level === "critical") && difficulty !== "extreme") return { hits: bullets, impaling: half };
  return { hits: half, impaling: 0 };
}

/** An impale or a maximum damage: on an extreme success (at extreme difficulty only on a critical, an 01). */
export function extremeDamage(level: Level, difficulty: Difficulty): boolean {
  return difficulty === "extreme" ? level === "critical" : level === "extreme" || level === "critical";
}

/**
 * The attacker's roll against the defender's (p. 103 and p. 106). Dodging: the attacker needs a higher
 * level (a tie is a dodge). Fighting back: the defender needs a higher level (a tie goes to the attacker),
 * and then lands their own blow. A maneuver against a dodge is the same; against a fight back, the defender
 * who wins inflicts damage, a tie goes to the maneuver.
 */
export function opposed(attacker: Pick<D100Result, "success" | "level">, defender: Pick<D100Result, "success" | "level"> | null, defense: Defense): {
  attackerWins: boolean; defenderHits: boolean;
} {
  const a = attacker.success ? RANK_OF[attacker.level] : 0;
  if (!defender || defense === "nessuna" || defense === "riparo") return { attackerWins: a > 0, defenderHits: false };
  const d = defender.success ? RANK_OF[defender.level] : 0;
  if (defense === "schiva") return { attackerWins: a > 0 && a > d, defenderHits: false };
  // contrattacca
  if (d > a) return { attackerWins: false, defenderHits: true };
  return { attackerWins: a > 0, defenderHits: false };
}

const MANEUVER_IT: Record<string, string> = {
  disarmare: "disarmato", atterrare: "a terra", immobilizzare: "immobilizzato", spingere: "spinto via", liberarsi: "libero dalla presa",
};

/** What a successful maneuver leaves on the target (p. 106): a goal, and for most a penalty die on their actions. */
export function maneuverEffect(goal: string, attacker: string): { state: string; penalty: boolean; text: string } {
  const g = goal.toLowerCase();
  const key = Object.keys(MANEUVER_IT).find((k) => g.includes(k.slice(0, 5))) ?? "";
  const state = key ? MANEUVER_IT[key]! : goal.trim() || "in svantaggio";
  const penalty = key !== "disarmare" && key !== "liberarsi";
  return {
    state: key === "immobilizzare" ? `immobilizzato da ${attacker}` : state,
    penalty,
    text: key === "disarmare"
      ? "perde l'arma"
      : key === "liberarsi"
        ? "si libera"
        : key === "immobilizzare"
          ? `resta bloccato finché non si libera con una manovra sua; un dado penalità alle sue azioni`
          : `${state}: un dado penalità alle sue prossime azioni`,
  };
}

/** A PC's attack between its declaration and its roll, and the shape the server resolves any attack with. */
export interface PendingAttack {
  bersaglio: string;
  /** Damage every round once the target catches fire. */
  incendia?: string;
  arma: string;
  danno: string;
  abilita: string;
  tipo: AttackKind;
  distanza: Range;
  condizioni: Condition[];
  /** The malfunction number of the firearm (100: none). */
  malf: number;
  manovra: string;
  automatica: boolean;
  /** How the target defends (an enemy, from the planner): dodge, fight back with its damage. */
  difesa: { scelta: Defense; valore: number; danno: string };
  difficulty: Difficulty;
  bonus: number;
  penalty: number;
  notes: string[];
  modo: FireMode;
  /** Full auto: the bullets declared on each target (p. 113); a short burst: one entry of 2 or 3. */
  raffiche?: { bersaglio: string; colpi: number }[];
  /** The bullets of a short burst, when the weapon fires only bursts of that size (0: 3). */
  raffica_fissa?: number;
  /** Meters between the targets of full auto: one bullet wasted per meter when the fire moves (default 3). */
  metri_tra_bersagli?: number;
  /** The volleys this shooter already fired this round at others (an enemy splitting over several PCs). */
  raffiche_prima?: number;
  /** The round the PC spent aiming: the shot of the next round gets a bonus die. */
  mira?: number;
}

/** The /roll words of an attack: "Firearms (Handgun) difficile bonus 1". */
export function rollArgs(skill: string, p: Pick<PendingAttack, "difficulty" | "bonus" | "penalty">): string {
  const net = Math.max(-2, Math.min(2, p.bonus - p.penalty));
  return [skill, p.difficulty === "hard" ? "difficile" : p.difficulty === "extreme" ? "estrema" : "", net > 0 ? `bonus ${net}` : net < 0 ? `penalità ${-net}` : ""].filter(Boolean).join(" ");
}

/**
 * An enemy's weapon from its notes, when it attacks before the planner ever named one (live test 15:
 * Silas, «Rivoltella .38… Firearms 50, danno 1d10» in his notes, "attacked" for 1d4 and could be dodged).
 */
export function weaponFromNote(note: string): { arma: string; danno: string; tipo: "mischia" | "fuoco"; valore: number } | undefined {
  const danno = /\b(\d*d\d+(?:\s*[+-]\s*(?:\d*d\d+|\d+|db))*)/i.exec(note)?.[1]?.replace(/\s+/g, "");
  if (!danno) return undefined;
  const fire = FIRE.exec(note);
  const valore = Number(/(firearms|fighting|armi da fuoco|lotta|combattere|rissa|brawl|handgun)[^0-9]{0,25}(\d{1,3})/i.exec(note)?.[2]) || 40;
  const blade = /\b(coltello|pugnale|piede di porco|bastone|mazza|ascia|spranga|machete|rasoio|sciabola|knife|club|axe)\b/i.exec(note)?.[0];
  return { arma: fire ? (/\b(rivoltella|pistola|revolver|fucile|carabina|mitra)[^,;.]*/i.exec(note)?.[0]?.trim() ?? "arma da fuoco") : blade ?? "attacco", danno, tipo: fire ? "fuoco" : "mischia", valore };
}
