import { TYPES, type AbilityEntry, type ItemEntry, type MoveEntry } from "./data";
import { dosesOf } from "./table";
import type { PkType } from "./types";

// What a move, an ability or an item does in battle, read from its own text (docs/PIANO_POKEROLE.md, 4.4). The
// rulebook repeats the same sentences over and over, so a small grammar understands most of them, and the
// admin's corrections count without any code. What it does not understand is kept aside and said openly.

export type Stat = "forza" | "destrezza" | "speciale" | "vitalita" | "percezione" | "difesa" | "difesa_speciale" | "precisione";
export type Status = "bruciatura" | "paralisi" | "congelamento" | "veleno" | "intossicazione" | "sonno" | "confusione" | "tentennamento" | "infatuazione";
export type Weather = "sole" | "pioggia" | "sabbia" | "neve" | "bufera";
export type Terrain = "erboso" | "elettrico" | "psichico" | "nebbioso";
export type Hazard = "punte" | "fielepunte" | "rocce" | "rete";
type Who = "self" | "foe" | "all";

export type Op =
  | { op: "boost"; who: Who; stats: Stat[]; by: number; chance?: number; stack?: number; sun?: boolean; type?: PkType[] }
  | { op: "blur"; who: Who; by: number; chance?: number }
  | { op: "status"; who: Who; status: Status; degree?: number; chance?: number }
  | { op: "heal"; who: Who; hp: number; cap?: number; will?: boolean; weather?: boolean; next?: boolean }
  | { op: "each_round"; hp: number; will: boolean }
  | { op: "drain" }
  | { op: "weather"; kind: Weather }
  | { op: "terrain"; kind: Terrain; will?: boolean }
  | { op: "screen"; kind: "fisica" | "speciale" | "stati" | "nebbia" }
  | { op: "hazard"; kind: Hazard }
  | { op: "mute"; type: PkType }
  | { op: "sweep"; who: Who }
  | { op: "trap" } | { op: "block" } | { op: "leech" } | { op: "curse" } | { op: "yawn" }
  | { op: "switch"; who: "self" | "foe" }
  | { op: "cure"; who: Who; what: Status[] | null }
  | { op: "reset"; who: Who }
  | { op: "seen"; ghost?: boolean }
  | { op: "agile" }
  | { op: "focus" } | { op: "rage" } | { op: "baton" } | { op: "hand_over" }
  | { op: "ground"; immune: boolean; who: Who }
  | { op: "disable" } | { op: "taunt" } | { op: "torment" } | { op: "no_heal" }
  | { op: "charge_type"; type: PkType; dice: number }
  | { op: "lock"; successes: number }
  | { op: "will"; by: number }
  | { op: "item"; what: "steal" | "drop" | "swap" | "give" | "eat" }
  | { op: "half_hp" } | { op: "faint" } | { op: "none" }
  | { op: "types"; who: "self" | "foe"; set?: PkType; add?: PkType; random?: boolean }
  | { op: "copy_mods" } | { op: "even"; stats: Stat[]; swap?: boolean }
  | { op: "ability"; what: "off" }
  | { op: "initiative"; last: boolean };

/** When extra dice go to the damage; `per` = that many for each point, up to `max`. */
export interface Bonus {
  when:
    | "lost_hp" | "hit_it" | "hit_by_it" | "hurt" | "status" | "poisoned" | "paralysed" | "half" | "faster" | "slower" | "weather" | "holds" | "bare_hands" | "own_status"
    | "boosts" | "screen" | "happiness" | "missed" | "snow" | "repeat" | "heavier" | "heavy" | "their_boosts" | "last_hit" | "asleep";
  dice: number;
  max?: number;
}

export interface MoveFx {
  target: "foe" | "self" | "ally" | "field";
  /** Everyone within reach, friends too: nobody chooses who (rulebook p. 73). */
  area: boolean;
  /** More than one target, or one nobody chooses; null = the one it is aimed at. As many as the user's rank allows. */
  many: "foes" | "random" | "party" | "allies" | null;
  /** Aimed at itself or, if it prefers, at a companion. */
  or_ally: boolean;
  ranged: boolean;
  tags: string[];
  low: number;
  sharp: boolean;
  sure: boolean;
  lethal: boolean;
  reaction: number | null;
  late: number | null;
  /** Only good to answer someone who attacked. */
  only_reaction: boolean;
  /** Times it is repeated in one turn: 5 = as many as wanted. */
  repeat: number;
  charge: { hidden: boolean } | null;
  /** Moves out of reach this one still finds. */
  finds: string[];
  recharge: boolean;
  frenzy: boolean;
  recoil: boolean;
  ignore_defence: boolean;
  ignore_shield: boolean;
  shield: { reduce: number; plain: boolean; endure: boolean; contact: Op[]; contact_dice: number } | null;
  /** Damage that is not "attribute + power". */
  fixed: number | null;
  neutral: boolean;
  dice: "rank" | "half_left" | "difference" | "last_physical" | "last_special" | "last_any" | null;
  uses_defence: boolean;
  always_super: boolean;
  super_on: PkType[];
  always_crit: boolean;
  spares: boolean;
  bonus: Bonus[];
  first_round: boolean;
  asleep: boolean;
  /** Several times in a round, as separate actions. */
  again: number;
  needs: string | null;
  miss_dice: number;
  rounds: number;
  effects: Op[];
  /** Sentences the engine does not apply. */
  manual: string[];
}

export const SCENE = 99;

const plain = (t: string) => t.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
const STATUS_WORDS: [RegExp, Status][] = [
  [/avvelen\w* gravemente|gravemente avvelen\w*|intossic/, "intossicazione"], [/avvelen/, "veleno"], [/paralizz|paralisi/, "paralisi"], [/congel/, "congelamento"],
  [/bruciatura/, "bruciatura"], [/addorment|sonno/, "sonno"], [/confo?n?d|confus/, "confusione"], [/tentenn/, "tentennamento"], [/infatua/, "infatuazione"],
];

/** The attributes and traits named in a piece of text. */
export function statsIn(text: string): Stat[] {
  const out: Stat[] = [];
  let t = text;
  if (/difesa speciale|dif\. sp/.test(t)) {
    out.push("difesa_speciale");
    t = t.replace(/difesa speciale|dif\. sp\.?/g, "");
  }
  for (const [re, s] of [[/difes[ae]/, "difesa"], [/speciale/, "speciale"], [/forza/, "forza"], [/destrezza/, "destrezza"], [/vitalità/, "vitalita"], [/percezione/, "percezione"], [/precisione/, "precisione"]] as [RegExp, Stat][]) if (re.test(t)) out.push(s);
  return out;
}
const typesIn = (t: string) => TYPES.filter((x) => new RegExp(`\\b${x}\\b`).test(t));
const weatherIn = (t: string): Weather | null =>
  /sole cocente/.test(t) ? "sole" : /pioggia/.test(t) ? "pioggia" : /tempesta di sabbia/.test(t) ? "sabbia" : /bufera/.test(t) ? "bufera" : /neve/.test(t) ? "neve" : null;

const CHANCE = "(?:tira (\\d+) dad[oi] opportunità (?:per )?)?";
const FOE = "del bersaglio|dei bersagli(?: colpiti| influenzati)?|dell'avversario|del avversario|degli avversari";
const num = (s: string | undefined) => (s === undefined ? undefined : Number(s));

