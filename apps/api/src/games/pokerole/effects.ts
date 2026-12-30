import { TYPES, type AbilityEntry, type ItemEntry, type MoveEntry } from "./data";
import { dosesOf } from "./table";
import type { PkType } from "./types";

// What a move, an ability or an item does in battle, read from its own text (docs/PIANO_POKEROLE.md, 4.4). The
// rulebook repeats the same sentences over and over, so a small grammar understands most of them, and the
// admin's corrections count without any code. What it does not understand is kept aside and said openly.

export type Stat = "forza" | "destrezza" | "speciale" | "vitalita" | "percezione" | "difesa" | "difesa_speciale" | "precisione";
export type Status = "bruciatura" | "paralisi" | "congelamento" | "veleno" | "intossicazione" | "sonno" | "confusione" | "tentennamento" | "infatuazione";
/** The last three are the great ones: nothing small takes their place. */
export type Weather = "sole" | "pioggia" | "sabbia" | "neve" | "bufera" | "desertico" | "temporale" | "vento";
export type Terrain = "erboso" | "elettrico" | "psichico" | "nebbioso";
export type Hazard = "punte" | "fielepunte" | "rocce" | "rete";
type Who = "self" | "foe" | "all";

/** What holds for everyone in the field for a while. */
export type FieldKind = "fortuna" | "braci" | "gravita" | "magica" | "mirabile" | "distorta" | "plasma";
/** One-off things that do not repeat elsewhere: each has its own few lines in the engine. */
export type Special =
  | "flip" | "swap_sides" | "snatch" | "swap_mods" | "swap_own" | "random_boost" | "raise_lowest" | "transform" | "copy_types" | "adapt" | "tea" | "recycle" | "eat"
  | "share_pain" | "restore" | "revive" | "block_all" | "clear_terrain" | "decoy" | "no_decoys" | "unveil" | "echo" | "first" | "place_type" | "place_status" | "cheer" | "hurt_self"
  | "perish" | "rancor" | "refund" | "recover_action" | "relieved" | "other_form" | "snare" | "peace" | "chef";
/** `if`: only when this holds, for that target or for how the move went. `mode`: only when this was the choice. */
export type Op = BaseOp & { if?: "poisoned" | "raised" | "ko" | "hit_by" | "all_hits"; mode?: string };
type BaseOp =
  | { op: "mark"; who: Who; key: string; text: string; n?: number }
  | { op: "special"; what: Special; who: Who }
  | { op: "field"; kind: FieldKind }
  | { op: "boost"; who: Who; stats: Stat[]; by: number; chance?: number; stack?: number; sun?: boolean; type?: PkType[] }
  | { op: "blur"; who: Who; by: number; chance?: number; front?: boolean }
  | { op: "status"; who: Who; status: Status; degree?: number; chance?: number }
  | { op: "heal"; who: Who; hp: number; cap?: number; will?: boolean; weather?: boolean; next?: boolean; full_on?: Terrain | Weather }
  | { op: "each_round"; hp: number; will: boolean }
  | { op: "drain" }
  | { op: "weather"; kind: Weather }
  | { op: "terrain"; kind: Terrain; will?: boolean }
  | { op: "screen"; kind: "fisica" | "speciale" | "stati" | "nebbia"; left?: number }
  | { op: "hazard"; kind: Hazard; all?: boolean }
  | { op: "mute"; type: PkType }
  | { op: "sweep"; who: Who }
  | { op: "trap"; dice?: number; type?: PkType } | { op: "block" } | { op: "leech" } | { op: "curse" } | { op: "yawn" }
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
  | { op: "item"; what: "steal" | "drop" | "swap" | "give" | "eat" | "spend" }
  | { op: "half_hp"; of?: "max" | "left" } | { op: "faint" } | { op: "none" }
  | { op: "types"; who: "self" | "foe"; set?: PkType; add?: PkType; random?: boolean; lose?: PkType }
  | { op: "copy_mods" } | { op: "even"; stats: Stat[]; swap?: boolean }
  | { op: "ability"; what: "off" | "set" | "copy" | "give" | "swap"; name?: string; keep?: boolean }
  | { op: "initiative"; last: boolean };

/** When extra dice go to the damage; `per` = that many for each point, up to `max`. */
export interface Bonus {
  when:
    | "lost_hp" | "hit_it" | "hit_by_it" | "hurt" | "status" | "poisoned" | "paralysed" | "half" | "faster" | "slower" | "weather" | "holds" | "bare_hands" | "own_status"
    | "boosts" | "screen" | "happiness" | "missed" | "snow" | "repeat" | "heavier" | "heavy" | "their_boosts" | "last_hit" | "asleep"
    | "their_lost_hp" | "their_hp_over" | "first" | "sun" | "lowered" | "terrain" | "weak" | "pair" | "low_will" | "unhappy" | "avenge" | "fallen" | "struck" | "thrown" | "maxed";
  /** Below 0 they are taken away. */
  dice: number;
  max?: number;
  on?: Terrain;
  name?: string;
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
  dice: "rank" | "half_left" | "difference" | "their_max" | "their_left" | "their_strength" | "last_physical" | "last_special" | "last_any" | null;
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

