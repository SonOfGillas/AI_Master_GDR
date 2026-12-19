import { describe, expect, it } from "vitest";

import { bridgeQuery } from "../src/retrieval/search";
import { estimateTokens, ftsQuery, stems } from "../src/text/normalize";

describe("stemming in the Workers runtime", () => {
  it("stems Italian with Snowball", () => {
    expect(stems("abbandonata abbandonate abbandonare", "it")).toEqual(["abbandon", "abbandon", "abbandon"]);
    expect(stems("Il ladro si nasconde nell'ombra", "it")).toEqual(["ladr", "nascond", "ombra"]);
    expect(stems("ladri nascondono", "it")).toEqual(["ladr", "nascond"]);
  });

  it("stems English with Snowball", () => {
    expect(stems("running skills dodging", "en")).toEqual(["run", "skill", "dodg"]);
    expect(stems("The investigator makes a Sanity roll", "en")).toEqual(["investig", "make", "saniti", "roll"]);
  });

  it("builds a safe FTS query", () => {
    expect(ftsQuery('Spot "Hidden" OR NOT x*', "en")).toBe('"spot" OR "hidden"');
    expect(ftsQuery("", "it")).toBe("");
  });

  it("estimates tokens per language", () => {
    expect(estimateTokens("a".repeat(35), "it")).toBe(10);
    expect(estimateTokens("a".repeat(40), "en")).toBe(10);
  });
});

describe("bridgeQuery (16.5)", () => {
  const glossary = [
    { term_play: "Pronto Soccorso", term_source: "First Aid" },
    { term_play: "inseguimento", term_source: "Chase" },
  ];
  it("keeps glossary terms and names, drops the Italian words", () => {
    expect(bridgeQuery("Quanti punti ferita fa recuperare il pronto soccorso?", "it", glossary)).toBe("First Aid");
    expect(bridgeQuery("Comincia un inseguimento fino alla casa di Winscott", "it", glossary)).toBe("Chase Winscott");
  });
  it("returns nothing when there is nothing to bridge", () => {
    expect(bridgeQuery("Quando vengo attaccato posso schivare?", "it", glossary)).toBe("");
  });
  it("keeps a single English term typed as it is", () => {
    expect(bridgeQuery("Stealth", "it", [])).toBe("Stealth");
  });
});

describe("extractJson", () => {
  it("parses fenced JSON and repairs an answer cut off by max_tokens", async () => {
    const { extractJson } = await import("../src/llm/client");
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    const cut = '{"sintesi": "Prove percentuali.", "glossario": [{"it": "Furtività", "orig": "Stealth"}, {"it": "Schiv';
    expect(extractJson(cut)).toEqual({ sintesi: "Prove percentuali.", glossario: [{ it: "Furtività", orig: "Stealth" }] });
    expect(() => extractJson("niente json")).toThrow();
  });
});
