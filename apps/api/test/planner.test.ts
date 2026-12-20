import { describe, expect, it } from "vitest";

import { cryptoRng } from "../src/dice/rng";
import { CLOSINGS, OPENINGS, narratorPlan, parseTurnPlan, pickConstraints, renderPresence, type Constraints } from "../src/match/planner";

describe("Phase 5 planner helpers", () => {
  it("never repeats an opening or a closing within 5 turns (10.5)", () => {
    const recent: Constraints[] = [];
    for (let i = 0; i < 200; i++) {
      const c = pickConstraints(cryptoRng, recent);
      expect(recent.slice(0, 4).map((x) => x.apertura)).not.toContain(c.apertura);
      expect(recent.slice(0, 4).map((x) => x.chiusura)).not.toContain(c.chiusura);
      expect(OPENINGS).toContain(c.apertura);
      expect(CLOSINGS).toContain(c.chiusura);
      recent.unshift(c);
    }
  });

  it("drops the beats of the branches that did not happen (11.2)", () => {
    const r = parseTurnPlan({
      valutazione: { esito: "procedi" },
      battute: [{ testo: "sempre", condizione: "sempre" }, { testo: "se riesce", condizione: "successo:n1" }, { testo: "se fallisce", condizione: "fallimento:n1" }],
    });
    expect(r.ok).toBe(true);
    const text = narratorPlan(r.ok ? r.value : (null as never), { n1: false });
    expect(text).toContain("- sempre");
    expect(text).toContain("- se fallisce");
    expect(text).not.toContain("se riesce");
  });

  it("lists who has no recorded position instead of guessing", () => {
    const { text, split } = renderPresence({ "scena.luogo": "Faro" }, [{ name: "Ada Ferri", npc: false }], "Ada Ferri");
    expect(split).toBe(false);
    expect(text).toBe("Posizione non registrata: Ada Ferri (ultimo luogo della scena: Faro). Dalla al primo momento utile.");
  });
});

describe("long texts are shortened, not rejected (Riccardo, 20/12/2026)", () => {
  it("accepts a preparation whose «ritmo» is far over the limit", async () => {
    const { PrepSchema } = await import("../src/match/prep");
    const scene = (id: string, verso: string) => ({ id, titolo: `Scena ${id}`, scopo: "x", cosa_succede: "y", uscite: [{ se: "vanno avanti", verso }] });
    const r = PrepSchema.safeParse({
      dove_siamo: "Al faro.", obiettivo_sessione: "Salire.", scene: [scene("s1", "s2"), scene("s2", "fine")], scena_corrente: "s1",
      ritmo: "lento ".repeat(200), note_per_il_master: "nota ".repeat(1000), reazioni_previste: Array.from({ length: 30 }, () => ({ se: "a", allora: "b" })),
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.ritmo.length).toBeLessThanOrEqual(400);
      expect(r.data.ritmo.endsWith("…")).toBe(true);
    }
  });
});
