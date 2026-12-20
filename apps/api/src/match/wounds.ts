// Hit points of PCs and enemies (Riccardo, 20/12/2026), tied to death. The server, not the model,
// counts the points; the rules that follow are those of the d100 rulebook (major wound, a single blow
// of at least the maximum kills, 0 HP is unconscious or dying), kept generic for other games.

import type { SheetData, SheetTemplate, StateMap } from "../sheets/template";

const HP_KEYS = /^(hp|pf|hit_points|punti_ferita|ferite)$/;
const HP_LABELS = /^(pf|hp|punti ferita|punti vita|hit points)$/i;

/** The sheet's dynamic HP field and the field (or number) that caps it. */
export function hpField(t: SheetTemplate): { path: string; label: string; max: string | number | undefined } | null {
  for (const g of t.groups) {
    if (g.type === "list") continue;
    for (const f of g.fields ?? []) {
      if (f.dynamic && (f.type === "int" || f.type === "number") && (HP_KEYS.test(f.key) || HP_LABELS.test(f.label))) {
        return { path: `${g.key}.${f.key}`, label: f.label, max: f.max };
      }
    }
  }
  return null;
}

/** The maximum HP: a number, or the value of the field it names (same group if no dot). */
export function hpMax(t: SheetTemplate, data: SheetData, state: StateMap, path: string, max: string | number | undefined): number | null {
  if (typeof max === "number") return max;
  if (!max) return null;
  const full = max.includes(".") ? max : `${path.split(".")[0]}.${max}`;
  const fromState = state[full];
  if (typeof fromState === "number") return fromState;
  const [g, k] = full.split(".");
  const v = (data[g!] as Record<string, unknown> | undefined)?.[k!];
  return typeof v === "number" ? v : null;
}

export type WoundOutcome = { kind: "none" } | { kind: "major"; note: string } | { kind: "zero"; note: string; dying: boolean } | { kind: "dead"; cause: string };

/**
 * What a change of HP means. A loss of at least half the maximum in one blow is a major wound; a loss
 * of at least the maximum in one blow kills; reaching 0 leaves the PC unconscious (or dying, with a major
 * wound): the Master narrates it, and the archivist records a death only when the story tells one.
 */
/** A dynamic numeric field of the sheet by its key or label (Sanity, magic points). */
export function dynamicField(t: SheetTemplate, keys: RegExp, labels: RegExp): { path: string; label: string } | null {
  for (const g of t.groups) {
    if (g.type === "list") continue;
    for (const f of g.fields ?? []) {
      if (f.dynamic && (f.type === "int" || f.type === "number") && (keys.test(f.key) || labels.test(f.label))) return { path: `${g.key}.${f.key}`, label: f.label };
    }
  }
  return null;
}
export const sanField = (t: SheetTemplate) => dynamicField(t, /^(san|sanity|sanita)$/, /^(san|sanità|sanita|sanity)$/i);
export const mpField = (t: SheetTemplate) => dynamicField(t, /^(mp|pm|magic_points|punti_magia)$/, /^(pm|mp|punti magia|magic points)$/i);

/** `hadMajor`: a major wound taken earlier also makes 0 HP dying (rulebook p. 120). */
export function woundOutcome(prev: number, next: number, max: number | null, d100: boolean, damage?: number, hadMajor = false): WoundOutcome {
  // The blow as dealt, not as clamped at 0: 11 damage on 5 HP is still an 11-point blow.
  const loss = damage ?? prev - next;
  if (loss <= 0) return { kind: "none" };
  if (max !== null && loss >= max) return { kind: "dead", cause: `ferita mortale: ${loss} PF in un colpo solo, con ${max} PF massimi` };
  const major = d100 && max !== null && loss >= Math.ceil(max / 2);
  if (next <= 0) {
    const dying = d100 && (major || hadMajor);
    return {
      kind: "zero",
      dying,
      note: dying
        ? "è a 0 PF con una ferita grave: sta morendo. Tira COS alla fine di ogni round e muore al primo fallimento: solo un Pronto Soccorso riuscito lo stabilizza"
        : "è a 0 PF: perde i sensi. Non agisce finché non viene curato o si riprende",
    };
  }
  if (major) return { kind: "major", note: "ferita grave: deve superare una prova di COS o perde i sensi; d'ora in poi ogni danno è più pericoloso" };
  return { kind: "none" };
}

