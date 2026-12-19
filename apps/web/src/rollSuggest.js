// Suggestions while writing /roll (Riccardo, 19/12/2026): first what kind of roll, then the
// names of the character, then difficulty and bonus/penalty dice. Pure logic, no React.

export const CATEGORIES = [
  { kind: "abilita", label: "Abilità", detail: "una prova su un'abilità: Furtività, Ascoltare, Biblioteca…" },
  { kind: "caratteristica", label: "Caratteristica", detail: "una prova su Forza, Destrezza, Fortuna, Sanità…" },
  { kind: "attacco", label: "Attacco", detail: "per colpire con un'arma o a mani nude" },
  { kind: "danno", label: "Danno", detail: "il danno di un'arma, dopo che hai colpito" },
  { kind: "tabella", label: "Tabelle e follia", detail: "un tiro su una tabella del manuale: attacchi di follia e loro durata" },
  { kind: "dadi", label: "Dadi semplici", detail: "1d6, 1d100… senza usare la scheda" },
];

const COMMAND = /^\/(roll|tira)\s+(.*)$/i;
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * What to show for `text`. Returns { items, title } where an item is
 * { type: "command" | "category" | "option" | "modifier", label, detail, value?, apply(text) → new text },
 * and defaultIndex, the item highlighted at first (-1: none, Enter sends).
 */
export function suggest(text, options, modifiers, category) {
  if (!text.startsWith("/")) return { items: [], title: null };
  const head = text.split(/\s/)[0].toLowerCase();
  if (!COMMAND.test(text)) {
    // Still typing the command: "/", "/r", "/ti".
    if (text.includes(" ") || !("/roll".startsWith(head) || "/tira".startsWith(head))) return { items: [], title: null };
    return {
      title: "Comandi",
      items: [{ type: "command", label: "/roll", detail: "tira i dadi o fai una prova della tua scheda", apply: () => "/roll " }],
    };
  }
  const cmd = text.match(COMMAND)[1];
  const rest = text.match(COMMAND)[2];
  const prefix = `/${cmd} `;

  // A check already chosen: suggest difficulty and bonus/penalty dice not yet written.
  const chosen = options
    .filter((o) => o.check && norm(rest).startsWith(`${norm(o.insert)} `))
    .sort((a, b) => b.insert.length - a.insert.length)[0];
  if (chosen) {
    const after = norm(rest.slice(chosen.insert.length));
    const words = after.trim().split(/\s+/).filter(Boolean);
    const last = after.endsWith(" ") ? "" : words.at(-1) ?? "";
    const has = (w) => words.some((x) => x.startsWith(w));
    const items = modifiers
      .filter((m) => {
        const first = norm(m.insert.split(" ")[0]);
        if ((first === "difficile" || first === "estrema") && (has("difficile") || has("estrem"))) return false;
        if ((first === "bonus" || first === "penalita") && (has("bonus") || has("penalit"))) return false;
        return !last || norm(m.insert).startsWith(last);
      })
      .map((m) => ({
        type: "modifier",
        label: m.insert,
        detail: m.detail,
        apply: (t) => `${last ? t.slice(0, t.length - last.length) : t.endsWith(" ") ? t : `${t} `}${m.insert} `,
      }));
    // Halfway through a word, Enter completes it; after a space it sends the roll.
    return { title: `${chosen.label} ${chosen.value}: aggiungi se serve (oppure premi Invio)`, items, defaultIndex: last && items.length ? 0 : -1 };
  }

  const q = norm(rest.trim());
  if (!q && !category) {
    return {
      title: "Cosa vuoi tirare?",
      items: CATEGORIES.filter((c) => options.some((o) => o.kind === c.kind)).map((c) => ({
        type: "category",
        kind: c.kind,
        label: c.label,
        detail: c.detail,
        apply: (t) => t,
      })),
    };
  }
  const pool = options.filter((o) => !category || q || o.kind === category);
  const score = (o) => {
    const l = norm(o.label);
    const i = norm(o.insert);
    if (!q) return 1;
    if (l.startsWith(q) || i.startsWith(q)) return 3;
    if (l.split(/[\s(/]+/).some((w) => w.startsWith(q))) return 2;
    return l.includes(q) || i.includes(q) ? 1 : 0;
  };
  const items = pool
    .map((o) => ({ o, s: score(o) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || Number(a.o.base) - Number(b.o.base))
    .map(({ o }) => ({
      type: "option",
      kind: o.kind,
      label: o.label,
      value: o.value,
      base: o.base,
      detail: o.detail,
      apply: () => `${prefix}${o.insert}${o.check ? " " : ""}`,
    }));
  const cat = CATEGORIES.find((c) => c.kind === category);
  return { title: q ? `Tiri che contengono «${rest.trim()}»` : cat ? cat.label : null, items };
}
