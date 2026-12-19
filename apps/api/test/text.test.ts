import { describe, expect, it } from "vitest";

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
