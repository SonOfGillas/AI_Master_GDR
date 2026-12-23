// How a place looks: classes for scene.css, from what the Master says of it.

const HABITATS = ["citta", "pianura", "foresta", "montagna", "grotta", "deserto", "vulcano", "acqua", "ghiaccio"];
const LIGHTS = { notte: "night", sera: "night", alba: "dusk", tramonto: "dusk" };
const WEATHER = [["storm", /bufera|grandin/], ["snow", /nev(?!oso)/], ["sand", /sabbia/], ["rain", /piogg|piove|tempor|acquazz|diluvi/], ["fog", /nebbi|foschi|brum/], ["sun", /\bsole\b|soleggiat|seren|limpid/]];
const BATTLE = { sole: "sun", pioggia: "rain", sabbia: "sand", neve: "snow", bufera: "storm" };

/** Place and hour: a cave is always the same, whatever the hour outside. */
export function placeClass(scene) {
  const habitat = HABITATS.includes(scene?.habitat) ? scene.habitat : "arena";
  const light = habitat === "grotta" ? null : LIGHTS[scene?.moment];
  return `hab-${habitat}${light ? ` ${light}` : ""}`;
}
/** The weather the Master describes in words. */
export const weatherOf = (text) => WEATHER.find(([, re]) => re.test(String(text ?? "").toLowerCase()))?.[0] ?? null;
/** In a battle only the weather that counts is seen. */
export const battleWeather = (weather) => (weather ? BATTLE[weather.kind] ?? null : null);

/** What has just happened to one in the battle: HP lost and got back, and the type of the last blow. */
export function blows(news, id) {
  const of = (kind) => news.filter((x) => x.kind === kind && x.mon === id && x.n > 0);
  const hits = of("hit");
  const sum = (xs) => xs.reduce((n, x) => n + x.n, 0);
  return { lost: sum(hits), healed: sum(of("heal")), type: hits.findLast((x) => x.type)?.type ?? null };
}