// ======================= enemies =======================
// In the world state as "nemici.<slug>": {nome, pf, pf_max, stato}, undone with the turn like any state.

export interface Enemy {
  nome: string;
  pf: number;
  pf_max: number;
  stato: string;
  note?: string;
  /** After a maneuver (rulebook p. 106): "a terra", "disarmato", and whether it costs a penalty die. */
  condizione?: string;
  penalita?: boolean;
  /** The weapon of its last attack: an enemy who must act and got no attack uses it. */
  arma?: { arma: string; danno: string; tipo: "mischia" | "fuoco" | "manovra"; valore: number };
  /** Points taken off every blow (rulebook p. 108; "Armor: 2 points of fur and tough hide"). */
  armatura?: number;
  /** Immunities, reductions and weaknesses: bullets do 1 point, fire does double, and so on. */
  speciali?: Special[];
}

export type Special = { contro: string; effetto: "immune" | "dimezzato" | "minimo" | "uno" | "doppio" };
export const SPECIAL_EFFECTS = ["immune", "dimezzato", "minimo", "uno", "doppio"] as const;

/** The valid specials of an enemy record (one written by hand or by god mode may hold a plain text). */
export function specialsOf(e: { speciali?: unknown }): Special[] {
  if (!Array.isArray(e.speciali)) return [];
  return e.speciali.filter((x): x is Special => !!x && typeof x === "object" && typeof (x as Special).contro === "string" &&
    (SPECIAL_EFFECTS as readonly string[]).includes((x as Special).effetto));
}

/** An enemy record as the server keeps it: numbers as numbers, specials as a list, any other text in the notes. */
export function asEnemy(name: string, v: unknown): Enemy | unknown {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const e = v as Record<string, unknown>;
  const num = (x: unknown) => (x === undefined || x === null || x === "" || !Number.isFinite(Number(x)) ? undefined : Number(x));
  const pf = num(e.pf);
  const max = num(e.pf_max) ?? pf;
  const sp = specialsOf(e);
  const loose = [e.speciali].flat().filter((x): x is string => typeof x === "string" && !!x.trim());
  const note = [typeof e.note === "string" ? e.note : "", ...loose].filter(Boolean).join("; ");
  const out: Record<string, unknown> = { ...e, nome: typeof e.nome === "string" && e.nome ? e.nome : name };
  delete out.speciali;
  if (pf !== undefined) out.pf = pf;
  if (max !== undefined) out.pf_max = max;
  if (e.armatura !== undefined) out.armatura = num(e.armatura) ?? 0;
  if (sp.length) out.speciali = sp;
  if (note) out.note = note;
  if (typeof out.stato !== "string") out.stato = pf === 0 ? "a terra" : "illeso";
  return out as unknown as Enemy;
}

const SPECIAL_IT: Record<Special["effetto"], string> = {
  immune: "immune a", dimezzato: "danno dimezzato da", minimo: "danno minimo da", uno: "un solo punto da", doppio: "danno doppio da",
};

/** What a blow is made of, for armour and specials: bullets, pellets, blades, blunt, fire, magic. */
export function damageTags(kind: string, weapon: string, impaling: boolean): string[] {
  const w = weapon.toLowerCase();
  const tags = ["tutto"];
  if (kind === "magia") return [...tags, "magia"];
  tags.push("fisico");
  if (kind === "fuoco") tags.push("proiettili");
  if (kind === "fuoco" && /pallettoni|doppietta|shotgun|a pompa|canne mozze|calibro 12/.test(w)) tags.push("pallettoni");
  if (/fuoco|fiamm|olio|incendi|benzina|torcia|brucia|molotov|dinamite|esplos/.test(w)) tags.push("fuoco");
  if (kind !== "fuoco" && !tags.includes("fuoco")) tags.push(impaling ? "lame" : "contundenti");
  return tags;
}

