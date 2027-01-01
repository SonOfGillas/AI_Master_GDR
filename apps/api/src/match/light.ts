// The light of the scene and the hour of the clock, in both games. In the trial of 1/1/2027 the scene said «prima luce a
// est» from five in the afternoon to eleven at night: the sky was copied from a plan to the next, and the hour was
// somewhere else. So the sky keeps only the weather, the hour says the light, and a plan that says another is sent back.

const PARTS: { name: string; re: RegExp; from: number; to: number }[] = [
  { name: "l'alba", re: /\b(prim[ae] luc[ei]|alba|albeggi\p{L}*|sole (?:che )?(?:sorge|nasce|spunta)|sorge il sole|si fa giorno)\b/iu, from: 4, to: 8.5 },
  { name: "la mattina", re: /\b(mattin[oa] presto|di primo mattino|di prima mattina|luce del mattino)\b/iu, from: 5, to: 11 },
  { name: "mezzogiorno", re: /\b(mezzogiorno|sole (?:è )?a picco)\b/iu, from: 11, to: 14.5 },
  { name: "il pomeriggio", re: /\b(pomeriggio|pomeridian\p{L}*)\b/iu, from: 12, to: 19 },
  { name: "il tramonto", re: /\b(tramont\p{L}*|imbrunire|crepuscolo|sole (?:che )?(?:cala|scende)|cala il sole)\b/iu, from: 16, to: 21.5 },
  { name: "la notte", re: /\b(è notte|notte fonda|piena notte|buio pesto|cielo stellato|le stelle|la luna (?:è )?(?:alta|piena))\b/iu, from: 19.5, to: 30 },
];
/** Of another moment than this one: yesterday, tomorrow, until, a way of saying. */
const ELSEWHEN = /\b(domani|ieri|stanotte|stasera|stamattina|scors\p{L}*|prossim\p{L}*|prima (?:di|del|dell|della)|entro|fino a\p{L}*|verso|dopo|ogni|aspett\p{L}*|attend\p{L}*|quando|sarà|saranno|torn\p{L}*|era(?:no)?|mai|sempre|sembra\p{L}*|come)\b/iu;
const inside = (p: { from: number; to: number }, h: number) => (h >= p.from && h <= p.to) || h + 24 <= p.to;
const hour = (time: string) => Number(time.slice(11, 13)) + Number(time.slice(14, 16)) / 60;

/** The weather without the hour: «prima luce a est, aria fredda» is «aria fredda». What has no part of the day stays. */
export const onlyWeather = (sky: string): string => sky.split(/\s*[,;]\s*/).filter((x) => !PARTS.some((p) => p.re.test(x)) && !/\b(mattin\p{L}*|sera|serata|notte|giorno|luce)\b/iu.test(x)).join(", ").trim();

/** What light there is, for who tells. `time`: as the clock writes it. */
export function lightAt(time: string): string {
  const h = hour(time);
  if (h < 4.5) return "è notte: buio, luci artificiali";
  if (h < 6) return "è quasi l'alba: il cielo comincia appena a schiarire";
  if (h < 8) return "è mattina presto: luce bassa";
  if (h < 11.5) return "è mattina: luce piena";
  if (h < 14) return "è mezzogiorno: sole alto";
  if (h < 17) return "è pomeriggio: luce piena";
  if (h < 19) return "è tardo pomeriggio: la luce cala";
  if (h < 21) return "è sera: il sole è andato giù o sta andando";
  return "è notte: buio, luci artificiali";
}

/** A fact that says it is another part of the day than it will be at the end of the turn; null = none. */
export function wrongLight(facts: string[], from: string, to: string): string | null {
  const [a, b] = [hour(from), hour(to)];
  for (const f of facts) for (const s of f.replace(/«[^»]*»|"[^"]*"|“[^”]*”/g, " ").split(/[.!?;\n]+/)) {
    if (ELSEWHEN.test(s)) continue;
    const p = PARTS.find((x) => x.re.test(s));
    // It may be true at the beginning, at the end, or somewhere in between when the turn is long.
    if (p && !inside(p, a) && !inside(p, b) && (Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 3_600_000 < 6) return `nei fatti è ${p.name.replace(/^l[a']\s?|^il\s/, "")} («${s.trim().slice(0, 80)}»), ma alla fine del turno sono le ${to.slice(11)}: ${lightAt(to)}. Correggi la luce, o il tempo che passa`;
  }
  return null;
}
