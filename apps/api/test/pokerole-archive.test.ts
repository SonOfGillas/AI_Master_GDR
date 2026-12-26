import { describe, expect, it } from "vitest";

import { secretsIn, sections } from "../src/games/pokerole/archive";

const squeeze = (t: string) => t.replace(/\s+/g, "");
/** Nothing may be cut: every line of the text is in a section, as its title or in its cards. */
const missing = (text: string) => {
  const all = squeeze(sections(text).map((s) => s.title + s.parts.join("")).join(""));
  return text.split("\n").filter((l) => !all.includes(squeeze(l.replace(/^#+ /, "").replace(/ #+$/, ""))));
};

describe("the script as an archive", () => {
  const table = ["| Via | Che cosa succede |", "| --- | --- |", ...Array.from({ length: 80 }, (_, i) => `| Strada ${i} | ${"Un carro passa piano nella nebbia. ".repeat(3)}|`)].join("\n");
  const text = `Due righe prima di tutto.

# Il mondo

## La gente

### 1. Orsola, la guardiana (50)

Parla piano.

- **Nasconde:** ha spento lei il faro. Lo fece per paura.

**In lotta**

${"Lotta con calma e non colpisce chi è a terra. ".repeat(30)}

**Squadra vera**

- **Granchione**: forte.

## Le vie

${table}

## Elenco

${Array.from({ length: 900 }, (_, i) => `Voce ${i}`).join(" · ")}

\`\`\`
# non è un titolo
\`\`\`
`;

  it("every line is kept, and every card is small", () => {
    const s = sections(text);
    expect(missing(text)).toEqual([]);
    expect(s.map((x) => x.title)).toEqual(["Inizio", "Il mondo", "La gente", "1. Orsola, la guardiana (50)", "Le vie", "Elenco"]);
    expect(s[3]!.path).toBe("Il mondo > La gente > 1. Orsola, la guardiana (50)");
    expect(s[3]!.parts.map((p) => p.split("\n")[0])).toEqual(["Parla piano.", "**Squadra vera**"]);
    expect(s[4]!.parts.length).toBeGreaterThan(2);
    // A table cut in two keeps its header.
    for (const p of s[4]!.parts) expect(p.startsWith("| Via | Che cosa succede |\n| --- |")).toBe(true);
    expect(Math.max(...s.flatMap((x) => x.parts.map((p) => p.length / 3.5)))).toBeLessThan(1_000);
  });

  it("a text without titles goes by its chapters, or by its paragraphs", () => {
    const plain = `Atto I: il molo\nLa nebbia sale.\n\nAtto II: la grotta\nLe lampade sono qui.\nLa scena si chiude, e poi basta.`;
    expect(sections(plain).map((s) => s.title)).toEqual(["Atto I: il molo", "Atto II: la grotta"]);
    expect(missing(plain)).toEqual([]);
    const flat = "Una riga qualunque della storia.\n\n".repeat(400);
    expect(missing(flat)).toEqual([]);
    expect(sections(flat)[0]!.parts.length).toBeGreaterThan(3);
    expect(sections("")).toEqual([]);
  });

  it("what the author calls a secret is one", () => {
    expect(secretsIn(sections(text)[3]!.parts[0]!)).toEqual(["ha spento lei il faro.", "Lo fece per paura."]);
    expect(secretsIn("- **Vuole:** partire presto la mattina.")).toEqual([]);
  });
});