const TAG_WORDS: [RegExp, string][] = [
  [/pallettoni|shotgun|pellet/, "pallettoni"],
  [/proiettil|pallottol|arm[ie] da fuoco|bullet|firearm/, "proiettili"],
  [/lam[ae]|taglio|perforant|tagliente|impal|blade/, "lame"],
  [/contundent|botte|colpi a mani nude|blunt/, "contundenti"],
  [/fuoco|fiamm|calore|fire/, "fuoco"],
  [/magi|incantesim|spell/, "magia"],
  [/fisic|armi normali|armi materiali|physical|material/, "fisico"],
  [/tutto|ogni danno|all/, "tutto"],
];

/**
 * An enemy's specials, then its armour, on a blow's total (`min`: the lowest the dice could give).
 * Fire and magic go through armour made of hide; a weakness doubles before armour.
 */
export function applyDefenses(total: number, min: number, tags: string[], e: Pick<Enemy, "armatura" | "speciali">, weapon = ""): { total: number; notes: string[] } {
  // A special against one object of the plot (a silver dagger, holy water): matched on the weapon's name.
  const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const notes: string[] = [];
  let t = total;
  for (const sp of specialsOf(e)) {
    const word = TAG_WORDS.find(([re]) => re.test(sp.contro.toLowerCase()))?.[1];
    const object = !word && plain(sp.contro).length > 2 && plain(weapon).includes(plain(sp.contro));
    if (!object && (!word || !tags.includes(word))) continue;
    const before = t;
    t = sp.effetto === "immune" ? 0 : sp.effetto === "uno" ? Math.min(t, 1) : sp.effetto === "minimo" ? Math.min(t, min) : sp.effetto === "dimezzato" ? Math.floor(t / 2) : t * 2;
    notes.push(`${SPECIAL_IT[sp.effetto]} ${sp.contro} (${before} → ${t})`);
    if (sp.effetto === "immune") return { total: 0, notes };
  }
  const armour = e.armatura ?? 0;
  if (armour > 0 && t > 0 && !tags.includes("magia")) {
    notes.push(`armatura ${armour} (${t} → ${Math.max(0, t - armour)})`);
    t = Math.max(0, t - armour);
  }
  return { total: t, notes };
}

export const enemyKey = (name: string) =>
  `nemici.${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "nemico"}`;

/**
 * An enemy's health for the players (Riccardo, 20/12/2026: "nascondi quanta vita hanno esattamente gli
 * avversari, puoi però mostrare la barra"): a bar in tenths, never the points. 0 only when down.
 */
export function vitalPct(pf: number, max: number): number {
  if (pf <= 0 || max <= 0) return 0;
  return Math.max(10, Math.min(100, Math.round((pf / max) * 10) * 10));
}

export function enemyState(pf: number, max: number): string {
  if (pf <= 0) return "a terra";
  if (pf <= max / 4) return "gravemente ferito";
  if (pf < max) return "ferito";
  return "illeso";
}

/** The <nemici> block: every enemy still tracked, with points and state. */
export function renderEnemies(world: Record<string, unknown>): string {
  return Object.entries(world)
    .filter(([k, v]) => k.startsWith("nemici.") && v && typeof v === "object")
    .map(([, v]) => {
      const e = v as Enemy;
      const def = [...(e.armatura ? [`armatura ${e.armatura}`] : []), ...specialsOf(e).map((s) => `${SPECIAL_IT[s.effetto]} ${s.contro}`)];
      return `${e.nome}: ${e.pf}/${e.pf_max} PF, ${e.stato}${e.condizione ? `, ${e.condizione}${e.penalita ? " (un dado penalità alle sue azioni)" : ""}` : ""}${def.length ? `; ${def.join(", ")} (lo applica il sistema)` : ""}${e.note ? ` (${e.note})` : ""}`;
    })
    .join("\n");
}