  // ---- phase 8; all optional, for the battles saved before ----
  no_clash?: boolean;
  /** Nothing on the target's side stops it: screens, shields, cover, being out of reach. */
  through?: boolean;
  /** Nobody can draw it upon themselves. */
  straight?: boolean;
  /** The blow arrives at the start of the next round. */
  delayed?: boolean;
  /** Without these it cannot be used at all. */
  only_if?: ("terrain" | "not_twice" | "not_final" | "snow" | "berry" | "ate" | "all_used" | "half" | "will" | "raised_ok")[];
  not_type?: PkType;
  /** Who can do it over and over, knowing nothing else. */
  again_for?: string;
  /** What the target must be like. */
  vs?: "asleep" | "item" | "light";
  once_each?: boolean;
  /** One die decides its power. */
  power_dice?: boolean;
  /** Physical or special, whichever is better for who uses it. */
  either?: boolean;
  /** Dice from what is missing to a social trait; from the Will alone. */
  missing?: "classe" | "bellezza";
  by_will?: boolean;
  type_from?: "first" | "second" | "terrain" | "place" | "choice" | "module";
  /** Only those of the type chosen feel it. */
  only_chosen?: boolean;
  /** Counts as this type too. */
  also?: PkType;
  form_type?: { form: string; type: PkType };
  charge_skip?: Weather[]; charge_slow?: Weather[]; charge_boost?: Stat; charge_guard?: boolean; charge_flinch?: boolean; charge_burn?: boolean;
  low_on?: { weather: Weather[]; low: number; sure?: boolean }[];
  sun_proof?: boolean;
  no_immunity?: boolean;
  /** Takes away all that is left. */
  finishes?: boolean;
  cures_instead?: Status;
  heals_ally?: number;
  shell?: boolean; bide?: boolean; gift?: boolean;
  /** Each hit a little stronger, and harder to land. */
  steps?: boolean;
  startles?: boolean;
  copy?: { from: "last" | "friend" | "own" | "random"; keep?: boolean; plus?: number; blows?: boolean };
  steals_ups?: boolean;
  more_on?: Terrain;
  reaction_on?: Terrain;
  thaws?: boolean;
  /** Reaches those out of the field, or fallen. */
  bench?: boolean; fallen?: boolean;
  modes?: "tipo" | "effetto" | "forma" | "rinuncia";
  // ---- phase 9 (powers.ts) ----
  /** Raised for who uses it and for its friends. */
  cheers?: Stat;
  /** What a Z-Move does that no other one does. */
  zeta?: "blind" | "no_screens" | "no_terrain";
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
// Rules of phase 8: tried first, since they are the most precise.
const need = (fx: MoveFx, k: NonNullable<MoveFx["only_if"]>[number]) => { (fx.only_if ??= []).push(k); };
const bonus = (when: Bonus["when"], dice?: number, max?: number, on?: Terrain) => (m: RegExpExecArray, fx: MoveFx) => { fx.bonus.push({ when, dice: dice ?? Number(m[1]), ...(max ? { max } : {}), ...(on ? { on } : {}) }); };
const terrainIn = (t: string) => (/campo (erboso|elettrico|psichico|nebbioso)/.exec(t)?.[1] ?? undefined) as Terrain | undefined;
const mark = (who: Who, key: string, text: string, n?: number): Op => ({ op: "mark", who, key, text, ...(n ? { n } : {}) });
const special = (what: Special, who: Who = "self"): Op => ({ op: "special", what, who });
const flag = (o: Partial<MoveFx>) => (_: RegExpExecArray, fx: MoveFx) => { Object.assign(fx, o); };
const PRECISE: Rule[] = [
  // ---- the last ones ----
  [/^se l'utilizzatore sta fornendo riparo a .*alleato, aumenta di 1 un attributo a seconda del colore/, () => special("chef")],
  [/^(arancio|rosso|giallo) - /, () => {}],
  [/^il? pokémon (?:con questa mossa )?può rinunciare completamente ai propri punti/, flag({ modes: "rinuncia" })],
  [/^se il pokémon dimentica questa mossa, recupera 1 punto/, () => {}],
  [/^se ha successo, l'utilizzatore può scegliere di cambiare la propria forma$/, (_, fx) => {
    fx.modes = "forma";
    return { ...special("other_form"), mode: "forma" } as Op;
  }],
  // What is left to the Narrator: the type is chosen, the power is that of a great blow (POWER_TOLD).
  [/^il tipo di questa mossa, la sua potenza e effetti aggiuntivi sono decisi dal narratore$/, flag({ type_from: "choice", modes: "tipo" })],
  [/^se qualcosa preverrebbe il danno di questa mossa, ignoralo$/, flag({ through: true, ignore_shield: true, no_immunity: true, straight: true })],
  [/^se utilizzata dal pokémon #\d+ (\w+), vedi/, (m, fx) => { fx.again_for = m[1]!; }],
  [/^la lotta può terminare a discrezione/, () => special("peace", "foe")],
  [/^il bersaglio può resistere tirando i propri punti volontà contro/, () => {}],
  [/^se \w+ utilizza questa mossa, il tipo di questa mossa può cambiare in: .*modulo/, flag({ type_from: "module" })],
  [/^a fine round, se il bersaglio è stato avvelenato, tira la sua lealtà/, () => special("snare", "foe")],
  // ---- more dice, or fewer ----
  [/^(?:rimuov[ei]|riduce)(?: di)? 1 dado .*per ogni ps (?:mancante dell'utilizzatore|che manca all'utilizzatore)$/, bonus("lost_hp", -1, 5)],
  [/^rimuov[ei] 1 dado .*per ogni ps mancante del bersaglio$/, bonus("their_lost_hp", -1, 4)],
  [/^fino a \d+ (dadi )?possono essere (rimossi|aggiunti) in questo modo$/, () => {}],
  [/^se questa è la prima azione .*aggiungi (\d) dadi/, bonus("first")],
  [/^se il meteo sole cocente è attivo, questa mossa non è soggetta alla riduzione.*aggiungi (\d) dadi/, (m, fx) => { fx.sun_proof = true; fx.bonus.push({ when: "sun", dice: Number(m[1]) }); }],
  [/^aggiung[ei] (\d) dadi .*se qualunque attributo o tratto è stato abbassato questo round$/, bonus("lowered")],
  [/^se campo (?:erboso|elettrico|psichico|nebbioso) è attivo, aggiungi (\d) dadi/, (m, fx) => {
    const on = terrainIn(m[0])!;
    fx.bonus.push({ when: "terrain", dice: Number(m[1]), on });
    if (/un altro bersaglio/.test(m[0])) fx.more_on = on;
  }],
  [/^aggiung[ei] (\d) dadi extra alla riserva di danni se c'è un campo attivo/, bonus("terrain")],
  [/^aggiungi (\d) dadi .*se il bersaglio è debole alle mosse di tipo \w+$/, bonus("weak")],
  [/^se la mossa ["“](.+?)["”] è già stata utilizzata da qualcuno durante questo round, aggiungi (\d) dadi/, (m, fx) => { fx.bonus.push({ when: "pair", dice: Number(m[2]), name: m[1]! }); }],
  [/^aggiungi (\d) dadi .*se l'utilizzatore ha fallito il tiro di precisione dell'ultima mossa/, bonus("missed")],
  [/^se (?:il bersaglio possiede condizioni di stato attive|l'avversario soffre già di una condizione di stato), aggiungi (\d) dadi/, bonus("status")],
  [/^se i punti volontà dell'utilizzatore sono alla metà o meno, aggiungi (\d) dadi/, bonus("low_will")],
  [/^se i punti volontà dell'utilizzatore sono finiti, aggiungi invece 8 dadi/, () => {}],
  [/^aggiungi 1 dado .*per ogni punto mancante di felicità/, bonus("unhappy", 1, 5)],
  [/^se un alleato è svenuto durante questo round o quello precedente, aggiungi dadi extra .*lealtà/, bonus("avenge", 1, 5)],
  [/^questo effetto può essere attivato una sola volta per alleato svenuto$/, () => {}],
  [/^aggiungi (\d) dadi .*per ogni alleato svenuto in questa battaglia/, bonus("fallen", undefined, 8)],
  [/^aggiungi (\d) dadi .*per ogni volta che l'utilizzatore ha subito danni in questo round/, bonus("struck", undefined, 8)],
  [/^se l'avversario ha ps maggiori di 4, aggiungi 1 dado extra/, bonus("their_hp_over", 1, 9)],
  [/^se l'utilizzatore possiede uno strumento tenuto, aggiungi fino a 4 dadi/, bonus("thrown", 1, 4)],
  [/^l'utilizzatore perde (il proprio strumento tenuto|la bacca che tiene)$/, (m, fx) => {
    if (m[1]!.startsWith("la bacca")) need(fx, "berry");
    return { op: "item", what: "spend" };
  }],
  [/^aggiungi 1 dado extra al danno del secondo colpo e 2 dadi/, flag({ steps: true })],
  [/^il (secondo|terzo) colpo ha bassa precisione \d$/, () => {}],
  [/^prima di tirare i(?:l danno| danni), tira 1 dado per determinare la potenza/, flag({ power_dice: true })],
  [/^tira un numero di dadi di danno pari ai ps totali del bersaglio$/, (_, fx) => { fx.dice = "their_max"; }],
  [/^questa mossa fallisce se il bersaglio è stato precedentemente colpito da questa mossa/, flag({ once_each: true })],
  [/^il numero di dadi per tiro per i danni è pari alla metà dei ps rimanenti/, (_, fx) => { fx.dice = "half_left"; }],
  [/^se il bersaglio ha 1 ps rimanente, questa mossa fallisce$/, () => {}],
  [/^la riserva di danni di questa mossa è calcolata con la stab,? dell'utilizzatore e forza\/speciale dell'avversario$/, (_, fx) => { fx.dice = "their_strength"; }],
  [/^infliggi danno (?:al bersaglio )?pari a(?:i suoi|l numero di) ps rimanenti/, flag({ finishes: true })],
  [/^questa mossa è sempre considerata un brutto colpo|^se il tiro precisione ha successo, questa mossa è brutto colpo$/, (_, fx) => { fx.always_crit = true; }],
  [/^(utilizza|questa mossa utilizza) la difesa (del bersaglio|dell'avversario) al posto della difesa speciale/, (_, fx) => { fx.uses_defence = true; }],
  [/^successive actions$/, (_, fx) => { fx.repeat = 5; }],
  [/^reaction$/, () => {}],

  // ---- what stops it, what does not ----
  [/^se qualcosa .*(?:impedisce a questa mossa).*,? ignoralo$/, flag({ through: true, ignore_shield: true })],
  [/^questa mossa non può essere contrastata$/, flag({ no_clash: true })],
  [/^ignora gli effetti di ogni campo di forza e mossa tipo scudo|^ignora le mosse tipo scudo (?:attive|e i campi di forza)|^ignora: mosse tipo scudo|^ignora le mosse tipo scudo, campi di forza/, (_, fx) => { fx.ignore_shield = true; }],
  [/^ignora l[ae] difes[ae] e ogni mossa tipo scudo/, (_, fx) => { fx.ignore_shield = fx.ignore_defence = true; }],
  [/^ignora l'immunità de[li] bersagli?o? al (danno di )?tipo \w+$/, flag({ no_immunity: true })],
  [/^rimuove l'immunità dei bersagli al tipo terra$/, () => ({ op: "ground", immune: false, who: "foe" })],
  [/^ignora di effetti .*impediscono a questa mossa di bersagliare/, flag({ straight: true })],
  [/^il danno d(?:i quest|ell)a mossa (?:viene|è) inflitto all'inizio del prossimo round$/, flag({ delayed: true, through: true, ignore_shield: true })],
  [/^se il bersaglio (?:viene ritirato|si ritira) o /, () => {}],
  [/^se c'è un campo di forza nel lato di campo del bersaglio, distruggilo$/, bonus("screen", 0)],
  [/^questa mossa è considerata anche di tipo (\w+) per i danni$/, (m, fx) => { fx.also = typesIn(m[1]!)[0]; }],
  [/^i pokémon tipo acciaio e tipo acqua ricevono danno super efficace da questa mossa e 1 dado extra/, (_, fx) => { fx.super_on = ["acciaio", "acqua"]; }],

  // ---- when it can be used ----
  [/^questa mossa non può essere utilizzata se non sono presenti campi attivi/, (_, fx) => need(fx, "terrain")],
  [/^(questa mossa fallisce se è stata utilizzata il round precedente|se (la|questa) mossa è stata (usata|utilizzata) (nel|il) round precedente, fallisce)$/, (_, fx) => need(fx, "not_twice")],
  [/^se l'utilizzatore(?: di questa mossa)? è allo stadio finale di evoluzione, questa mossa fallisce$/, (_, fx) => need(fx, "not_final")],
  [/^fallisce se non eseguita durante meteo: neve o meteo: bufera$/, (_, fx) => need(fx, "snow")],
  [/^dal secondo round in poi, fallisce automaticamente$/, (_, fx) => { fx.first_round = true; }],
  [/^questa mossa fallirà se l'utilizzatore non ha usato tutte le sue mosse/, (_, fx) => need(fx, "all_used")],
  [/^l'utilizzatore deve mangiare una bacca o qualcosa di simile durante il round/, (_, fx) => need(fx, "ate")],
  [/^questo effetto funziona solo una volta per bacca/, () => {}],
  [/^(può essere utilizzata solo se il bersaglio è afflitto dalla condizione sonno, altrimenti fallisce|questa mossa può essere utilizzata solo se il bersaglio è sotto effetto della condizione sonno)$/, flag({ vs: "asleep" })],
  [/^questa mossa pi?[uò]ò? essere utilizzata solo se il bersaglio sta tenendo uno strumento/, flag({ vs: "item" })],
  [/^se il bersaglio è di tipo volante o è troppo pesante da trasportare, questa mossa fallisce$/, flag({ vs: "light" })],
  [/^questo effetto funziona solo se l'utilizzatore non è tipo (\w+)$/, (m, fx) => { fx.not_type = typesIn(m[1]!)[0]; }],
  // What a crystal does to the type of a move is in the engine (typeOf).
  [/^se (l'avversario|il bersaglio) è sotto l'effetto dynamax/, (_, fx) => { fx.bonus.push({ when: "maxed", dice: 4 }); }],
  [/^se l'utilizzatore è attivamente teracristal/, () => {}],

  // ---- its type ----
  [/^il tipo di questa mossa (?:diventa lo stesso del|diventa uguale al) (?:secondo tipo|tipo secondario) dell'utilizzatore/, flag({ type_from: "second" })],
  [/^(altrimenti, diventa del tipo principale|altrimenti utilizza il tipo principale)$/, () => {}],
  [/^(questo|questo effetto) influisce (rispettivamente )?su/, () => {}],
  [/^il tipo di questa mossa (?:cambia )?(?:è uguale a quello del|diventa uguale al) tipo principale dell'utilizzatore$/, flag({ type_from: "first" })],
  [/^cambia il tipo di questa mossa a seconda del campo/, flag({ type_from: "terrain" })],
  [/^il tipo di questa mossa è determinato dall'ambiente/, flag({ type_from: "place" })],
  [/^il tipo di questa mossa cambia in base alla bacca/, flag({ type_from: "choice", modes: "tipo" })],
  [/^scegli un tipo$/, flag({ modes: "tipo" })],
  [/^questa mossa colpisce solo quelli con quel determinato tipo$/, flag({ only_chosen: true })],
  [/^se l'utilizzatore di questa mossa è in ["“]forma (.+?)["”] allora verrà considerata come di tipo (\w+)$/, (m, fx) => { fx.form_type = { form: m[1]!, type: typesIn(m[2]!)[0]! }; }],
  [/^cambia il tipo dei bersagli colpiti in modo casuale$/, () => ({ op: "types", who: "foe", random: true })],
  [/^aggiungi il tipo (\w+) al tipo del bersaglio$/, (m) => ({ op: "types", who: "foe", add: typesIn(m[1]!)[0]! })],
  [/^se il bersaglio possiede già un terzo tipo, sostituiscilo$/, () => {}],
  [/^dopo aver inflitto i danni, l'utilizzatore perde il (?:proprio )?tipo (\w+)$/, (m) => [{ op: "types", who: "self", lose: typesIn(m[1]!)[0]! }, mark("self", `!spent_${typesIn(m[1]!)[0]}`, "")]],
  [/^se il suo unico tipo era \w+, ora è tipo neutrale$|^le mosse .*dell'utilizzatore .*hanno potenza 0$|^per tutta la durata della scena$|^questo effetto non termina (scambiando|sostituendo|cambiando) /, () => {}],
  [/^tutto il danno della prossima mossa fisica o speciale che il bersaglio utilizzerà sarà di tipo elettro$/, () => mark("foe", "electrified", "la sua prossima mossa sarà di tipo Elettro")],
  [/^il danno delle mosse tipo normale è considerato di tipo elettro$/, () => ({ op: "field", kind: "plasma" })],
  [/^se ha successo, tutte le mosse di tipo normale dell'utilizzatore sono considerate di tipo elettro$/, () => mark("self", "plasma", "le sue mosse Normale diventano Elettro")],
  [/^cambia il tipo dell'utilizzatore rendendolo uguale a quello dell'avversario$/, () => special("copy_types")],
  [/^per il resto della scena l'utilizzatore cambia il proprio tipo in uno che è adatto al terreno/, () => special("place_type")],
  [/^dopo aver subito dei danni da una mossa fisica o speciale, cambia il tipo principale dell'utilizzatore/, () => mark("self", "adapt", "il prossimo colpo gli insegnerà a resistere")],

  // ---- charging ----
  [/^se il meteo (pioggia|sole cocente) è attivo, (?:puoi saltare|salti) l'azione di carica/, (m, fx) => { fx.charge_skip = [weatherIn(m[1]!)!]; }],
  [/^se il meteo .* è attivo, questa mossa necessita di due azioni per la carica$/, flag({ charge_slow: ["pioggia", "sabbia", "neve", "bufera"] })],
  [/^aumenta di 1 lo speciale dell'utilizzatore quando inizia a caricarsi$/, flag({ charge_boost: "speciale" })],
  [/^mentre questa mossa si carica, aumenta di 1 la difesa dell'utilizzatore$/, flag({ charge_guard: true })],
  [/^l'utilizzatore tentenna se viene colpito mentre carica questa mossa$/, flag({ charge_flinch: true })],
  [/^se l'utilizzatore è colpito da una mossa fisica da mischia mentre questa mossa si sta caricando, infliggi bruciatura/, flag({ charge_burn: true })],
  [/^il danno di questa mossa viene tirato la prossima volta che l'utilizzatore viene colpito con una mossa fisica$/, flag({ shell: true })],

  // ---- accuracy ----
  [/^il meteo pioggia elimina la bassa precisione$/, (_, fx) => { (fx.low_on ??= []).push({ weather: ["pioggia"], low: 0 }); }],
  [/^il meteo bufera\/neve rimuove bassa precisione/, (_, fx) => { (fx.low_on ??= []).push({ weather: ["bufera", "neve"], low: 0, sure: true }); }],
  [/^il meteo sole cocente (?:la rende|aumenta(?: la)?) bassa precisione (?:a )?4$/, (_, fx) => { (fx.low_on ??= []).push({ weather: ["sole"], low: 4 }); }],
  [/^(?:se ha successo, )?rimuov[ei] (\d) success[oi] da tutti i tiri di precisione (del bersaglio|di un avversario)$/, (m) => ({ op: "blur", who: "foe", by: Number(m[1]), ...(m[2] === "di un avversario" ? { front: true } : {}) })],
  [/^la precisione di questo pokémon non può essere ridotta/, () => mark("self", "keen", "la sua Precisione non può essere ridotta")],
  [/^se campo erboso è attivo, questa mossa ha reazione 1$/, flag({ reaction_on: "erboso" })],
  [/^le mosse che richiedono di saltare o volare ottengono/, () => ({ op: "field", kind: "gravita" })],

  // ---- attributes ----
  [/^aumenta di (\d) la forza e lo speciale di un alleato di tipo acciaio o di tipo elettro$/, (m) => ({ op: "boost", who: "self", stats: ["forza", "speciale"], by: Number(m[1]), type: ["acciaio", "elettro"] })],
  [/^aumenta di (\d) (.+?) di tutti gli alleati bersagliati$/, (m) => ({ op: "boost", who: "self", stats: statsIn(m[2]!), by: Number(m[1]) })],
  [/^l'utilizzatore non può bersagliare sé stesso$/, () => {}],
  [/^se un alleato è di tipo drago, aumenta di 1 i suoi forza e speciale$/, () => ({ op: "boost", who: "self", stats: ["forza", "speciale"], by: 1, type: ["drago"] })],
  [/^tutte le mosse fisiche e speciali degli alleati ora possiedono/, () => ({ op: "focus" })],
  [/^questo effetto può essere accumulato fino a (\d) volte per bersaglio$/, (m, fx) => { for (const e of fx.effects) if (e.op === "boost") e.stack = Number(m[1]); }],
  [/^gli aumenti degli attributi del bersaglio diventano riduzioni/, () => special("flip", "foe")],
  [/^scambia gli aumenti e riduzioni degli attributi/, () => special("swap_mods", "foe")],
  [/^scambia la forza .*difesa.*speciale.*difesa speciale/, () => special("swap_own")],
  [/^aumenta casualmente di 1 un'attributo/, () => special("random_boost")],
  [/^se questa mossa viene usata di nuovo, l'incremento precedente verrà rimosso$/, () => {}],
  [/^aumenta di 2 l'attributo\/tratto più basso dell'utilizzatore$/, () => special("raise_lowest")],
  [/^(se un attributo\/tratto ha punteggio maggiore di 6|più attributi\/tratti possono essere aumentati)/, () => {}],
  [/^rimuovi tutti gli aumenta e riduzioni degli attributi e tratti che il bersaglio può avere$/, () => ({ op: "reset", who: "foe" })],
  [/^prima che l'utilizzatore infligga danno con questa mossa, ruba tutti gli aumenti/, flag({ steals_ups: true })],
  [/^gli attributi ridotti restano sul bersaglio$/, () => {}],
  [/^azzera ogni aumento\/riduzione degli attributi dell'avversario, mosse tipo scudo attive/, () => special("snatch", "foe")],
  [/^se utilizzata contro un bersaglio che è svenuto o se il bersaglio sviene .*aumenta di (\d) la forza/, (m) => ({ op: "boost", who: "self", stats: ["forza"], by: Number(m[1]), if: "ko" })],
  [/^se tutte 5 le azioni colpiscono con successo, aumenta di 1 la destrezza dell'utilizzatore e riduce di 1 la difesa/, () => [{ op: "boost", who: "self", stats: ["destrezza"], by: 1, if: "all_hits" }, { op: "boost", who: "self", stats: ["difesa"], by: -1, if: "all_hits" }]],
  [/^se tutti i 3 colpi vanno a segno, tutte le mosse fisiche e speciali dell'utilizzatore/, () => ({ op: "focus", if: "all_hits" })],
  [/^aggiungi 1 dado alla riserva di danni dell'utilizzatore per tutti gli attacchi fisici da mischia$/, () => mark("self", "edge", "+1 dado ai danni da mischia")],
  [/^il bersaglio ottiene 2 dadi extra alla suo prossimo tiro di precisione/, () => special("cheer")],
  [/^questo effetto non si può accumulare$/, () => {}],
  [/^se il prossimo attacco fisico o speciale ottiene 5 successi in più/, () => mark("self", "poised", "un colpo molto preciso ignorerà le difese")],
  [/^il bersaglio può ritirare un insuccesso da uno dei suoi tiri$/, () => mark("self", "charm", "un dado fallito si potrà ritirare")],
  [/^i brutti colpi non danno dadi bonus contro il bersaglio$/, () => mark("self", "no_crit", "i brutti colpi non gli fanno più male")],
  [/^(?:scegli un effetto: |oppure, )(.+)$/, (m, fx) => {
    fx.modes = "effetto";
    const at = fx.effects.length;
    if (!understand(m[1]!, fx)) throw 0;
    for (const e of fx.effects.slice(at)) e.mode = m[0].startsWith("scegli") ? "1" : "2";
  }],

  // ---- problems and conditions ----
  [new RegExp(`^(?:tira|lancia) (\\d) dad[oi] opportunità per (?:far tentennare (?:i bersagli afflitti|il bersaglio dopo ogni colpo)|infliggere una bruciatura di (\\d)° grado al bersaglio|congelare l'avversario|paralizzare il bersaglio\\.the target|rendere confuso il bersaglio|infliggere la condizione sonno all'avversario)$`), (m) => {
    const status = STATUS_WORDS.find(([re]) => re.test(m[0]))![1];
    return { op: "status", who: "foe", status, ...(m[2] ? { degree: Number(m[2]) } : {}), chance: Number(m[1]) };
  }],
  [/^questa mossa può far tentennare solo una volta$/, () => {}],
  [/^infliggi la condizione sonno a tutti i bersagli colpiti$/, () => ({ op: "status", who: "foe", status: "sonno" })],
  [/^infliggi bruciatura di (\d)° grado a tutti i bersagli con attributi aumentati$/, (m) => ({ op: "status", who: "foe", status: "bruciatura", degree: Number(m[1]), if: "raised" })],
  [/^se questa mossa è usata come reazione ad un'altra reazione, il bersaglio tentenna$/, flag({ startles: true })],
  [/^se i bersagli colpiti erano già avvelenati .*riduci di 1/, () => ({ op: "boost", who: "foe", stats: ["forza", "speciale", "destrezza"], by: -1, if: "poisoned" })],
  [/^tira 3 dadi opportunità per infliggere uno stato, determinato dal tipo di ambiente/, () => special("place_status", "foe")],
  [/^infliggi 1 dado neutrale al bersaglio dopo ogni tentativo di resistere alla condizione sonno/, () => mark("foe", "nightmare", "ha incubi: soffre finché dorme")],
  [/^cura tutti i problemi di stato$/, () => ({ op: "cure", who: "self", what: null })],
  [/^cura i problemi di stato del bersaglio$/, () => ({ op: "cure", who: "foe", what: null })],
  [/^se un problema di stato è curato in questo modo, l'utilizzatore può spendere 1 punto volontà per recuperare 2 ps$/, () => special("relieved")],
  [/^se il pokémon colpito possiede qualsiasi livello della condizione di stato bruciatura, curalo invece/, flag({ cures_instead: "bruciatura" })],
  [/^se l'utilizzatore è congelato, si scongela$/, flag({ thaws: true })],

  // ---- healing, and hurting oneself ----
  [/^i bersagli recuperano 1 ps$/, () => ({ op: "heal", who: "self", hp: 1 })],
  [/^se eseguit[ao] (?:quando campo erboso|mentre meteo tempesta di sabbia) è attivo, questa mossa è (?:una )?cura completa$/, (m, fx) => { for (const e of fx.effects) if (e.op === "heal") e.full_on = /erboso/.test(m[0]) ? "erboso" : "sabbia"; }],
  [/^bersaglio singolo\. il bersaglio non può recuperare ps$/, () => ({ op: "no_heal" })],
  [/^o bersaglia un alleato$/, () => {}],
  [/^quando questa mossa viene utilizzata contro un alleato, cura (\d) ps/, (m, fx) => { fx.heals_ally = Number(m[1]); }],
  [/^l'utilizzatore sviene dopo aver (utilizzato questa mossa|inflitto il danno)$/, () => ({ op: "faint" })],
  [/^infligg[ei] 2 danni all'utilizzatore$/, () => special("hurt_self")],
  [/^l'utilizzatore infligge dadi offensivi a se stesso pari a metà dei propri ps totali/, () => ({ op: "half_hp", of: "max" })],
  [/^tira un numero di dadi pari ai ps rimanenti dell'utilizzatore e infliggi danno neutrale a sé stesso$/, () => ({ op: "half_hp", of: "left" })],
  [/^(?:un|l')\s?alleato bersagliato recupera tutti i propri ps/, (m, fx) => {
    Object.assign(fx, { target: "ally", bench: true, ...(/svenuto/.test(m[0]) ? { fallen: true } : {}) });
    return special("restore");
  }],
  [/^se il bersaglio scelto non è sul campo di lotta, viene richiamato/, () => {}],
  [/^l'utilizzatore spende tutti i punti volontà che ha/, (_, fx) => need(fx, "will")],
  [/^fai recuperare conoscenza e 2 ps ad un alleato svenuto$/, (_, fx) => { fx.fallen = true; return special("revive"); }],
  [/^(se nessun alleato è svenuto questa mossa fallisce|l'alleato non deve essere per forza in campo)$/, () => {}],
  [/^infliggi fino a 3 danni neutrali al bersaglio, cura 1 ps/, () => special("share_pain", "foe")],
  [/^se l'utilizzatore ha più di metà ps, per difetto, questa mossa fallisce$/, (_, fx) => need(fx, "half")],
  [/^\S+ non può portare un bersaglio sotto 1 ps$/, () => {}],
  [/^il bersaglio tira 1 dado con probabilità 50-50/, flag({ gift: true })],
  [/^a fine round, tira 2 dadi di danno neutrale contro un bersaglio$/, () => mark("foe", "sapped", "a fine round perderà altri PS", 1)],
  [/^l'utilizzatore cura 1 ps per ogni danno inflitto in questo modo$/, () => {}],
  [/^se il tiro di precisione fallisce, tira (\d) dadi per danni tipo neutrale contro l'utilizzatore/, (m, fx) => { fx.miss_dice = Number(m[1]); }],

  // ---- what the other may do ----
  [/^il bersaglio non può utilizzare nessuna ["“]mossa suono["”]$/, () => mark("foe", "!gag", "non può più usare mosse di suono")],
  [/^l'allenatore e gli alleati non possono utilizzare strumenti sul bersaglio$/, () => mark("foe", "!no_items", "nessuno può più usare strumenti su di lui")],
  [/^se il bersaglio colpito da questa mossa viene richiamato/, () => mark("foe", "chased", "se prova ad andarsene verrà colpito ancora", 1)],
  [/^se ha successo, il bersaglio non può effettuare nessuna azione a meno che spenda 1 punto volontà/, () => mark("foe", "toll", "ogni azione gli costa 1 Volontà")],
  [/^(tutte le mosse fisiche e speciali dell'avversario bersaglierano l'utilizzatore|tutte le mosse degli avversari capaci di farlo bersagliano l'utilizzatore|tutte le mosse dell'avversario bersagliano l'alleato scelto)/, () => mark("self", "lure", "attira su di sé i colpi")],
  [/^la prossima volta che il bersaglio utilizza una mossa di tipo fuoco, tira tanti dadi/, (_, fx) => { fx.ignore_defence = true; return mark("foe", "powder", "una mossa di Fuoco gli scoppierà addosso"); }],
  [/^l'utilizzatore diventa vulnerabile alla prossima mossa fisica o speciale/, () => mark("self", "open", "è scoperto: il prossimo colpo farà più male")],
  [/^il bersaglio spende 3 punti volontà senza nessun beneficio/, () => ({ op: "will", by: -3 })],
  [/^riduce la volontà del bersaglio a 0 punti/, () => ({ op: "will", by: -99 })],
  [/^alla fine del round, il bersaglio tira lealtà/, () => special("rancor", "foe")],
  [/^fallire questo tiro fa svenire il bersaglio$/, () => {}],
  [/^mentre l'utilizzatore è nel campo di lotta, le mosse conosciute dall'utilizzatore non possono/, () => mark("self", "sealing", "gli avversari non possono usare le mosse che conosce anche lui")],
  [/^questo effetto termina se l'utilizzatore è rimosso dalla lotta$/, () => {}],
  [/^se l'utilizzatore sviene in questo round a causa del danno/, () => mark("self", "destiny", "chi lo abbatte cadrà con lui", 1)],
  [/^le mosse di supporto che bersaglierebbero l'utilizzatore/, () => mark("self", "mirror", "respinge le mosse di supporto", 1)],
  [/^per l'intera durata della scena, le mosse di tipo fuoco infliggono danno super efficace contro il bersaglio$/, () => mark("foe", "tar", "le mosse di Fuoco gli fanno più male")],
  [/^il bersaglio ripete l'esatta sequenza di azioni/, () => special("echo", "foe")],
  [/^(il bersaglio deve aver prima svolto una sequenza di azioni|durata di 1 round)$/, () => {}],
  [/^il bersaglio sarà primo nell'ordine dell'iniziativa$/, () => special("first")],
  [/^dopo 3 round in cui questa mossa è stata utilizzata, infliggi danno a tutti i bersagli/, () => special("perish", "foe")],
  [/^rimuovere un pokémon dalla lotta previene questo effetto$/, () => {}],
  [/^rimuovi gli effetti che aumentano l'elusione/, () => special("unveil", "foe")],
  [/^i bersagli colpiti mangiano le bacche tenute/, () => special("tea", "foe")],
  [/^i bersagli colpiti perdono i propri strumenti tenuti$/, () => ({ op: "item", what: "drop" })],
  [/^l'utilizzatore non può schivare o contrastare le prossime 2 mosse/, flag({ bide: true })],
  [/^una volta che tutti i danni sono stati inflitti all'utilizzatore, tira un numero di dadi/, () => {}],

  // ---- abilities ----
  [/^se l'utilizzatore ha già ricevuto del danno dal bersaglio in questo round, rimuovi l'abilità/, () => ({ op: "ability", what: "off", keep: true, if: "hit_by" })],
  [/^le abilità esclusive non (sono affette|possono essere)/, () => {}],
  [/^(?:sostituisci l'abilità del bersaglio con|cambia l'abilità del bersaglio in) ["“](.+?)["”]$/, (m) => ({ op: "ability", what: "set", name: m[1]! })],
  [/^sostituisci l'abilità dell'utilizzatore con quella del bersaglio$/, () => ({ op: "ability", what: "copy" })],
  [/^sostituisci l'abilità del bersaglio con quella dell'utilizzatore$/, () => ({ op: "ability", what: "give" })],
  [/^scambia l'abilità dell'utilizzatore con quella del bersaglio$/, () => ({ op: "ability", what: "swap" })],
  [/^l'utilizzatore si trasforma in una copia del bersaglio/, () => special("transform")],
  [/^la copia possiede le stesse abilità/, () => {}],

  // ---- the field ----
  [/^questo effetto bersaglia il campo di lotta: aggiunge 2 dadi a tutti i tiri con dadi opportunità/, () => ({ op: "field", kind: "fortuna" })],
  [/^questo effetto bersaglia il campo di lotta: alla fine del round, tira 2 dadi di danno tipo fuoco/, () => ({ op: "field", kind: "braci" })],
  [/^questo effetto bersaglia il campo di lotta: trappole all'entrata/, () => {}],
  [/^riduce di 1 la destrezza dei bersagli che entrano nel campo di lotta$/, () => ({ op: "hazard", kind: "rete", all: true })],
  [/^i pokémon con immunità al tipo terra non sono afflitti$/, () => {}],
  [/^rimuove ogni (effetto di )?campo attivo sul campo di lotta$/, () => special("clear_terrain")],
  [/^dopo aver inflitto (?:i )?danni, attiva un campo di forza contro i danni (fisici|speciali)/, (m) => ({ op: "screen", kind: m[1] === "fisici" ? "fisica" : "speciale", left: 4 })],
  [/^campo di forza contro danno fisico e speciale$/, () => [{ op: "screen", kind: "fisica", left: 4 }, { op: "screen", kind: "speciale", left: 4 }]],
  [/^dura 4 round, anche se termina la condizione atmosferica$/, () => {}],
  [/^attiva meteo neve$/, () => ({ op: "weather", kind: "neve" })],
  [/^scambia ogni campo di forza, trappole/, () => special("swap_sides")],
  [/^rimuove i sostituti e .*trappole all'entrata in campo$/, () => [special("no_decoys"), { op: "sweep", who: "all" }]],
  [/^rimuove le trappole all'entrata in campo, campi/, () => ({ op: "sweep", who: "self" })],
  [/^inverte l'ordine di iniziativa$/, () => ({ op: "field", kind: "distorta" })],
  [/^gli strumenti tenuti perdono i loro effetti$/, () => ({ op: "field", kind: "magica" })],
  [/^nessun strumento può essere utilizzato$/, () => {}],
  [/^tutti quelli in campo di lotta calcolano la difesa/, () => ({ op: "field", kind: "mirabile" })],
  [/^se utilizzi la regola opzionale di utilizzare percezione/, () => {}],
  [/^danno continuo con durata di (\d) round$/, (m, fx) => { fx.rounds = Number(m[1]); return { op: "trap" }; }],
  [/^alla fine di ogni round, tira 3 dadi danno di tipo (\w+) ignorando le difese$/, (m) => ({ op: "trap", dice: 3, type: typesIn(m[1]!)[0]! })],
  [/^blocco$/, (_, fx) => (fx.target === "field" ? special("block_all") : { op: "block" })],
  [/^crea un sostituto diversivo/, () => special("decoy")],
  [/^se ha successo, recupera il costo in azione di questa mossa/, () => special("refund")],

  // ---- copies ----
  [/^mossa copia$/, (_, fx) => { fx.copy ??= { from: "last" }; }],
  [/^scegli una mossa conosciuta da un alleato/, (_, fx) => { fx.copy = { from: "friend" }; fx.target = "self"; }],
  [/^(puoi scegliere un (altro )?bersaglio|le mosse di supporto non possono essere copiate)/, (m, fx) => { if (m[0].includes("supporto") && fx.copy) Object.assign(fx.copy, { plus: 1, blows: true }); }],
  [/^sostituisci ["“].+?["”] con la mossa copiata$/, (_, fx) => { if (fx.copy) fx.copy.keep = true; }],
  [/^durata permanente$/, (_, fx) => { if (fx.copy) throw 0; }],
  [/^tira un dado e determina se sarà fisica o speciale/, (_, fx) => { fx.copy = { from: "random" }; }],
  [/^la mossa diventa una copia esatta/, () => {}],
  [/^se l'utilizzatore non ha lo stato sonno, la mossa fallisce$/, (_, fx) => { fx.asleep = true; }],
  [/^scegli a caso una mossa appresa dall'utilizzatore/, (_, fx) => { fx.copy = { from: "own" }; }],
  [/^invece di tirare per svegliarsi/, () => {}],
  [/^puoi ripetere .* fino a 5 volte nello stesso round$/, (_, fx) => { fx.again = 5; }],

  // ---- items ----
  [/^il pokémon riutilizza uno strumento/, () => special("recycle")],
  [/^\S+ non può essere utilizzata più di 3 volte per lotta/, () => {}],
  [/^se l'utilizzatore sta tenendo una bacca, ne attiva l'effetto, in seguito, aumenta di 2 la difesa/, (_, fx) => { need(fx, "berry"); return [special("eat"), { op: "boost", who: "self", stats: ["difesa"], by: 2 }]; }],

  // ---- one or the other ----
  [/^la riserva dei danni di questa mossa può essere tirata sia con|^se la forza dell'utilizzatore è maggiore di speciale, questa mossa diventa fisica/, flag({ either: true })],
  [/^scegli quale è più conveniente/, () => {}],
];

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
    .replace(/S\.T\.A\.B\./g, "STAB,").replace(/\bpag\.\s*/gi, "pag ").replace(/Dif\. Sp\./gi, "Difesa Speciale")
    .split(/(?<=[.!])\s*(?=[*\p{Lu}]|l’Utilizz|in seguito)|\n+(?=[*])/u)
    .map((s) => s.replace(/^\s*[*\-–]\s*/, "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, ""))
    .filter(Boolean);
}

/** Reads one sentence into the move; false = nobody knows what it means. */
function understand(t: string, fx: MoveFx): boolean {
  return [PRECISE, RULES].some((rules) => rules.some(([re, f]) => {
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
  }));
}

export function moveFx(m: Pick<MoveEntry, "effect" | "damage" | "category" | "power" | "accuracy" | "name" | "type">): MoveFx {
  const fx: MoveFx = {
    target: "foe", area: false, many: null, or_ally: false, ranged: m.category.startsWith("speciale"), tags: [], low: 0, sharp: false, sure: false, lethal: false, reaction: null, late: null, only_reaction: false,
    repeat: 1, charge: null, finds: [], recharge: false, frenzy: false, recoil: false, ignore_defence: false, ignore_shield: false, shield: null, fixed: null, neutral: false, dice: null,
    uses_defence: false, always_super: false, super_on: [], always_crit: false, spares: false, bonus: [], first_round: false, asleep: false, again: 1, needs: null, miss_dice: 0, rounds: 0,
    effects: [], manual: [],
  };
  for (const s of sentences(m.effect)) {
    const t = plain(s);
    if (ASIDE.test(t) && !/^la lotta può terminare|decisi dal narratore$|^se utilizzata dal pokémon #/.test(t)) continue;
    if (!understand(t, fx)) fx.manual.push(s);
  }
  // Dances say so in their name; the one that calls the rain is not one of them.
  if (/danza|ballett/i.test(m.name) && !fx.effects.some((e) => e.op === "weather")) fx.tags.push("danza");
  // Dice that do not come from an attribute and a skill.
  const short = /^punti (classe|bellezza) mancanti$/i.exec(m.accuracy.text.trim());
  if (short) fx.missing = short[1]!.toLowerCase() as "classe" | "bellezza";
  if (/^volontà$/i.test(m.accuracy.text.trim())) fx.by_will = true;
  if (m.category.includes("/")) fx.either = true;
  if (/^ps rimanenti del bersaglio \+ \d/i.test(m.damage)) fx.dice = "their_left";
  if (fx.super_on.length && fx.effects.some((e) => e.op === "trap")) for (const e of fx.effects) if (e.op === "trap") e.dice ??= -3;
  if (fx.tags.includes("terreno") && !fx.effects.some((e) => e.op === "terrain")) fx.effects.push({ op: "terrain", kind: m.type === "psico" ? "psichico" : m.type === "elettro" ? "elettrico" : "erboso" });
  // "Changes the target's type into" the drawing of a type: the move's own.
  if (fx.tags.includes("tipo")) fx.effects.push({ op: "types", who: "foe", set: m.type as PkType });
  // An icon said that the target cannot leave; in words only how long it lasts.
  if (m.category === "supporto" && !fx.effects.length && !fx.manual.length && !fx.shield && fx.rounds === SCENE) fx.effects.push({ op: "block" });
  return fx;
}

export type Coverage = "automatica" | "parziale" | "manuale";
/** How much of a move the server does by itself. */
export function coverage(m: Pick<MoveEntry, "category" | "accuracy" | "damage"> & { id?: string; maneuver?: boolean }, fx: MoveFx): Coverage {
  // What any body can do is not a move of the list: the engine offers it by itself.
  if (m.maneuver) return BODY.has(m.id ?? "") ? "automatica" : "manuale";
  const rolls = (!!m.accuracy.traits?.length && !!m.accuracy.skills?.length) || !!(fx.either || fx.missing || fx.by_will || fx.copy);
  const hits = m.category !== "supporto" && (/^[\p{L}/]+\s*\+\s*[\d*]/u.test(m.damage) || fx.fixed !== null || fx.dice !== null || !!(fx.either || fx.power_dice || fx.finishes || fx.bide || fx.gift));
  const does = hits || fx.effects.length > 0 || fx.shield !== null || !!fx.copy;
  if (!rolls || !does || (m.category !== "supporto" && !hits)) return "manuale";
  return fx.manual.length ? "parziale" : "automatica";
}
const BODY = new Set(["imboscata", "afferrare", "aiutare-un-altro", "contrasto", "schivata", "difendi-un-alleato", "fuga"]);

// ---------- keywords ----------

export interface Keyword { key: string; name: string; text: string }
const TAGS: Record<string, [string, string]> = {
  suono: ["Tipo Suono", "Passa oltre sostituti, scudi di campo e ripari."], taglio: ["Tipo Taglio", "Alcune abilità rendono più forti i tagli."], pugno: ["Tipo Pugno", "Alcune abilità rendono più forti i pugni."],
  morso: ["Tipo Morso", "Alcune abilità rendono più forti i morsi."], proiettile: ["Tipo Proiettile", "Alcune abilità fermano i proiettili."], vento: ["Tipo Vento", "Alcune abilità reagiscono alle correnti d'aria."],
  polvere: ["Tipo Polvere", "Sui Pokémon di tipo Erba non ha effetto."], danza: ["Tipo Danza", "Alcune abilità rispondono alle danze."], scudo: ["Tipo Scudo", "Ripara dal colpo in arrivo. Usarne più di una nello stesso round è sempre più difficile."],
};
/** The words the rulebook marks a move with, each with what it means at the table. `key` names its picture, too. */
export function keywords(m: { category: string; fx: MoveFx }): Keyword[] {
  const { fx } = m;
  const out: Keyword[] = [];
  const add = (key: string, name: string, text: string) => { if (!out.some((x) => x.name === name)) out.push({ key, name, text }); };
  const has = (f: (e: Op) => boolean) => fx.effects.some(f);
  const special = (...what: Special[]) => has((e) => e.op === "special" && what.includes(e.what));
  const s = (n: number) => (n === 1 ? "1 successo" : `${n} successi`);
  if (fx.tags.includes("esclusiva")) add("esclusiva", "Mossa Esclusiva", "Appartiene a pochissimi Pokémon: non si può copiare.");
  if (fx.reaction !== null) add(`reazione_${fx.reaction}`, `Reazione ${fx.reaction}`, "Si può usare anche fuori dal proprio turno, prima che il colpo dell'avversario arrivi. Tra due reazioni vince il numero più alto.");
  if (fx.late !== null) add(`tardiva_${fx.late}`, `Reazione Tardiva ${fx.late}`, "Si può usare fuori dal proprio turno, ma solo dopo che l'altro ha finito la sua mossa.");
  if (fx.low) add(`precisione_${Math.min(5, fx.low)}`, `Bassa Precisione ${fx.low}`, `Difficile da controllare: toglie ${s(fx.low)} al tiro per colpire.`);
  if (fx.sure) add("inevitabile", "Mossa Inevitabile", "Non si può schivare, solo contrastare. Il tiro per colpire può comunque fallire.");
  if (fx.sharp) add("critico", "Critico Elevato", "Per un brutto colpo bastano 2 successi in più del necessario, invece di 3.");
  if (fx.always_crit) add("critico", "Brutto Colpo Sicuro", "Se va a segno è sempre un brutto colpo.");
  if (fx.lethal) add("letale", "Danno Letale", "Se si lotta senza pietà può ferire sul serio. Nelle lotte ufficiali è vietato.");
  if (fx.repeat > 1) add(fx.repeat === 2 ? "azione_doppia" : fx.repeat === 3 ? "azione_tripla" : "azioni_successive", fx.repeat === 2 ? "Azione Doppia" : fx.repeat === 3 ? "Azione Tripla" : "Azioni Successive", `Colpisce lo stesso bersaglio fino a ${fx.repeat} volte in un turno solo. Ogni colpo chiede un successo in più.`);
  if (fx.charge) add("carica", "Mossa Caricata", "Prima si carica, poi nel turno successivo parte: servono due azioni.");
  if (fx.charge?.hidden) add("fuori_tiro", "Fuori Tiro", "Mentre si carica, quasi nessuna mossa può raggiungere chi la usa.");
  if (fx.recharge) add("ricarica", "Deve Ricaricare", "Se va a segno, la prima azione del round dopo serve per riprendersi.");
  if (fx.frenzy) add("frenesia", "Frenesia", "Si ripete fino a 3 volte. Quando finisce, chi l'ha usata resta confuso.");
  if (fx.recoil) add("contraccolpo", "Contraccolpo", "Una parte del danno torna su chi la usa.");
  if (fx.fixed !== null) add("danno_fisso", "Danno Fisso", `Toglie sempre ${fx.fixed} PS: le difese non contano.`);
  if (fx.area) add("area", "Mossa ad Area", "Colpisce tutti quelli a tiro, compagni compresi.");
  else if (fx.many === "random") add("casuale", "Bersaglio Casuale", "Chi viene colpito lo decide il caso.");
  else if (fx.many) add(fx.many === "foes" ? "bersagli" : "alleati", "Più Bersagli", "Raggiunge più di un bersaglio insieme.");
  if (fx.ranged && m.category.startsWith("fisica")) add("distanza", "Mossa a Distanza", "È fisica ma non tocca il bersaglio: le abilità che scattano al contatto non si attivano.");
  if (fx.copy) add("copia", "Mossa Copia", "Diventa un'altra mossa, con la sua potenza e i suoi effetti.");
  for (const t of fx.tags) if (TAGS[t]) add(t, ...TAGS[t]);
  if (fx.shield) add("scudo", ...TAGS.scudo!);
  if (has((e) => e.op === "screen")) add("campo_di_forza", "Campo di Forza", "Protegge tutto il lato del campo di chi la usa.");
  if (has((e) => e.op === "hazard")) add("trappola", "Trappola all'Entrata", "Resta a terra e colpisce chi entra in campo da quel lato.");
  if (has((e) => e.op === "trap")) add("danno_continuo", "Danno Continuo", "A fine round il bersaglio perde altri PS, finché dura.");
  if (has((e) => e.op === "block" || e.op === "trap") || special("block_all")) add("bloccato", "Blocco", "Chi ne è colpito non può uscire dal campo né fuggire.");
  for (const e of fx.effects) if (e.op === "heal") {
    if (e.hp >= 5) add("cura_completa", "Cura Completa", "Recupera fino a 5 PS. Costa 1 punto Volontà.");
    else if (e.hp === 3) add("cura_semplice", "Cura Semplice", "Recupera fino a 3 PS. Costa 1 punto Volontà.");
    else add("cura_minore", "Cura Minore", `Recupera ${e.hp} PS.`);
  }
  if (has((e) => e.op === "switch" && e.who === "self")) add("sostituzione", "Sostituzione dell'Utilizzatore", "Dopo la mossa chi la usa può lasciare il posto a un compagno.");
  if (has((e) => e.op === "switch" && e.who === "foe")) add("sostituzione_avversario", "Sostituzione dell'Avversario", "Costringe il bersaglio a lasciare il campo.");
  if (has((e) => e.op === "mark" && e.key === "open")) add("vulnerabile", "Vulnerabilità", "Chi la usa resta scoperto: il prossimo colpo gli fa 2 danni in più e non può reagire.");
  if (has((e) => "chance" in e && !!e.chance) || special("place_status")) {
    const most = Math.max(...fx.effects.map((e) => ("chance" in e && e.chance) || (e.op === "special" && e.what === "place_status" ? 3 : 0)));
    add("opportunita", `Dadi Opportunità ${most}`, "Si tirano a parte: basta un 6 perché l'effetto in più si attivi.");
  }
  if (fx.rounds >= SCENE && fx.effects.length) add("durata_scena", "Per l'Intera Scena", "Dura finché chi ne è toccato resta in campo.");
  else if (fx.rounds > 0 && fx.effects.length) add("durata", `Durata ${fx.rounds} Round`, "Poi l'effetto finisce da solo.");
  return out;
}

// ---------- abilities and held items ----------

/** What an ability or a held item changes; everything is optional. */
/** Things that hold or do not, with nothing to measure. "outside": it counts only out of a battle. */
export type Trait =
  | "outside" | "unaware" | "contrary" | "doubled" | "breaks" | "corrodes" | "tinted" | "sheer" | "friendly" | "synced" | "foresees" | "light_sleep" | "cursed" | "steady" | "angry" | "unnerves" | "protean" | "harvest"
  | "robs" | "robs_close" | "unhurt" | "reflects" | "reflects_downs" | "no_support" | "sticky" | "cheeks" | "clumsy" | "veil_stats" | "veil_status" | "veil_poison" | "tangled" | "far" | "rooted" | "gas" | "ooze" | "poison_heals"
  | "late" | "close_pierces" | "merciless" | "daze" | "nightmares" | "no_dodge" | "sure" | "sure_all" | "twice" | "chameleon" | "regal" | "regal_all" | "quick_claw" | "phantom" | "super_only" | "own_sun" | "no_weather" | "echoes" | "shell_full"
  | "straight" | "traps" | "traps_steel" | "traps_ground" | "backdraft" | "dynamo" | "dull" | "nurse" | "wing_first" | "cure_first" | "support_sure" | "slower_dice" | "lead"
  | "forecast" | "mimic" | "by_rom" | "any_type" | "symbiosis" | "bolts" | "void" | "dancer" | "swing" | "ripe" | "ruminate" | "slow_start" | "lazy" | "gloomy" | "fetch" | "drowsy" | "commander" | "one_move" | "watchful"
  | "exposed" | "weighed" | "clears" | "recoils" | "expels" | "ejects" | "boots" | "hastens" | "insured" | "umbrella" | "balloon" | "weights" | "riches" | "spray"
  | "disguise" | "rivalry" | "reckless" | "borrows" | "fuses" | "form";
export interface Passive {
  is?: Trait[];
  /** Another shape of the same species: which (a word of its name, "~next" the following one, "~other" the only other), when, and what comes with it. */
  form?: { word: string; when: "half_end" | "half" | "withdrawn" | "start" | "choice"; full?: boolean; will?: boolean; rank?: number; most?: boolean; immune?: boolean };
  /** It works only for these. */
  only?: string[];
  /** One move, the first it uses of that kind: stronger, or quicker, and all the others weaker. */
  choice?: { category?: "fisica" | "speciale"; power?: number; reaction?: number };
  /** Dice to hit; how much of a poor aim it makes up for. */
  aim_dice?: number; low_less?: number;
  /** What it brings upon its owner when the round ends. */
  ails?: Status;
  /** One chance to make the other hesitate, with blows of this kind. */
  flinch?: "fisica" | "speciale";
  /** What each shape lets it do. */
  stances?: { word: string; support: boolean }[];
  /** A layer that takes the first blows, and grows back in the snow. */
  ice?: { word: string; hp: number };
  /** The moves it fishes with. */
  gulp?: string[];
  /** Two moods, one round each. */
  moods?: [string, string];
  /** An attribute up for each shape. */
  shapes?: { word: string; stat: Stat; by: number }[];
  /** The one it hides in, by name. */
  mate?: string;
  /** Auras that turn against who spreads them. */
  inverts?: string[];
  /** Its moves of one kind are of another type. */
  turns?: { from: "normale" | "suono" | "tutte"; to: PkType };
  /** Dice to the damage of others too. */
  aura?: { types?: PkType[]; special?: boolean; who: "all" | "allies" | "team"; by: number }[];
  /** An attribute of all the others goes down by 2. */
  ruin?: Stat;
  /** The highest attribute goes up. */
  top?: { weather?: Weather; terrain?: Terrain };
  /** What touching it, or only hitting it, sets off. */
  on_hit?: { any?: boolean; weather?: Weather; terrain?: Terrain; hazard?: Hazard; burn?: boolean; perish?: boolean; slows?: boolean; ability?: "give" | "swap"; both?: boolean };
  /** Moves nobody can use while it is there. */
  bans?: string[];
  /** Attributes up the first time someone lowers one of its own. */
  spite?: { stats: Stat[]; by: number };
  /** Attributes raised while something holds. */
  boost?: { stats: Stat[]; by: number; weather?: Weather[]; status?: boolean; terrain?: Terrain; ailing?: Status[]; half?: boolean; always?: boolean; light?: boolean; partner?: string; team?: boolean }[];
  /** First time (or up to `max` times) it is hit by one of these types: attributes up, or one more die to its own moves of that type. */
  when_hit?: { types: PkType[]; stats: Stat[]; by: number; max: number; dice?: boolean; category?: "fisica" };
  immune?: PkType[];
  absorbs?: boolean;
  immune_status?: Status[] | "tutti";
  immune_weather?: Weather[] | "tutti";
  immune_tags?: string[];
  pinch?: PkType;
  dice?: { types?: PkType[]; tags?: string[]; power?: number; stab?: boolean; recoil?: boolean; contact?: boolean; physical?: boolean; weather?: Weather; multi?: boolean; name?: string; by: number }[];
  less?: { types?: PkType[]; tags?: string[]; category?: "fisica" | "speciale"; strong?: boolean; contact?: boolean; full?: boolean; by: number }[];
  contact?: { chance: number; status?: Status[]; degree?: number; hp?: number; boost?: { stats: Stat[]; by: number } };
  touch?: { chance: number; status: Status };
  enter?: { foe?: { stats: Stat[]; by: number }; weather?: Weather; terrain?: Terrain; halve_will?: boolean; self?: { stats: Stat[]; by: number; better?: boolean; fallen?: boolean }; does?: "trace" | "transform" | "scan" | "clear_screens" | "calm" | "copy_ups" | "host" };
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
  knock_out?: (Stat | "top")[];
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

const is = (...t: Trait[]) => (): Passive => ({ is: t });
const ABILITY: AbilityRule[] = [
  // ---- other shapes ----
  [/pari o inferiori al 50%, cambia nella sua forma (\w+) alla fine del round/, (m) => ({ is: ["form"], form: { word: m[1]!, when: "half_end" } })],
  [/pari o inferiori al 50%, cambia la sua forma con la successiva/, () => ({ is: ["form"], form: { word: "~next", when: "half_end", full: true, will: true } })],
  [/ripristina completamente i ps e cambia la sua forma in ["“]forma (\w+)["”]/, (m) => ({ is: ["form"], form: { word: m[1]!, when: "half_end", full: true, rank: 2 } })],
  [/pari o inferiori al 50% in battaglia, sostituisci \w+ con \w+ \((\w+)\) a ps completi/, (m) => ({ is: ["form"], form: { word: m[1]!, when: "half", full: true, immune: true } })],
  [/dopo esser stato sostituito durante la lotta, cambia nella sua forma (\w+)/, (m) => ({ is: ["form"], form: { word: m[1]!, when: "withdrawn" } })],
  [/all'inizio del round, \w+ può trasformarsi nella sua ["“]forma (\w+)["”]/, (m) => ({ is: ["form"], form: { word: m[1]!, when: "start", full: true, will: true } })],
  [/all'inizio del round, scegli una forma\. mentre è in forma (\w+) può usare solo mosse fisiche o speciali\. mentre è in forma (\w+), può usare solo mosse di supporto/, (m) => ({ is: ["form"], form: { word: "~other", when: "choice", most: true }, stances: [{ word: m[1]!, support: false }, { word: m[2]!, support: true }] })],
  [/ha (\d) ps aggiuntivi mentre è in ["“]forma (\w+)["”]/, (m) => ({ is: ["form"], ice: { word: m[2]!, hp: Number(m[1]) } })],
  [/usa le mosse (\w+) o (\w+), cambierà forma dopo aver inflitto danno/, (m) => ({ is: ["form"], gulp: [m[1]!, m[2]!] })],
  [/alla fine del round, cambia la forma di questo pokémon da ["“](\w+)["”] a ["“](\w+)["”]/, (m) => ({ is: ["form"], moods: [m[1]!, m[2]!] })],
  [/innesca un cambio di forma che combina/, is("form", "fuses")],
  [/aumenta di (\d) un attributo di questo pokémon a seconda della maschera/, (m) => ({ shapes: [...m.input.matchAll(/(\w+) \/ (\w+) = (\w+)/g)].flatMap((x) => [x[1]!, x[2]!].map((word) => ({ word, stat: statsIn(x[3]!)[0]!, by: Number(m[1]) }))) })],
  [/quando questo pokémon entra in campo, assume la forma di un altro pokémon della squadra/, is("disguise")],
  // ---- its type ----
  [/^il tipo di questo pokémon cambia a seconda del meteo/, is("forecast")],
  [/^se un terreno è attivo sul campo .*cambia il tipo primario/, is("mimic")],
  [/^cambia il tipo di questo pokémon a seconda di quello della rom/, is("by_rom")],
  [/può cambiare il proprio tipo a piacimento/, is("any_type")],
  // ---- the great weathers ----
  [/^quando questo pokémon entra in campo, (?:inizia|attiva) automaticamente (?:l'effetto|il) meteo ["“]?(vento misterioso|temporale|desertico)/, (m) => ({ enter: { weather: m[1]!.startsWith("vento") ? "vento" : (m[1] as Weather) } })],
  // ---- all the others ----
  [/^se questo pokémon bersaglia un avversario dello stesso genere/, is("rivalry")],
  [/puoi dichiarare che non userai mosse scudo/, is("reckless")],
  [/^ogni volta che un pokémon avversario viene sostituito, questo pokémon infliggerà 1 danno extra/, is("watchful")],
  [/^se un alleato perde o utilizza lo strumento tenuto/, is("symbiosis")],
  [/^una volta per round, se un pokémon usa una mossa basata sulla danza/, is("dancer")],
  [/^alla fine del round, ripristina i cambiamenti .*casuale e aumenta di 1 un altro/, is("swing")],
  [/^inverti gli effetti delle abilità (\w+) e (\w+)/, (m) => ({ inverts: [m[1]!, m[2]!] })],
  [/^le mosse che usano bacche per il loro effetto aggiuntivo/, is("ripe")],
  [/bacca come strumento tenuto .*può attivarne gli effetti due volte/, is("ruminate")],
  [/^durante i primi tre round della lotta, questo pokémon è sempre ultimo/, is("slow_start")],
  [/^tira la lealtà di questo pokémon a turni alterni/, is("lazy")],
  [/pari o inferiori al 50%, tira la sua lealtà richiedendo 2 successi per ogni azione/, is("gloomy")],
  [/diventano pari o inferiori al 50% torna nella sua pokeball|pari o inferiori al 50%, si ritira automaticamente nella sua poké ball/, is("bolts")],
  [/se il tiro di cattura fallisce, la poké ball non si rompe/, is("fetch")],
  [/^il pokémon è sempre afflitto dal problema di stato ["“]?sonno/, () => ({ is: ["drowsy"], immune_status: "tutti" })],
  [/^se un (\w+) alleato è in campo, aumenta di 2 gli attributi e le difese/, (m) => ({ is: ["commander"], mate: m[1]! })],
  [/entra in lotta, scegli una mossa\. questo pokémon può eseguire solo quella mossa/, () => ({ is: ["one_move"], boost: [{ stats: ["forza"], by: 1, always: true }] })],
  [/^una volta ogni 24 ore il pokémon può copiare l'abilità di un alleato/, is("borrows")],
  [/rimuovi tutti gli effetti attivi e nega ogni effetto mentre/, is("void")],
  // ---- phase 8 ----
  [/ha effetto solo fuori dalla lotta|alla fine della scena può aver trovato|può mangiare qualsiasi tipo di cibo|vasetto di miele|^aumenta la probabilità d'incontrare|^il peso del pokémon diminuisce|^aumenta il peso del pokémon/, is("outside")],
  [/puoi scegliere di ignorarli e aggiungere 2 dadi extra/, is("sheer")],
  [/^questo pokémon non subisce danno dalle mosse eseguite dai suoi alleati|non riceve danni da mosse eseguite dai propri alleati/, is("friendly")],
  [/^quando questo pokémon entra in campo, il narratore rivela .*strumento tenuto/, () => ({ enter: { does: "scan" } })],
  [/la stessa condizione verrà inflitta ad esso/, is("synced")],
  [/^se (?:il pokémon avversario ha un tipo, un'immunità o un'abilità|un tipo, mossa, strumento o abilità) (?:che )?impedirebbe/, is("breaks")],
  [/^ignora tutte le immunità dei pokémon avversari al danno di tipo veleno/, is("corrodes")],
  [/è resistente al tipo della mossa eseguita da questo pokémon, ignorala/, is("tinted")],
  [/^questo pokémon ignora ogni aumento o riduzione degli attributi/, is("unaware")],
  [/^gli effetti che ridurrebbero un attributo\/tratto di questo pokémon invece lo aumentano/, is("contrary")],
  [/è ridotto, si riduce di 1 punto aggiuntivo/, is("doubled")],
  [/ottiene un'azione gratuita per schivarla/, is("foresees")],
  [/necessiterà di 2 successi sul tiro di percezione per svegliarsi/, is("light_sleep")],
  [/tira 3 dadi opportunità per inibire quella mossa/, is("cursed")],
  [/la prima volta che questo pokémon è afflitto da tentennamento, aumenta di 1 la sua destrezza/, is("steady")],
  [/infligge un brutto colpo su questo pokémon, aumenta di 3 la forza/, is("angry")],
  [/^gli avversari non possono consumare le bacche/, is("unnerves")],
  [/cambia il suo tipo in quello della mossa/, is("protean")],
  [/la bacca ricresce alla fine della lotta/, is("harvest")],
  [/copia l'abilità di un avversario casuale/, () => ({ enter: { does: "trace" } })],
  [/attiva immediatamente gli effetti della mossa trasformazione/, () => ({ enter: { does: "transform" } })],
  [/ruberà lo strumento tenuto dell'avversario che colpisce con una mossa fisica da mischia/, is("robs_close")],
  [/ruba lo strumento tenuto dell'avversario che colpisce con una mossa fisica o speciale/, is("robs")],
  [/^il pokémon riceve danni solo da mosse fisiche e speciali, danno continuo/, is("unhurt")],
  [/^tutte le mosse di supporto che bersagliano questo pokémon .*bersagliano invece l'avversario/, is("reflects")],
  [/^tutti gli effetti degli avversari che riducono .*bersagliano invece l'avversario/, is("reflects_downs")],
  [/^né alleati né avversari possono bersagliare questo pokémon con mosse di supporto/, is("no_support")],
  [/^lo strumento tenuto da questo pokémon non può esser rimosso/, is("sticky")],
  [/recupera 2 ps ogni volta che mangia una bacca/, is("cheeks")],
  [/^gli strumenti tenuti non hanno effetto su questo pokémon/, is("clumsy")],
  [/^l'utilizzatore e i suoi alleati a portata non possono ricevere riduzioni/, is("veil_stats", "veil_status")],
  [/^l'utilizzatore e i suoi alleati a portata sono immuni ad avvelenamento/, is("veil_poison")],
  [/^mentre questo pokémon è confuso, tutte le mosse/, is("tangled")],
  [/^tutte le mosse di questo pokémon sono considerate a distanza/, is("far")],
  [/immune agli effetti (?:avversari che obbligano la sostituzione|delle mosse di sostituzione)/, is("rooted")],
  [/^finché questo pokémon è in campo, nega gli effetti delle abilità di tutti gli avversari/, is("gas")],
  [/colpito da una mossa che ne assorbe l'energia/, is("ooze")],
  [/^se questo pokémon è avvelenato o intossicato\. si cura di 1 ps/, is("poison_heals")],
  [/^questo pokémon è sempre ultimo nell'ordine di iniziativa/, is("late")],
  [/verranno ignorati dalle mosse fisiche da mischia di questo pokémon|colpisce con una mossa fisica da mischia, ignora tutte le mosse scudo/, is("close_pierces")],
  [/^se l'avversario è avvelenato o intossicato, tutte le mosse di questo pokémon infliggono sempre brutti colpi/, is("merciless")],
  [/avvelenato o intossicato a causa di una mossa usata da questo pokémon, infliggi anche lo stato confusione/, is("daze")],
  [/infliggi 1 danno neutrale a chiunque sia afflitto dalla condizione di stato sonno/, is("nightmares")],
  [/tutti gli avversari a portata non potranno schivare le mosse/, is("no_dodge")],
  [/^tutte le mosse fisiche e speciali dell'utilizzatore e dei suoi alleati .*inevitabili/, is("sure_all")],
  [/^tutte le riserve di danno di questo pokémon vengono tirate due volte/, is("twice")],
  [/subisce danno, il suo tipo cambia in quello della mossa/, is("chameleon")],
  [/^gli avversari non possono usare mosse di reazione contro questo pokémon/, is("regal")],
  [/^l'utilizzatore e gli alleati a portata non possono essere bersaglio di mosse .*reazione/, is("regal_all")],
  [/^tira 3 dadi opportunità all'inizio di ogni round.*va per primo/, is("quick_claw")],
  [/^la prima volta che questo pokémon riceverebbe danno .*riduci quel danno a zero/, is("phantom")],
  [/^questo pokémon riceve danno solo da problemi\/condizioni di stato, e mosse/, is("super_only")],
  [/ottiene tutti i benefici del meteo sole cocente/, is("own_sun")],
  [/^nega tutti gli effetti del meteo in campo/, is("no_weather")],
  [/aumenta un tratto o un attributo, aumenta lo stesso/, is("echoes")],
  [/ancora tutti i ps, riceve danno non molto efficace/, is("shell_full")],
  [/^ignora (?:gli effetti di mosse o abilità che cambierebbero il bersaglio|qualsiasi mossa o abilità che reindirizza)/, is("straight")],
  [/^tutti i bersagli a portata diventano bloccati/, is("traps")],
  [/^tutti i pokémon di tipo acciaio in campo.*sono bloccati/, is("traps_steel")],
  [/nel lato dell'avversario sono bloccati finché/, is("traps_ground")],
  [/sviene per i danni ricevuti .*pari ai ps che l'utilizzatore aveva/, is("backdraft")],
  [/subisce danno da una mossa di tipo vento, aggiungi 2 dadi.*tipo elettro|riceve danno da una mossa fisica o speciale, aggiungi 2 dadi.*tipo elettro/, (m) => ({ is: ["dynamo"], ...(m[0].includes("vento") ? { immune_tags: [] } : {}) })],
  [/^rimuove fino a 2 dadi opportunità/, is("dull")],
  [/^se un alleato nel campo di lotta è affetto da un problema di stato, alla fine del round/, is("nurse")],
  [/^aggiungi l'effetto ["“]reazione 1["”] a tutte le mosse di tipo volante/, is("wing_first")],
  [/mosse di supporto di questo pokémon con l'effetto di cura minore/, is("cure_first")],
  [/^le mosse di supporto di questo pokémon hanno gli effetti aggiuntivi ["“]inevitabile/, is("support_sure")],
  [/iniziativa inferiore rispetto al bersaglio, aggiungi 1 dado/, is("slower_dice")],
  [/^nessuno in campo può usare le mosse: (.+?) mentre/, (m) => ({ bans: m[1]!.split(/, | o /).map((x) => x.trim()) })],
  [/^le mosse di tipo normale .*(?:considerate di tipo|come se fossero di tipo) (\w+)/, (m) => ({ turns: { from: "normale", to: list(m[1]!)[0]! }, dice: [{ types: list(m[1]!), by: 1 }] })],
  [/^tutte le mosse di tipo suono di questo pokémon sono considerate di tipo (\w+)/, (m) => ({ turns: { from: "suono", to: list(m[1]!)[0]! } })],
  [/^tutte le mosse di questo pokémon sono considerate di tipo (\w+)/, (m) => ({ turns: { from: "tutte", to: list(m[1]!)[0]! }, dice: [{ types: list(m[1]!), by: 1 }] })],
  [/^aumenta di 2 la riserva di danno delle mosse di tipo (\w+) di tutti i pokémon in campo|^aggiungi 2 dadi alla riserva di danno delle mosse di tipo (\w+) di tutti i pokémon in campo/, (m) => ({ aura: [{ types: list(m[1] ?? m[2]!), who: "all", by: 2 }] })],
  [/^gli alleati a portata aggiungono 1 dado/, () => ({ aura: [{ who: "allies", by: 1 }] })],
  [/^aumenta di 1 lo speciale di tutti i pokémon alleati a portata/, () => ({ aura: [{ who: "allies", special: true, by: 2 }] })],
  [/^le mosse di tipo (\w+) usate da questo pokémon e dai suoi alleati aggiungono un dado/, (m) => ({ aura: [{ types: list(m[1]!), who: "team", by: 1 }] })],
  [/^riduce di 2 (.+?) di tutti (?:quelli|i pokémon) in campo, escluso l'utilizzatore/, (m) => ({ ruin: statsIn(m[1]!)[0]! })],
  [/^se il campo elettrico è attivo, aumenta di 1 l'attributo\/tratto più alto/, () => ({ top: { terrain: "elettrico" } })],
  [/^se il (?:meteo ["“]?)?sole cocente["”]? è attivo, aumenta di 1 l'attributo\/tratto più alto/, () => ({ top: { weather: "sole" } })],
  [/^mentre il meteo ["“]sole cocente["”] è attivo, aumenta di 2 la forza e la difesa speciale dell'utilizzatore e dei suoi alleati/, () => ({ boost: [{ stats: ["forza", "difesa_speciale"], by: 2, weather: ["sole"], team: true }] })],
  [/^(?:finché|mentre) campo (erboso|elettrico) è attivo, aumenta di (\d) (.+?) di questo pokémon/, (m) => ({ boost: [{ stats: statsIn(m[3]!), by: Number(m[2]), terrain: m[1] as Terrain }] })],
  [/^se questo pokémon è affetto da un problema di stato, aumenta di (\d) (la sua difesa)/, (m) => ({ boost: [{ stats: ["difesa"], by: Number(m[1]), status: true }] })],
  [/subisce qualsiasi grado di bruciatura, aumenta di 2 lo speciale/, () => ({ boost: [{ stats: ["speciale"], by: 2, ailing: ["bruciatura"] }] })],
  [/^quando questo pokémon viene avvelenato o intossicato, aumenta di 2 la sua forza/, () => ({ boost: [{ stats: ["forza"], by: 2, ailing: ["veleno", "intossicazione"] }] })],
  [/^quando i ps (?:di questo|del) pokémon (?:sono )?pari o inferiori al 50%, aumenta di (\d) (?:il suo attributo |la sua )?(speciale|forza, speciale e destrezza)(, ma)?/, (m) => ({ boost: [{ stats: statsIn(m[2]!), by: Number(m[1]), half: true }, ...(m[3] ? [{ stats: ["difesa", "difesa_speciale"] as Stat[], by: -1, half: true }] : [])] })],
  [/aumento permanente all'attributo di forza/, () => ({ strength_by_rank: true })],
  [/aumento permanente di 2 all'attributo di speciale/, () => ({ boost: [{ stats: ["speciale"], by: 2, always: true }] })],
  [/^la prima volta che questo pokémon usa o perde lo strumento tenuto.*aumenta di 2/, () => ({ boost: [{ stats: ["destrezza"], by: 2, light: true }] })],
  [/^se un pokémon alleato in campo ha l'abilità ["“](\w+|più)["”].*aumenta di 2 lo speciale/, (m) => ({ boost: [{ stats: ["speciale"], by: 2, partner: m[1]! }] })],
  [/^finché il meteo sole cocente|^mentre il meteo ["“]sole cocente["”] è attivo, questo pokémon riceverà 1 danno/, (m) => (m[0].includes("riceverà") ? { each_round: { hp: -1, weather: ["sole"] }, immune: ["acqua"], absorbs: true, less: [{ types: ["fuoco"], by: -1 }] } : {})],
  [/^(?:tutte )?le mosse (?:fisiche o speciali )?di tipo (\w+) usate da questo pokémon (?:aggiungono 1|hanno 2)/, (m) => ({ dice: [{ types: list(m[1]!), by: /hanno 2/.test(m[0]) ? 2 : 1 }] })],
  [/^le mosse di tipo suono usate da questo pokémon ottengono 1 dado/, () => ({ dice: [{ tags: ["suono"], by: 1 }], less: [{ tags: ["suono"], by: 2 }] })],
  [/^aggiungi (\d) dad[oi] extra alla riserva di danno (?:a|di|delle) (?:tutte le )?mosse (?:fisiche e speciali )?di tipo (?!pugno|morso|taglio|suono|proiettile)(\w+)/, (m) => ({ dice: [{ types: list(m[2]!), by: Number(m[1]) }] })],
  [/aggiungi (\d) dadi extra alla riserva di danno delle mosse di tipo (acqua) di questo pokémon/, (m) => ({ dice: [{ types: list(m[2]!), by: Number(m[1]) }], less: [{ types: ["fuoco"], by: 1 }] })],
  [/^aggiungi 1 dado extra alla riserva di danno a tutte le mosse di tipo taglio/, () => ({ dice: [{ tags: ["taglio"], by: 1 }] })],
  [/^aggiungi 2 dadi extra alla riserva di danno delle mosse che includono ["“](\w+)["”] e ["“](\w+)["”]/, (m) => ({ dice: [{ name: m[1]!, by: 2 }, { name: m[2]!, by: 2 }] })],
  [/le mosse fuoco ottengono 2 dadi extra/, () => ({ pinch: "fuoco", dice: [{ types: ["fuoco"], by: 2 }] })],
  [/^riduci di 2 il danno che questo pokémon riceve da tutte le mosse fisiche/, () => ({ less: [{ category: "fisica", by: 2 }] })],
  [/^riduce di 2 il danno inflitto a questo pokémon da tutte le mosse speciali/, () => ({ less: [{ category: "speciale", by: 2 }] })],
  [/^riduci di 2 i danni inflitti a questo pokémon da tutte le mosse fisiche da mischia/, () => ({ less: [{ contact: true, by: 2 }] })],
  [/^riduci di 2 il danno totale inflitto a questo pokémon dalle mosse super efficaci/, () => ({ less: [{ strong: true, by: 2 }] })],
  [/ps di questo pokémon sono al massimo, riduce di (\d) il danno|^se questo pokémon ha tutti i ps, riduce di (\d) il danno/, (m) => ({ less: [{ full: true, by: Number(m[1] ?? m[2]) }] })],
  [/^questo pokémon non può essere afflitto dai problemi di stato\..*riduce di 3 il danno totale delle mosse di tipo spettro/, () => ({ immune_status: ["bruciatura", "paralisi", "congelamento", "veleno", "intossicazione", "sonno"], less: [{ types: ["spettro"], by: 3 }] })],
  [/^questo pokémon non subisce danni dai problemi di stato avvelenamento e intossicazione/, () => ({ immune_status: ["veleno", "intossicazione"] })],
  [/^questo pokémon infligge 1 danno extra con le mosse super efficaci/, () => ({ strong_plus: 1 })],
  [/con una mossa fisica da mischia, tira 3 dadi opportunità per infliggere intossicazione/, () => ({ touch: { chance: 3, status: "intossicazione" } })],
  [/^(?:altri|gli altri) pokemon non possono ridurre|^gli altri pokémon non possono ridurre gli attributi/, () => ({ keeps: "tutti" })],
  [/ridurrebbe la forza di questo pokémon, nega quell'effetto e aumentala di 2/, () => ({ keeps: ["forza"] })],
  [/^la prima volta che questo pokémon subisce danno da una mossa fisica o speciale, aumenta di 1 la sua difesa/, () => ({ when_hit: { types: [], stats: ["difesa", "difesa_speciale"], by: 1, max: 1 } })],
  [/^la prima volta che questo pokémon subisce danno da una mossa di tipo (fuoco o acqua), aumenta di 3 la sua destrezza/, () => ({ when_hit: { types: ["fuoco", "acqua"], stats: ["destrezza"], by: 3, max: 1 } })],
  [/sviene a causa di una mossa (?:fisica o speciale )?(?:usata da|di) quest[oa] (?:pokémon|ultracreatura), aumenta di 1 (?:il suo |lo |la sua |l')?(speciale|forza|attributo\/tratto più alto)/, (m) => ({ knock_out: [m[1]!.startsWith("attributo") ? "top" : (m[1] as Stat)] })],
  [/entra in campo, inizia automaticamente l'effetto meteo ["“](pioggia|sole cocente|bufera|neve|tempesta di sabbia)["”]/, (m) => ({ enter: { weather: weatherIn(m[1]!)! } })],
  [/entra in campo, attiva automaticamente gli effetti di campo (erboso|elettrico|psichico|nebbioso)/, (m) => ({ enter: { terrain: m[1] as Terrain } })],
  [/entra in campo, aumenta di 2 la (difesa|sua forza)/, (m) => ({ enter: { self: { stats: [m[1] === "difesa" ? "difesa" : "forza"], by: 2 } } })],
  [/entra in campo analizza gli avversari/, () => ({ enter: { self: { stats: ["forza", "speciale"], by: 1, better: true } } })],
  [/entra in campo, aumenta di 1 la sua forza e il suo speciale per ogni alleato che è svenuto/, () => ({ enter: { self: { stats: ["forza", "speciale"], by: 1, fallen: true } } })],
  [/entra in campo, rimuove tutti i campi di forza/, () => ({ enter: { does: "clear_screens" } })],
  [/entra in campo, può spendere 1 punto volontà per curare fino a 3 ps/, () => ({ enter: { does: "host" } })],
  [/entra in campo, rimuove tutti gli aumenti e le riduzioni/, () => ({ enter: { does: "calm" } })],
  [/entra in campo, se un alleato ha un attributo o tratto aumentato/, () => ({ enter: { does: "copy_ups" } })],
  [/colpisce questo pokémon con una mossa fisica da mischia, riduce di 1 il suo attributo destrezza/, () => ({ contact: { chance: 0, boost: { stats: ["destrezza"], by: -1 } } })],
  [/colpito da una mossa fisica da mischia, riduce di 1 la destrezza di tutti/, () => ({ on_hit: { slows: true } })],
  [/sparge automaticamente fielepunte/, () => ({ on_hit: { hazard: "fielepunte" } })],
  [/fa iniziare gli effetti del meteo ["“]tempesta di sabbia/, () => ({ on_hit: { weather: "sabbia" } })],
  [/inizia automaticamente gli effetti di campo erboso/, () => ({ on_hit: { any: true, terrain: "erboso" } })],
  [/viene colpito da una mossa fisica o speciale, infligge bruciatura/, () => ({ on_hit: { any: true, burn: true } })],
  [/sviene dopo tre round a meno che/, () => ({ on_hit: { perish: true } })],
  [/^se questo pokémon colpisce un nemico con una mossa fisica da mischia, scambia la sua abilità/, () => ({ on_hit: { ability: "swap" } })],
  [/^(?:se|quando) questo pokémon colpisce o viene colpito (?:con|da) una mossa fisica da mischia, (?:l'abilità dell'avversario viene cambiata|cambia l'abilità)/, () => ({ on_hit: { ability: "give", both: true } })],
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

const only = (m: RegExpExecArray) => { const w = /solo ([^:]+?) (?:una|un|guantoni|queste) /.exec(m.input)?.[1]; return w ? { only: w.split(/ e /).map((x) => x.trim()) } : {}; };
const ITEM: AbilityRule[] = [
  [/guadagnano l'effetto critico elevato|conferisce critico elevato|dà l'effetto critico elevato/, (m) => ({ sharp: true, ...only(m) })],
  [/aumenta la loro forza di (\d)|(?:adorano|la adorano) e ne aumenta (?:la )?(forza e speciale|forza) di (\d)/, (m) => ({ boost: [{ stats: m[2] ? statsIn(m[2]) : ["forza"], by: Number(m[1] ?? m[3]), always: true }], ...only(m) })],
  [/aggiunge (\d) dadi al tiro di precisione/, (m) => ({ aim_dice: Number(m[1]) })],
  [/rimuove tutte le riduzioni di attributi e tratti\. monouso/, is("clears")],
  [/rimuove tutte le immunità del portatore/, is("exposed")],
  [/riduce la destrezza dell'utilizzatore di 1 e rimuove l'immunità/, () => ({ is: ["weighed"], boost: [{ stats: ["destrezza"], by: -1, always: true }] })],
  [/l'utilizzatore ottiene una bruciatura|il portatore è avvelenato/, (m) => ({ ails: m[0].includes("bruciatura") ? "bruciatura" : "veleno" })],
  [/scegli una mossa (fisica|speciale): aumenta la sua potenza di (\d)/, (m) => ({ choice: { category: m[1] as "fisica" | "speciale", power: Number(m[2]) } })],
  [/aumenta l'iniziativa di (\d)\. scegli una mossa: ottiene reazione (\d)/, (m) => ({ initiative: Number(m[1]), choice: { reaction: Number(m[2]) } })],
  [/le mosse (fisiche|speciali) ottengono 1 dado opportunità per far tentennare/, (m) => ({ flinch: m[1] === "fisiche" ? "fisica" : "speciale" })],
  [/aggiungi l'effetto contraccolpo e 2 dadi extra/, () => ({ is: ["recoils"], dice: [{ by: 2 }] })],
  [/dopo che il portatore subisce danno, l'avversario viene sostituito/, is("expels")],
  [/dopo che ha subito danno, il portatore viene sostituito/, is("ejects")],
  [/rende immuni alle trappole/, is("boots")],
  [/aumenta speciale di 1 dopo aver usato una mossa basata sul suono/, is("spray")],
  [/rimuove il periodo di carica di una mossa caricata/, is("hastens")],
  [/dopo che è stato colpito da una mossa superefficace/, is("insured")],
  [/riduci la bassa precisione delle mosse di massimo (\d) punti/, (m) => ({ low_less: Number(m[1]) })],
  [/raddoppia i premi in denaro/, is("outside", "riches")],
  [/il portatore ignora gli effetti del meteo/, is("umbrella")],
  [/dà immunità al tipo terra.*scoppia non appena/, () => ({ is: ["balloon"], immune: ["terra"] })],
  [/pesi che riducono la destrezza di 1 ma aumentano un altro/, () => ({ is: ["weights"], boost: [{ stats: ["destrezza"], by: -1, always: true }] })],
  [/aumenta di 1 difesa e dif\. sp\. di un pokémon al stadio evolutivo base o intermedio/, () => ({ boost: [{ stats: ["difesa", "difesa_speciale"], by: 1, always: true, partner: "~cresce" }] })],
  [/infligge 1 danno al portatore alla fine del round/, () => ({ each_round: { hp: -1 } })],
  [/mosse e abilità che si attivano con una mossa fisica da mischia non si attivano/, is("far")],
  [/se questo pokémon si infatua, anche l'avversario lo farà/, is("synced", "lead")],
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
/**
 * What an item does, in words. Of one to hold the column of the effects is drawn, and what was read there are
 * scraps («Aggiungi a:»): the description says it all, but for the whole sentences.
 */
export const itemText = (i: Pick<ItemEntry, "effect" | "description" | "held">): string | null =>
  i.held ? [i.description, /^.{20,}\.$/.test(i.effect ?? "") ? i.effect : ""].filter(Boolean).join(" ") : i.effect;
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