type Rule = [RegExp, (m: RegExpExecArray, fx: MoveFx) => Op | Op[] | void];
const RULES: Rule[] = [
  // ---- target, reach, kind ----
  [/^bersaglio singolo$/, () => {}],
  [/^(bersaglia avversario casuale|bersaglio casuale)$/, (_, fx) => { fx.many = "random"; }],
  [/^(su s[eé] stesso|bersaglia il lato dell'utilizzatore)$/, (_, fx) => { fx.target = "self"; }],
  [/^\*?(su s[eé] stesso \/ bersaglia un alleato|bersaglia un alleato o l'utilizzatore)$/, (_, fx) => { fx.target = "self"; fx.or_ally = true; }],
  [/^bersaglia l'utilizzatore e gli alleati (a tiro|a portata|entro portata)$/, (_, fx) => { fx.target = "self"; fx.many = "party"; }],
  [/^bersagli?[ao] un alleato$/, (_, fx) => { fx.target = "ally"; }],
  [/^bersaglia (tutti )?gli alleati (a tiro|a portata)$/, (_, fx) => { fx.target = "ally"; fx.many = "allies"; }],
  [/^bersagli?[ao] tutti gli avversari (a tiro|a portata)$/, (_, fx) => { fx.many = "foes"; }],
  [/^bersaglia il lato dell'avversario$/, () => {}],
  [/^(bersaglia )?il campo di lotta$/, (_, fx) => { fx.target = "field"; }],
  [/^mossa ad area$/, (_, fx) => { fx.area = true; }],
  [/^a distanza$/, (_, fx) => { fx.ranged = true; }],
  [/^(?:mossa )?(?:di )?tipo (suono|taglio|pugno|morso|proiettile|polvere|vento|scudo|danza)$/, (m, fx) => { fx.tags.push(m[1]!); }],
  [/^mossa esclusiva$/, (_, fx) => { fx.tags.push("esclusiva"); }],
  [/^bassa precisione (\d)$/, (m, fx) => { fx.low = Number(m[1]); }],
  [/^critico elevato$/, (_, fx) => { fx.sharp = true; }],
  [/^inevitabile$/, (_, fx) => { fx.sure = true; }],
  [/^danno letale$/, (_, fx) => { fx.lethal = true; }],
  [/^reazione (\d)$/, (m, fx) => { fx.reaction = Number(m[1]); }],
  [/^rea?zione tardiva (\d)$/, (m, fx) => { fx.late = Number(m[1]); }],
  [/^questa mossa può essere utilizzata come reazione o reazione tardiva a scelta/, () => {}],
  [/^(se )?questa mossa non viene utilizzata per reagire ad una mossa fisica o speciale, fallisce$/, (_, fx) => { fx.only_reaction = true; }],
  [/^questa mossa può essere utilizzata solo come reazione/, (_, fx) => { fx.only_reaction = true; }],
  [/^e solo se il bersaglio ha utilizzato una mossa fisica o speciale/, () => {}],
  [/^azioni successive$/, (_, fx) => { fx.repeat = 5; }],
  [/^azione doppia$/, (_, fx) => { fx.repeat = 2; }],
  [/^azione tripla$/, (_, fx) => { fx.repeat = 3; }],
  [/^mossa caricata$/, (_, fx) => { fx.charge ??= { hidden: false }; }],
  [/^fuori tiro durante la carica$/, (_, fx) => { fx.charge = { hidden: true }; }],
  [/vulnerabile (durante la carica |mentre si carica )?a:/, () => {}],
  [/^ricarica necessaria$/, (_, fx) => { fx.recharge = true; }],
  [/^frenesia$/, (_, fx) => { fx.frenzy = true; }],
  [/^contraccolpo$/, (_, fx) => { fx.recoil = true; }],
  [/^ignora (le|la) difes[ae]$/, (_, fx) => { fx.ignore_defence = true; }],
  [/^durata (\d) rounds?$/, (m, fx) => { fx.rounds = Number(m[1]); }],
  [/^(per |dura per )?l'intera (durata della )?scena$/, (_, fx) => { fx.rounds = SCENE; }],
  [/^(questo effetto non (termina scambiando il pokémon afflitto|si accumula)|dura per tutto il round|durata permanente|duration \d rounds)$/, () => {}],

  // ---- charge, reach ----
  [/^se (il|un) bersaglio è fuori tiro a causa (?:delle mosse|della mossa|di) (.+?),? questa mossa colpisce ugualmente$/, (m, fx) => { fx.finds = [...m[2]!.matchAll(/["“”«]([^"“”«»]+)["“”»]/g)].map((x) => x[1]!); }],

  // ---- attributes ----
  [new RegExp(`^${CHANCE}(aumenta(?:re|no)?|riduc(?:e|i|ono)|ridurre) di (\\d) (.+?) (dell'utilizzatore|${FOE})$`), (m) => {
    const stats = statsIn(m[4]!);
    if (stats.length) return { op: "boost", who: m[5] === "dell'utilizzatore" ? "self" : "foe", stats, by: (m[2]!.startsWith("a") ? 1 : -1) * Number(m[3]), chance: num(m[1]) };
    throw 0;
  }],
  [new RegExp(`^riduce (?:la|lo|il) (\\S+) (?:${FOE}) di (\\d)$`), (m) => ({ op: "boost", who: "foe", stats: statsIn(m[1]!), by: -Number(m[2]) })],
  [/^aumenta di (\d) la forza, la difesa e la riserva di dadi precisione$/, (m) => ({ op: "boost", who: "self", stats: ["forza", "difesa", "precisione"], by: Number(m[1]) })],
  [/^aumenta di (\d) la destrezza di chiunque nel lato dell'utilizzatore$/, (m) => ({ op: "boost", who: "self", stats: ["destrezza"], by: Number(m[1]) })],
  [/^aumenta di (\d) la difesa e la difesa speciale dei bersagli se tipo elettro o tipo acciaio$/, (m) => ({ op: "boost", who: "self", stats: ["difesa", "difesa_speciale"], by: Number(m[1]), type: ["elettro", "acciaio"] })],
  [/^aumenta di (\d) (.+?) di tutti i pokémon di tipo (\w+)$/, (m) => ({ op: "boost", who: "all", stats: statsIn(m[2]!), by: Number(m[1]), type: typesIn(m[3]!) })],
  [/^se il meteo sole cocente è attivo, aumenta di 2 invece$/, (_, fx) => { for (const e of fx.effects) if (e.op === "boost") e.sun = true; }],
  [/^questo effetto si può accumulare fino a (\d) volte$/, (m, fx) => { for (const e of fx.effects) if (e.op === "boost") e.stack = Number(m[1]); }],
  [new RegExp(`^${CHANCE}rimuov(?:e|ere) (\\d) successo (?:da|a) tutti i tiri (?:di )?precisione (?:${FOE})(?: che bersagliano l'utilizzatore)?$`), (m) => ({ op: "blur", who: "foe", by: Number(m[2]), chance: num(m[1]) })],
  [/^(azzera|rimuovi) (tutti gli|ogni) (aument[aio]|aumenti)( e riduzioni|\/riduzione) degli attributi( e tratti)? (dell'avversario|da tutti quelli nel campo di lotta)$/, (m) => ({ op: "reset", who: m[6]!.startsWith("dell") ? "foe" : "all" })],
  [/^l'utilizzatore ottiene gli stessi aumenti e riduzioni degli attributi\/tratti che possiede il bersaglio$/, () => ({ op: "copy_mods" })],
  [/^eguaglia (.+?) dell'utilizzatore e del bersaglio calcolando la media/, (m) => ({ op: "even", stats: statsIn(m[1]!) })],
  [/^(?:scambia|inverti) (.+?) dell'utilizzatore con quell[ae] del bersaglio$/, (m) => ({ op: "even", stats: statsIn(m[1]!), swap: true })],
  [/^tira metà dei ps dell'utilizzatore come danno neutrale a s[eèé] stesso, ignorando le difese$/, () => ({ op: "half_hp" })],
  [/^tira metà dei ps dell'utilizzatore come dadi danno neutrali a s[eèé] stesso, ignorando le difese$/, () => ({ op: "half_hp" })],
  [/^il bersaglio rimuove 1 successo da tutti i propri tiri fino a quando la maledizione/, () => ({ op: "curse" })],

  // ---- conditions ----
  [new RegExp(`^${CHANCE}(?:di |per )?(?:i ?nfligg(?:e|i|ere) )?bruciatura di (\\d)° grado (?:al bersaglio|ai bersagli colpiti|all'avversario)$`), (m) => ({ op: "status", who: "foe", status: "bruciatura", degree: Number(m[2]), chance: num(m[1]) })],
  [/^utilizzare questa mossa contro lo stesso bersaglio aumenta il grado di bruciatura$/, (_, fx) => { for (const e of fx.effects) if (e.op === "status" && e.status === "bruciatura") e.degree = 0; }],
  [new RegExp(`^${CHANCE}(?:per )?(?:far |fai |fa )?(?:tentennare|paralizz(?:a|are|i)|avvelen(?:a|are|i)(?: gravemente)?|congel(?:a|are|i)|confond(?:e|ere|i)|addorment(?:a|are|i)|infatu(?:a|are))(?: il| i| l'|)\\s?(?:bersagli(?:o|)(?: colpiti)?|avversario)(?:, per ogni colpo)?$`), (m) => {
    const status = STATUS_WORDS.find(([re]) => re.test(m[0]))![1];
    return { op: "status", who: "foe", status, chance: num(m[1]) };
  }],
  [/^il bersaglio tentenna$/, () => ({ op: "status", who: "foe", status: "tentennamento" })],
  [/^il bersaglio diventa infatuato dell'utilizzatore$/, () => ({ op: "status", who: "foe", status: "infatuazione" })],
  [/^infligge sonno all'utilizzatore$/, () => ({ op: "status", who: "self", status: "sonno" })],
  [/^i pokémon (di )?tipo buio sono colpiti da questa mossa$/, () => {}],
  [/^se il bersaglio non viene rimosso dalla lotta all'inizio del prossimo round, ottiene la condizione sonno$/, () => ({ op: "yawn" })],
  [/^(l'utilizzatore cura sé stesso da|cura i problemi di stato|cura ogni problema di stato)/, (m) => ({ op: "cure", who: "self", what: m[1]!.startsWith("l'") ? ["bruciatura", "congelamento", "veleno", "intossicazione", "paralisi"] : null })],
  [/^sonno non viene curato tramite questo effetto$/, () => {}],

  // ---- healing ----
  [/^cura semplice$/, () => ({ op: "heal", who: "self", hp: 3 })],
  [/^cura completa$/, () => ({ op: "heal", who: "self", hp: 5, cap: 5 })],
  [/^cura (\d) ps dell'utilizzatore$/, (m) => ({ op: "heal", who: "self", hp: Number(m[1]) })],
  [/^(se ha successo, )?(spendi|consuma) 1 punto volontà( per (?:attivar\w+|attivalo)( l'effetto)?)?$/, (_, fx) => { for (const e of fx.effects) if (e.op === "heal" || e.op === "terrain" || e.op === "each_round") e.will = true; }],
  [/sole cocente.*questa mossa diventa cura completa$/, (_, fx) => { for (const e of fx.effects) if (e.op === "heal") e.weather = true; }],
  [/(riducono la cura a 1 ps|questa mossa è cura minore e cura solo 1 ps)$/, () => {}],
  [/^gli effetti di questa mossa si attivano all'inizio del prossimo round$/, (_, fx) => { for (const e of fx.effects) if (e.op === "heal") e.next = true; }],
  [/^se l'utilizzatore viene scambiato, questa mossa curerà chiunque prenda il suo posto$/, () => {}],
  [/^(?:l'utilizzatore si cura di|cura di|l'utilizzatore e alleati a portata si curano) 1 ps (?:l'utilizzatore )?alla fine di ogni round$/, () => ({ op: "each_round", hp: 1, will: true })],
  [/^l'utilizzatore recupera ps pari alla metà del danno inflitto/, () => ({ op: "drain" })],
  [/^quelli afflitti non possono recuperare ps$/, () => ({ op: "no_heal" })],

  // ---- damage ----
  [/^danno fisso$/, () => {}],
  [/^(?:infliggi|questa mossa infligge sempre) (\d) dann[oi] (?:di tipo \w+|neutral[ei])(?: al bersaglio)?$/, (m, fx) => { fx.fixed = Number(m[1]); if (/neutral/.test(m[0])) fx.neutral = true; }],
  [/^ignora le difese, campo di forza, mosse tipo scudo/, (_, fx) => { fx.ignore_defence = fx.ignore_shield = true; }],
  [/^questa mossa infligge danno neutrale$/, (_, fx) => { fx.neutral = true; }],
  [/^tira dadi (per i danni|di danno) (di )?tipo \w+ a seconda del rango dell'utilizzatore/, (_, fx) => { fx.dice = "rank"; }],
  [/^tira dadi di danno tipo \w+ pari a metà dei ps rimanenti del bersaglio$/, (_, fx) => { fx.dice = "half_left"; }],
  [/^tira dadi danno di tipo \w+ pari alla differenza tra ps/, (_, fx) => { fx.dice = "difference"; }],
  [/^(fino a un massimo di 10 dadi|fino a \d+ dadi possono essere aggiun[tg]i in questo modo|il danno inflitto con questa mossa non può ridurre i ps del bersaglio al di sotto)/, () => {}],
  [/ultima mossa.*(fisica o speciale|mossa fisica|mossa speciale)$/, (m, fx) => { fx.dice = m[1] === "fisica o speciale" ? "last_any" : m[1] === "mossa fisica" ? "last_physical" : "last_special"; }],
  [/^(per i danni, )?tira (un numero di )?dadi pari all'ultima riserva di danni/, () => {}],
  [/^questa mossa utilizza la difesa del bersaglio al posto della difesa speciale/, (_, fx) => { fx.uses_defence = true; }],
  [/^questa mossa infligge sempre danno super efficace contro il bersaglio$/, (_, fx) => { fx.always_super = true; }],
  [/^i pokémon di tipo (\w+) ricevono danno super-efficace da questa mossa$/, (m, fx) => { fx.super_on = typesIn(m[1]!); }],
  [/^questa mossa è sempre considerata brutto colpo/, (_, fx) => { fx.always_crit = true; }],
  [/^il danno di questa mossa non può ridurre i ps del bersaglio sotto 1 ps$/, (_, fx) => { fx.spares = true; }],
  [/^se il tiro di precisione fallisce, tira (\d) dadi di danno neutrale contro l'utilizzatore/, (m, fx) => { fx.miss_dice = Number(m[1]); }],
  [/^l'utilizzatore sviene$/, () => ({ op: "faint" })],
  [/^non ha effetto$/, () => ({ op: "none" })],
  [/^(questa mossa ignora gli effetti di qualsiasi mossa tipo scudo|ignora ogni riparo, tipo scudo|ignora la presenza di ripari)/, (_, fx) => { fx.ignore_shield = true; }],

  // ---- extra dice ----
  [/per ogni ps mancante dell'utilizzatore$/, (_, fx) => { fx.bonus.push({ when: "lost_hp", dice: 1, max: 5 }); }],
  [/aggiungi (\d) dadi.*se il bersaglio ha già subito danni dall'utilizzatore in questo round$/, (m, fx) => { fx.bonus.push({ when: "hit_it", dice: Number(m[1]) }); }],
  [/aggiungi (\d) dadi.*se l'utilizzatore ha già ricevuto dei danni dal bersaglio questo round$/, (m, fx) => { fx.bonus.push({ when: "hit_by_it", dice: Number(m[1]) }); }],
  [/^se l'utilizzatore ha subito danni dal bersaglio in questo turno aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "hit_by_it", dice: Number(m[1]) }); }],
  [/^se l'utilizzatore ha già ricevuto del danno durante questo round, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "hurt", dice: Number(m[1]) }); }],
  [/^se il bersaglio ha (?:già )?una condizione di stato attiva, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "status", dice: Number(m[1]) }); }],
  [/^se il bersaglio è già avvelenato, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "poisoned", dice: Number(m[1]) }); }],
  [/^se il bersaglio è paralizzato, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "paralysed", dice: Number(m[1]) }); }],
  [/^aggiungi (\d) dadi.*se il bersaglio ha metà o meno dei suoi ps$/, (m, fx) => { fx.bonus.push({ when: "half", dice: Number(m[1]) }); }],
  [/per ogni punto su destrezza in più rispetto all'avversario$/, (_, fx) => { fx.bonus.push({ when: "faster", dice: 1, max: 4 }); }],
  [/per ogni punto in più che il bersaglio possiede in destrezza rispetto all'utilizzatore$/, (_, fx) => { fx.bonus.push({ when: "slower", dice: 1, max: 5 }); }],
  [/^se c'è un effetto meteo in campo, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "weather", dice: Number(m[1]) }); }],
  [/^il tipo di questa mossa cambia a seconda del meteo$/, (_, fx) => { fx.tags.push("meteo"); }],
  [/^sole cocente\/fuoco, pioggia\/acqua/, () => {}],
  [/^se meteo neve è attivo aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "snow", dice: Number(m[1]) }); }],
  [/^se il bersaglio possiede uno strumento tenuto, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "holds", dice: Number(m[1]) }); }],
  [/^se l'utilizzatore ha uno strumento tenuto, riduce di (\d) i dadi/, (m, fx) => { fx.bonus.push({ when: "bare_hands", dice: Number(m[1]) }); }],
  [/^se l'utilizzatore possiede già un problema di stato aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "own_status", dice: Number(m[1]) }); }],
  [/aggiungi (?:1 dado|fino a 7 dadi) alla riserva di danni di questa mossa per ogni aumento degli attributi/, (_, fx) => { fx.bonus.push({ when: "boosts", dice: 1, max: 7 }); }],
  [/^aggiungi (\d) dadi.*se l'utilizzatore ha fallito il tiro di precisione nell'ultima mossa/, (m, fx) => { fx.bonus.push({ when: "missed", dice: Number(m[1]) }); }],
  [/per ogni punto felicità dell'utilizzatore/, (_, fx) => { fx.bonus.push({ when: "happiness", dice: 1, max: 5 }); }],
  [/^se c'è un campo di forza sul lato del campo del bersaglio, distruggilo ed aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "screen", dice: Number(m[1]) }); }],
  [/^aggiungi 1 dado extra nella riserva di danni di questa mossa per ogni volta che la usi$/, (_, fx) => { fx.bonus.push({ when: "repeat", dice: 1, max: 8 }); }],
  [/^questa mossa può essere usata molteplici volte nello stesso round$/, (_, fx) => { fx.again = 5; }],
  [/^azzera questo effetto quando l'utilizzatore utilizza un altra mossa/, () => {}],

  [/^aggiungi 1 dado extra (?:di danno|alla riserva d[ie]i? danni) per ogni 50kg (?:di peso )?(?:che (?:possiede|l'utilizzatore possiede) in più|dell'avversario)/, (m, fx) => { fx.bonus.push({ when: /più/.test(m[0]) ? "heavier" : "heavy", dice: 1, max: 4 }); }],
  [/^aggiungi fino a 7 dadi .*per ogni aumento di attributo che il bersaglio possiede$/, (_, fx) => { fx.bonus.push({ when: "their_boosts", dice: 1, max: 7 }); }],
  [/^se tutte (?:e )?5 le azioni hanno successo, aggiungi 1 dado extra/, (_, fx) => { fx.bonus.push({ when: "last_hit", dice: 1 }); }],
  [/^aggiungi 1 dado extra alla riserva di danni del terzo colpo$/, (_, fx) => { fx.bonus.push({ when: "last_hit", dice: 1 }); }],
  [/^se l'avversario ha la condizione sonno, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "asleep", dice: Number(m[1]) }); }],
  // Curling up first makes the rolling moves stronger: `curl` marks both sides of the pair.
  [/^(aumenta di 1 la potenza delle mosse .*|se il pokémon (ha usato|usa) la mossa .* la potenza base della mossa è 2)$/, (_, fx) => { fx.tags.push("curl"); }],

  // ---- field ----
  [/^attiva il meteo (.+)$/, (m) => {
    const kind = weatherIn(m[1]!);
    if (kind) return { op: "weather", kind };
    throw 0;
  }],
  [/^campo di forza$/, () => {}],
  [/^atti[vc]a un campo di forza contro (?:il|i) dann[oi] (speciale|fisic[oi])$/, (m) => ({ op: "screen", kind: m[1] === "speciale" ? "speciale" : "fisica" })],
  [/^i bersagli colpiti sono immuni a tutti i problemi e condizioni di stato$/, () => ({ op: "screen", kind: "stati" })],
  [/^gli attributi e i tratti dei bersagli non possono essere ridotti$/, () => ({ op: "screen", kind: "nebbia" })],
  [/^(i problemi e le condizioni di stato precedentemente inflitti rimangono attivi|gli attributi e i tratti precedentemente ridotti restano)$/, () => {}],
  [/^trappole all'entrata in campo$/, () => {}],
  [/^gli avversari che entrano in campo sono avvelenati$/, () => ({ op: "hazard", kind: "fielepunte" })],
  [/^tira 1 dado opportunità, se ha successo, sono invece gravemente avvelenati$/, () => {}],
  [/^i pokémon che entrano all'interno della lotta ricevono 1 danno neutrale$/, () => ({ op: "hazard", kind: "punte" })],
  [/^i pokémon che entrano in lotta subiscono 1 danno di/, () => ({ op: "hazard", kind: "rocce" })],
  [/^riduce di 1 la destrezza degli avversari che entrano nel campo di lotta$/, () => ({ op: "hazard", kind: "rete" })],
  [/^i pokémon con immunità al?l?e?(?: mosse(?: di)? tipo)? terra non sono colpiti$/, () => {}],
  [/^le mosse (?:fisiche e speciali di tipo (\w+)|di tipo (\w+) fisiche (?:&|e) speciali) hanno potenza 0$/, (m) => ({ op: "mute", type: typesIn(m[1] ?? m[2]!)[0]! })],
  [/^i pokémon deboli alle mosse (di )?tipo \w+ non ricevono danno super efficace da esse$/, () => {}],
  [/^pokémon senza immunità al tipo terra verranno curati dalla condizione sonno$/, () => {}],
  [/^i pokémon senza immunità alla terra non possono utilizzare mosse con reazione/, () => {}],
  [/^aggiungi 1 (?:dado extra|dado danno extra) ?(alla riserva di danni|di danno|) (di|a) tutte le mosse fisiche (e|&) speciali di( tipo (erba|elettro|psico))?/, (_, fx) => { fx.tags.push("terreno"); }],
  [/tutti quelli in campo dal lato dell'utilizzatore si curano di 1 ps$/, () => ({ op: "terrain", kind: "erboso" })],
  [/^tutti i problemi e condizioni di stato sono curati e non possono più essere inflitte$/, () => ({ op: "terrain", kind: "nebbioso" })],
  [/^rimuov[ei] (?:le|tutti i campi di forze?,) trappole all'entrata in campo.*?(dall'utilizzatore e il suo lato di campo|dal campo di lotta)$/, (m) => ({ op: "sweep", who: m[1]!.startsWith("dall'") ? "self" : "all" })],
  [/^rimuovi tutti i campi di forze, trappole/, () => ({ op: "sweep", who: "all" })],

  // ---- held in place, seeds ----
  [/^danno continuo$/, () => ({ op: "trap" })],
  [/^blocca$/, () => ({ op: "block" })],
  [/^blocca sia l'utilizzatore che il bersaglio$/, () => ({ op: "block" })],
  [/^alla fine di ogni round, tira 2 dadi di danno neutrale contro il bersaglio, ignora le difese$/, () => ({ op: "leech" })],
  [/^(l'utilizzatore si cura del danno fatto|i pokémon di tipo erba sono immuni a questo effetto)$/, () => {}],
  [/^sostituzione dell'(utilizzatore|avversario)$/, (m) => ({ op: "switch", who: m[1] === "utilizzatore" ? "self" : "foe" })],
  [/^contro i pokémon selvatici, può terminare la lotta$/, () => {}],

  // ---- what the other may do ----
  [/^(l'avversario|il bersaglio|i bersagli colpiti) non (può|possono) schivare( le mosse( eseguite dall'utilizzatore| dell'utilizzatore)?)?$/, () => ({ op: "seen" })],
  [/^le mosse di tipo psico dell'utilizzatore ignorano l'immunità del il bersaglio non può schivare/, () => ({ op: "seen" })],
  [/^l'utilizzatore ignora l'immunità/, (_, fx) => { for (const e of fx.effects) if (e.op === "seen") e.ghost = true; }],
  [/^l'utilizzatore può effettuare fino a 5 (azioni )?schivat[ae] per round$/, () => ({ op: "agile" })],
  [/^il bersaglio non può eseguire mosse di supporto/, () => ({ op: "taunt" })],
  [/^il bersaglio non può utilizzare nessuna mossa che ha utilizzato durante l'ultimo round$/, () => ({ op: "torment" })],
  [/^inibisci l'ultima mossa eseguita dal bersaglio$/, () => ({ op: "disable" })],
  [/mossa alla volta può essere inibita$/, () => {}],
  [/^riduce di (\d) la volontà del bersaglio$/, (m) => ({ op: "will", by: -Number(m[1]) })],
  [/^annulla ogni effetto che ha ottenuto spendendo punti volontà$/, () => {}],
  [/^il bersaglio sarà ultimo nell'ordine dell'iniziativa$/, () => ({ op: "initiative", last: true })],
  [/^se usato nuovamente, il bersaglio precedente tornerà/, () => {}],
  [/^nega ogni effetto che l'abilità del bersaglio potrebbe avere$/, () => ({ op: "ability", what: "off" })],

  // ---- prepared ----
  [/^aggiungi (\d) dadi alla riserva di danni della prossima mossa offensiva di tipo (\w+) dell'utilizzatore$/, (m) => ({ op: "charge_type", type: typesIn(m[2]!)[0]!, dice: Number(m[1]) })],
  [/^la prossima mossa dell'utilizzatore ha (\d) successesi? automatici/, (m) => ({ op: "lock", successes: Number(m[1]) })],
  [/^l'utilizzatore ha (\d) successi automatici/, (m) => ({ op: "lock", successes: Number(m[1]) })],
  [/^questa mossa funziona solo il primo round/, (_, fx) => { fx.first_round = true; }],
  [/^dal secondo round in poi fallisce automaticamente$/, () => {}],
  [/^se l'utilizzatore non è addormentato, questa mossa fallisce$/, (_, fx) => { fx.asleep = true; }],
  [/^permette l'utilizzo delle mosse/, (_, fx) => { fx.tags.push("accumulo"); }],
  [/^l'utilizzatore deve aver utilizzato precedentemente la mossa ["“](.+?)["”], altrimenti questa mossa fallisce$/, (m, fx) => { fx.needs = m[1]!; }],

  // ---- held items ----
  [/^l'utilizzatore ruba lo strumento tenuto d[ea]l bersaglio$/, () => ({ op: "item", what: "steal" })],
  [/^se l'utilizzatore (?:possiede|possedeva) già uno strumento tenuto, questo effetto fallisce$/, () => {}],
  [/^(in seguito )?il bersaglio perde (lo|il proprio) strumento tenuto$/, () => ({ op: "item", what: "drop" })],
  [/^distrugge gli strumenti tenuti dei bersagli colpiti$/, () => ({ op: "item", what: "drop" })],
  [/^non ha effetto sugli oggetti per trasformazioni/, () => {}],
  [/^l'utilizzatore e il bersaglio si scambiano i propri strumenti tenuti$/, () => ({ op: "item", what: "swap" })],
  [/^se solo uno dei pokémon possiede uno strumento/, () => {}],
  [/^l'utilizzatore dà il suo strumento tenuto al bersaglio$/, () => ({ op: "item", what: "give" })],
  [/^non può essere utilizzata se il bersaglio sta tenendo uno strumento/, () => {}],
  [/^se il bersaglio (pokémon )?sta tenendo una bacca, (l'utilizzatore la mangia|aggiungi 1 dado)/, (m, fx) => {
    if (m[2]!.startsWith("agg")) fx.bonus.push({ when: "holds", dice: 1 });
    return { op: "item", what: "eat" };
  }],
  [/^l'utilizzatore inoltre mangia la bacca/, () => {}],

  [/^tutte le mosse fisiche e speciali dell'utilizzatore ora possiedono l'effetto aggiuntivo ["“]critico elevato["”]$/, () => ({ op: "focus" })],
  [/^se un avversario danneggia l'utilizzatore con una mossa fisica o speciale nello stesso round/, () => ({ op: "rage" })],
  [/^ogni incremento degli attributi dell'utilizzatore passa al pokémon successivo$/, () => ({ op: "baton" })],
  [/^l'utilizzatore non può incrementare i propri attributi fino alla fine/, () => {}],
  [/^copia tutti i problemi di stato dell'utilizzatore e li infligge al bersaglio$/, () => ({ op: "hand_over" })],
  [/^in seguito, cura l'utilizzatore da qualsiasi problema di stato$/, () => {}],
  [/^dopo aver inflitto i danni, cura il bersaglio dalla paralisi$/, () => ({ op: "cure", who: "foe", what: ["paralisi"] })],
  [/^sveglia l'avversario dopo aver inflitto danni$/, () => ({ op: "cure", who: "foe", what: ["sonno"] })],
  [/^questo effetto bersaglia il campo di lotta: i pokémon vengono curati dalla condizione sonno$/, () => ({ op: "cure", who: "all", what: ["sonno"] })],
  [/^(l'utilizzatore ottiene|il bersaglio diventa) immun(?:ità|e) (?:contro le|alle) mosse di tipo terra$/, (m) => ({ op: "ground", immune: true, who: m[1]!.startsWith("l'") ? "self" : "foe" })],
  [/^rimuov[ei] l'immunità (del bersaglio|dell'utilizzatore|alle mosse di tipo terra a tutti).*?(to(po)? terra|tipo terra)?/, (m) => ({ op: "ground", immune: false, who: m[1] === "del bersaglio" ? "foe" : m[1] === "dell'utilizzatore" ? "self" : "all" })],
  [/^le mosse di tipo psico dell'utilizzatore ignorano l'immunità del tipo buio$/, () => {}],
  [/^(l'utilizzatore è ora vulnerabile a pestone|i bersagli sotto gli effetti di ["“]minimizzato["”] sono vulnerabili)$/, (_, fx) => { fx.tags.push("minimo"); }],
  // Two foes at least are needed for these: nothing changes one against one.
  [/^(dopo aver inflitto il danno, l'utilizzatore può tirare 1 dado di danno tipo fuoco contro altri due bersagli|se l'utilizzatore e un alleato sono in grado di utilizzare coro|se lo fanno, aggiungi 3 dadi|aggiungi 2 dadi extra alla riserva di danni di questa mossa per ogni pokémon alleato)/, () => {}],

  // ---- types ----
  [/^cambia il tipo principale dell'utilizzatore con uno casuale$/, () => ({ op: "types", who: "self", random: true })],
  [/^cambia il tipo del bersaglio in/, (_, fx) => { fx.tags.push("tipo"); }],
  [/^aggiunge il tipo (\w+) al tipo del bersaglio( se il pokémon ha già un terzo tipo, viene sostituito)?$/, (m) => ({ op: "types", who: "foe", add: typesIn(m[1]!)[0]! })],
  [/^se il pokémon ha già un terzo tipo, viene sostituito$/, () => {}],

  // ---- shields ----
  [/^riduce (\d) danni che (l'utilizzatore|i bersagli) ricevereb/, (m, fx) => { fx.shield = { ...shield(fx), reduce: Number(m[1]) }; }],
  [/^nega gli effetti aggiuntivi/, (_, fx) => { fx.shield = { ...shield(fx), plain: true }; }],
  [/^se una mossa fisica o speciale causerebbe lo svenimento dell'utilizzatore/, (_, fx) => { fx.shield = { ...shield(fx), endure: true }; }],
  [/^l'effetto si riattiva al prossimo turno dell'utilizzatore$/, () => {}],
  [/^se l'avversario (?:ha )?(?:usa|usato|utilizza|utilizzato) una mossa (?:fisica da mischia|da mischia fisica)(?: contro l'utilizzatore)?, (.+)$/, (m, fx) => {
    const s = shield(fx);
    const t = m[1]!;
    const dice = /^tira (\d) dadi di danno neutrale/.exec(t);
    if (dice) s.contact_dice = Number(dice[1]);
    else if (/^riduce di 2|viene ridotta di 2$/.test(t)) s.contact.push({ op: "boost", who: "foe", stats: statsIn(t), by: -2 });
    else {
      const w = STATUS_WORDS.find(([re]) => re.test(t));
      if (!w) throw 0;
      s.contact.push({ op: "status", who: "foe", status: w[1], degree: 1 });
    }
    fx.shield = s;
  }],
];
const shield = (fx: MoveFx) => fx.shield ?? { reduce: 0, plain: false, endure: false, contact: [], contact_dice: 0 };

/** Sentences about life outside battle, or left to whoever runs the table: nothing to apply here. */
const ASIDE = /^(fuori dall?a? |al di fuori |fuori dal combatt|vedi |puoi scegliere un altro bersaglio|le mosse esclusive non possono|dimezza |alla fine della lotta|la bacca può essere|la fuga|single target|ranged|projectile)|discrezione del narratore|non può essere curato per le prossime/;

function sentences(text: string): string[] {
  return text
    .replace(/\((?:[^()]|\([^()]*\))*\)/g, " ")
    // "pag. 545", "Dif. Sp." do not end a sentence.
    .replace(/\bpag\.\s*/gi, "pag ").replace(/Dif\. Sp\./gi, "Difesa Speciale")
    .split(/(?<=[.!])\s*(?=[*\p{Lu}]|l’Utilizz|in seguito)|\n+(?=[*])/u)
    .map((s) => s.replace(/^\s*[*\-–]\s*/, "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, ""))
    .filter(Boolean);
}

export function moveFx(m: Pick<MoveEntry, "effect" | "category" | "power" | "accuracy" | "name" | "type">): MoveFx {
  const fx: MoveFx = {
    target: "foe", area: false, many: null, or_ally: false, ranged: m.category.startsWith("speciale"), tags: [], low: 0, sharp: false, sure: false, lethal: false, reaction: null, late: null, only_reaction: false,
    repeat: 1, charge: null, finds: [], recharge: false, frenzy: false, recoil: false, ignore_defence: false, ignore_shield: false, shield: null, fixed: null, neutral: false, dice: null,
    uses_defence: false, always_super: false, super_on: [], always_crit: false, spares: false, bonus: [], first_round: false, asleep: false, again: 1, needs: null, miss_dice: 0, rounds: 0,
    effects: [], manual: [],
  };
  for (const s of sentences(m.effect)) {
    const t = plain(s);
    if (ASIDE.test(t)) continue;
    const known = RULES.some(([re, f]) => {
      const hit = re.exec(t);
      if (!hit) return false;
      try {
        const out = f(hit, fx);
        if (out) fx.effects.push(...(Array.isArray(out) ? out : [out]));
        return true;
      } catch (e) {
        if (e === 0) return false;
        throw e;
      }
    });
    if (!known) fx.manual.push(s);
  }
  if (fx.tags.includes("terreno") && !fx.effects.some((e) => e.op === "terrain")) fx.effects.push({ op: "terrain", kind: m.type === "psico" ? "psichico" : m.type === "elettro" ? "elettrico" : "erboso" });
  // "Changes the target's type into" the drawing of a type: the move's own.
  if (fx.tags.includes("tipo")) fx.effects.push({ op: "types", who: "foe", set: m.type as PkType });
  // An icon said that the target cannot leave; in words only how long it lasts.
  if (m.category === "supporto" && !fx.effects.length && !fx.manual.length && !fx.shield && fx.rounds === SCENE) fx.effects.push({ op: "block" });
  return fx;
}

export type Coverage = "automatica" | "parziale" | "manuale";
/** How much of a move the server does by itself. */
export function coverage(m: Pick<MoveEntry, "category" | "accuracy" | "damage">, fx: MoveFx): Coverage {
  const rolls = !!m.accuracy.traits?.length && !!m.accuracy.skills?.length;
  const hits = m.category !== "supporto" && (/^[\p{L}/]+\s*\+\s*\d/u.test(m.damage) || fx.fixed !== null || fx.dice !== null);
  const does = hits || fx.effects.length > 0 || fx.shield !== null;
  if (!rolls || !does || (m.category !== "supporto" && !hits)) return "manuale";
  return fx.manual.length ? "parziale" : "automatica";
}

// ---------- abilities and held items ----------

/** What an ability or a held item changes; everything is optional. */
export interface Passive {
  /** Attributes raised by the ability while something holds. */
  /** Attributes up the first time someone lowers one of its own. */
  spite?: { stats: Stat[]; by: number };
  boost?: { stats: Stat[]; by: number; weather?: Weather[]; status?: boolean; terrain?: Terrain }[];
  /** First time (or up to `max` times) it is hit by one of these types: attributes up, or one more die to its own moves of that type. */
  when_hit?: { types: PkType[]; stats: Stat[]; by: number; max: number; dice?: boolean; category?: "fisica" };
  immune?: PkType[];
  absorbs?: boolean;
  immune_status?: Status[] | "tutti";
  immune_weather?: Weather[] | "tutti";
  immune_tags?: string[];
  pinch?: PkType;
  dice?: { types?: PkType[]; tags?: string[]; power?: number; stab?: boolean; recoil?: boolean; contact?: boolean; physical?: boolean; weather?: Weather; multi?: boolean; by: number }[];
  less?: { types?: PkType[]; tags?: string[]; category?: "fisica"; strong?: boolean; by: number }[];
  contact?: { chance: number; status?: Status[]; degree?: number; hp?: number; boost?: { stats: Stat[]; by: number } };
  touch?: { chance: number; status: Status };
  enter?: { foe?: { stats: Stat[]; by: number }; weather?: Weather; terrain?: Terrain; halve_will?: boolean };
  survives?: boolean;
  no_crit?: boolean;
  crit_dice?: number;
  sharp?: boolean;
  low?: number;
  low_dice?: number;
  multi_accuracy?: number;
  chance?: number;
  blurred?: number;
  no_blur?: boolean;
  no_recoil?: boolean;
  no_chance?: boolean;
  keeps?: Stat[] | "tutti";
  pierces?: boolean;
  agile?: Weather[];
  each_round?: { stats?: Stat[]; max?: number; hp?: number; weather?: Weather[]; cure?: number; total?: number };
  knock_out?: Stat[];
  will?: number;
  strength_by_rank?: boolean;
  ghosts?: boolean;
  sun_veil?: boolean;
  quick?: boolean;
  free?: boolean;
  strong_plus?: number;
  initiative?: number;
  ends?: number;
}

const list = (t: string): PkType[] => typesIn(t);
type AbilityRule = [RegExp, (m: RegExpExecArray) => Passive];
const STORM: Record<string, Weather[]> = { sole: ["sole"], pioggia: ["pioggia"], sabbia: ["sabbia"], neve: ["bufera", "neve"], bufera: ["bufera", "neve"] };
const wx = (t: string) => STORM[weatherIn(t) ?? ""] ?? [];

const ABILITY: AbilityRule[] = [
  [/(?:mentre|finché) il meteo (.+?) è attivo, aumenta di (\d) (.+?) di questo pokémon/, (m) => ({ boost: [{ stats: statsIn(m[3]!), by: Number(m[2]), weather: wx(m[1]!) }] })],
  [/(?:mentre|finché) è (?:affetto|afflitto) da un problema di stato.*?aumenta di (\d) (la forza|la destrezza|lo speciale)/, (m) => ({ boost: [{ stats: statsIn(m[2]!), by: Number(m[1]), status: true }] })],
  [/la prima volta che questo pokémon viene colpito da una mossa di tipo (\w+), aggiungi 1 dado extra/, (m) => ({ when_hit: { types: list(m[1]!), stats: [], by: 1, max: 1, dice: true } })],
  [/(la prima volta|quando) (?:che )?questo pokémon (?:viene|è) colpito da (?:una mossa|mosse) di tipo (.+?)(?:, o se.+?)?, aumenta di (\d) (.+?)(?:\.|$)/, (m) => ({ when_hit: { types: list(m[2]!), stats: statsIn(m[4]!), by: Number(m[3]), max: m[1] === "quando" ? 3 : 1 } })],
  [/la prima volta che questo pokémon viene colpito da una mossa fisica, aumenta di 1 la sua destrezza/, () => ({ when_hit: { types: [], stats: ["destrezza"], by: 1, max: 1, category: "fisica" } })],
  [/(?:non subisce danno dalle mosse|è immune alle mosse|è immune ai danni|è immune al danno causato dalle mosse) di tipo (\w+)/, (m) => ({ immune: list(m[1]!) })],
  [/le mosse di tipo (\w+) non infliggono dann[oi] a questo pokémon/, (m) => ({ immune: list(m[1]!) })],
  [/puoi curarlo di 1 ps invece che subire danni/, () => ({ absorbs: true })],
  [/penalità da dolore non riduce i successi .*?delle mosse di tipo (\w+) dell'utilizzatore/, (m) => ({ pinch: list(m[1]!)[0]! })],
  [/aggiungi 1 dado extra alla ri\w+ di danno di tutte le mosse fisiche e speciali con potenza 1 o 2/, () => ({ dice: [{ power: 2, by: 1 }] })],
  [/che condivide il proprio tipo, aggiungi 1 dado extra/, () => ({ dice: [{ stab: true, by: 1 }] })],
  [/aggiungi (\d) dad[oi](?: extra)? alla riserva di danno (?:di tutte le|delle) mosse di tipo (pugno|morso|taglio|suono|proiettile)/, (m) => ({ dice: [{ tags: [m[2]!], by: Number(m[1]) }] })],
  [/aggiungi 1 dado extra alla riserva di danno di tutte le mosse fisiche da mischia/, () => ({ dice: [{ contact: true, by: 1 }] })],
  [/mossa con contraccolpo come effetto aggiuntivo, aggiungi 2 dadi/, () => ({ dice: [{ recoil: true, by: 2 }] })],
  [/le mosse fisiche di questo pokémon hanno bassa precisione 1 aggiuntiva, e aggiungono 2 dadi/, () => ({ dice: [{ physical: true, by: 2 }], low: 1 })],
  [/mossa fisica o speciale di tipo terra, acciaio o roccia, aggiungi 1 dado/, () => ({ dice: [{ types: ["terra", "acciaio", "roccia"], weather: "sabbia", by: 1 }] })],
  [/aggiungi 3 dadi extra al tiro di precisione di tutte le azioni doppie, triple o successive/, () => ({ multi_accuracy: 3 })],
  [/aggiungi 2 dadi extra alla riserva di precisione di tutte le mosse con bassa precisione/, () => ({ low_dice: 2 })],
  [/aggiungi 2 dadi opportunità alle mosse di questo pokémon/, () => ({ chance: 2 })],
  [/riduc[ie] di (\d) (?:tutti i danni|il danno subito|il danno inflitto a questo pokémon) d[ae]lle mosse di tipo (proiettile)/, (m) => ({ less: [{ tags: [m[2]!], by: Number(m[1]) }] })],
  [/riduci di (\d) il danno (?:subito da|inflitto a questo pokémon dalle) mosse di tipo ([\w ]+)/, (m) => ({ less: [{ types: list(m[2]!), by: Number(m[1]) }] })],
  [/ridue di 2 il danno che questo pokémon subisce dalle mosse fisiche/, () => ({ less: [{ category: "fisica", by: 2 }, { types: ["fuoco"], by: -2 }] })],
  [/(?:danni super efficaci|mossa super efficace).*?riduc[ei] di 1 il danno totale/, () => ({ less: [{ strong: true, by: 1 }] })],
  [/mossa fisica da mischia,.*?tira (\d) dadi opportunità per (avvelenare, paralizzare o addormentare)/, (m) => ({ contact: { chance: Number(m[1]), status: ["veleno", "paralisi", "sonno"] } })],
  [/colpit[oa] da una mossa fisica da mischia,.*?tira (\d) dad[oi] opportunità per (.+?)(?:\.|$)/, (m) => {
    const w = STATUS_WORDS.find(([re]) => re.test(m[2]!));
    return w ? { contact: { chance: Number(m[1]), status: [w[1]], degree: Number(/(\d)° grado/.exec(m[2]!)?.[1] ?? 1) } } : {};
  }],
  [/mossa fisica da mischia, riduci di 1 la destrezza di quel pokémon/, () => ({ contact: { chance: 0, boost: { stats: ["destrezza"], by: -1 } } })],
  [/mossa fisica da mischia, scegli uno: - infliggi 1 danno neutrale/, () => ({ contact: { chance: 0, hp: 1 } })],
  [/colpisce un avversario con una mossa fisica da mischia, tira (\d) dadi opportunità per avvelenarlo/, (m) => ({ touch: { chance: Number(m[1]), status: "veleno" } })],
  [/entra in campo, riduce di 1 la forza di tutti gli avversari/, () => ({ enter: { foe: { stats: ["forza"], by: -1 } } })],
  [/entra in campo, (?:inizia|attiva) automaticamente il meteo ["“](.+?)["”]/, (m) => (weatherIn(m[1]!) ? { enter: { weather: weatherIn(m[1]!)! } } : {})],
  [/entra in campo, .*?mossa campo (erboso|elettrico|psichico|nebbioso)/, (m) => ({ enter: { terrain: m[1] as Terrain } })],
  [/spendono metà .*?dei loro punti volontà rimanenti/, () => ({ enter: { halve_will: true } })],
  [/la prima volta che questo pokémon finirebbe a 0 ps.*?rimarrà invece a 1 ps/, () => ({ survives: true })],
  [/brutto colpo.*?non ottiene dadi (?:di danno )?bonus/, () => ({ no_crit: true })],
  [/otterrà 3 dadi bonus alla riserva di danno/, () => ({ crit_dice: 3 })],
  [/avranno ["“]critico elevato["”] come effetto aggiuntivo/, () => ({ sharp: true })],
  [/ignora gli effetti di mosse, strumenti o abilità che rimuoverebbero successi dai suoi tiri di precisione/, () => ({ no_blur: true })],
  [/non riceve danni da contraccolpo/, () => ({ no_recoil: true })],
  [/non è influenzato da alcun effetto innescato dai dadi opportunità/, () => ({ no_chance: true })],
  [/gli altri pokémon non possono aumentare o ridurre gli attributi/, () => ({ keeps: "tutti" })],
  [/(?:non possono ridurre la forza|la difesa di questo pokémon non può essere ridotta)/, (m) => ({ keeps: m[0].includes("forza") ? ["forza"] : ["difesa"] })],
  [/ignora tutte le mosse scudo, campi di forza/, () => ({ pierces: true })],
  [/il meteo (.+?) è attivo, questo pokémon può usare la manovra (?:di )?schivata fino a 5 volte/, (m) => ({ agile: wx(m[1]!) })],
  [/immune (?:al|ai) dann[oi] (?:causat[oi] )?(?:d[ae]lla) (tempesta di sabbia|bufera)/, (m) => ({ immune_weather: wx(m[1]!) })],
  [/non subisce danni a causa dei meteo bufera o tempesta di sabbia/, () => ({ immune_weather: ["bufera", "sabbia"], immune_tags: ["polvere"] })],
  [/nega gli effetti delle condizioni meteo su questo pokémon/, () => ({ immune_weather: "tutti" })],
  [/immune al danno e agli effetti aggiuntivi di tutte le mosse di tipo suono/, () => ({ immune_tags: ["suono"] })],
  [/(?:è|sono) immun[ei] (?:al problema di stato|allo stato|alla condizione di stato|alla condizione|al) ["“]?(paralisi|sonno|infatuazione|confusione)/, (m) => ({ immune_status: [STATUS_WORDS.find(([re]) => re.test(m[1]!))![1]] })],
  [/immune ad ogni grado di bruciatura/, () => ({ immune_status: ["bruciatura"] })],
  [/immune (?:al|all'|ad ogni) ?(?:problema di stato )?(?:avvelenamento|veleno)/, () => ({ immune_status: ["veleno", "intossicazione"] })],
  [/immune (?:al|allo) ?(?:problema di stato |stato )?congelamento/, () => ({ immune_status: ["congelamento"] })],
  [/punti volontà di questo pokémon aumenta permanentemente di 1, e non può tentennare/, () => ({ will: 1, immune_status: ["tentennamento"] })],
  [/alla fine del round, aumenta di 1 la destrezza di questo pokémon, fino ad un massimo di 3/, () => ({ each_round: { stats: ["destrezza"], max: 3 } })],
  [/alla fine del round, se questo pokémon ha un problema\/condizione di stato, tira 3 dadi opportunità per curarlo/, () => ({ each_round: { cure: 3 } })],
  [/at the end of the round, if this pokémon has a status ailment or condition, roll 3 chance dice/, () => ({ each_round: { cure: 3 } })],
  [/quando il meteo ["“]pioggia["”] è attivo, questo pokémon cura tutti i propri problemi/, () => ({ each_round: { cure: 99, weather: ["pioggia"] } })],
  [/il meteo (.+?) è attivo, questo pokémon (?:può guarire|recupera) 1 ps alla fine/, (m) => ({ each_round: { hp: 1, weather: wx(m[1]!) } })],
  [/la prima volta che un (?:avversario riduce un attributo\/tratto|attributo) di questo pokémon.*?aumenta di 2 (.+?)\./, (m) => ({ spite: { stats: statsIn(m[1]!), by: 2 } })],
  [/finché il meteo ["“]sole cocente["”] è attivo, questo pokémon non può subire problemi/, () => ({ sun_veil: true })],
  [/e subisci 1 danno alla fine di ogni round/, () => ({ each_round: { hp: -1, weather: ["sole"] } })],
  [/sviene a causa di una mossa di questo pokémon, aumenta di 1 la sua (forza)/, () => ({ knock_out: ["forza"] })],
  [/la forza di questo pokémon aumenta permanentemente a seconda del rango/, () => ({ strength_by_rank: true })],
  [/può colpire i pokémon di tipo spettro con mosse di tipo normale e lotta/, () => ({ ghosts: true })],
  [/tutte le mosse di supporto usate da questo pokémon hanno ["“]reazione 1["”]/, () => ({ quick: true })],
  [/questo pokémon non può essere bloccato/, () => ({ free: true })],
  [/sviene per una mossa fisica da mischia, l'utilizzatore di quell'attacco subisce 2 danni/, () => ({ ends: 2 })],
];

const ITEM: AbilityRule[] = [
  [/aggiungi 1 dado extra alla riserva di danno delle mosse di tipo (\w+)/, (m) => ({ dice: [{ types: list(m[1]!), by: 1 }] })],
  [/le mosse superefficaci usate da questo pokémon infligge 1 danno extra/, () => ({ strong_plus: 1 })],
  [/la prima volta che l'utilizzatore finirebbe esausto a causa di una mossa, rimane invece con 1 ps/, () => ({ survives: true })],
  [/cura 1 danno alla fine del round\. si consuma dopo aver curato 3 danni/, () => ({ each_round: { hp: 1, total: 3 } })],
  [/tratti e attributi del portatore non possono essere diminuiti/, () => ({ keeps: "tutti" })],
  [/le mosse con effetti con dadi opportunità ricevono 2 dadi extra/, () => ({ chance: 2 })],
  [/infligge 1 danno a chi colpis/, () => ({ contact: { chance: 0, hp: 1 } })],
  [/immune agli effetti aggiuntivi delle mosse tipo polvere e ai danni della tempesta di sabbia/, () => ({ immune_tags: ["polvere"], immune_weather: ["sabbia"] })],
  [/aggiungi ["“]bassa precisione 1["”] alle mosse che bersagliano il portatore/, () => ({ blurred: 1 })],
  [/dado extra alla riserva di danno delle azioni doppie, triple e successive/, () => ({ dice: [{ multi: true, by: 1 }] })],
  [/aumenta l'iniziativa del portatore di (\d)/, (m) => ({ initiative: Number(m[1]) })],
];

function passive(text: string, rules: AbilityRule[]): Passive | null {
  const t = plain(text);
  const out: Passive = {};
  let any = false;
  for (const [re, f] of rules) {
    const m = re.exec(t);
    if (!m) continue;
    const p = f(m);
    if (Object.keys(p).length) any = true;
    // Two sentences may both speak of dice or of immunities.
    for (const [k, v] of Object.entries(p) as [keyof Passive, unknown][]) {
      const old = out[k];
      (out as Record<string, unknown>)[k] = Array.isArray(old) && Array.isArray(v) ? [...new Set([...old, ...v])] : v;
    }
  }
  return any ? out : null;
}
/** null: the engine does nothing with it, and says so. */
export const abilityFx = (a: Pick<AbilityEntry, "effect">) => passive(a.effect, ABILITY);
export const heldFx = (i: Pick<ItemEntry, "effect" | "description" | "held">) => (i.held ? passive(`${i.effect ?? ""} ${i.description}`, ITEM) : null);

/** What a medicine or a berry does when used. */
export interface Remedy {
  /** "doses": a bottle, one point of HP for each dose. */
  hp: number | "doses" | "all";
  cures: Status[];
  revives: boolean;
  /** Not bound by the most that can be healed in a round. */
  free: boolean;
}
const AILMENTS: Status[] = ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"];

export function remedy(i: ItemEntry): Remedy | null {
  const t = plain(i.effect ?? "");
  const out: Remedy = { hp: 0, cures: [], revives: false, free: false };
  if (dosesOf(i)) out.hp = "doses";
  else if (/^riprende coscienza/.test(t)) {
    out.revives = true;
    out.hp = /tutti i ps/.test(t) ? "all" : 1;
  } else if (/^recupero totale ps/.test(t)) {
    out.hp = "all";
    out.free = true;
    if (/status/.test(t)) out.cures = AILMENTS;
  } else {
    const n = /^(?:cura|recupera fino a) (\d+) (?:dann|ps)/.exec(t);
    if (n) out.hp = Number(n[1]);
    else if (/^cura/.test(t)) out.cures = /tutti i problemi/.test(t) ? AILMENTS : STATUS_WORDS.filter(([re]) => re.test(t)).map(([, s]) => s);
    if (out.cures.includes("veleno") && !/avvelenamento$/.test(t)) out.cures = [...new Set([...out.cures, "intossicazione" as const])];
  }
  return out.hp || out.cures.length || out.revives ? out : null;
}
