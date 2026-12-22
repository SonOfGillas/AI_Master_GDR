import { describe, expect, it } from "vitest";

import { cryptoRng } from "../src/dice/rng";
import { resolveSlots, startCombat, tightenCombat } from "../src/match/combat";
import { attackKind, burstHits, extremeDamage, firearmDice, impales, maneuverDice, maneuverEffect, opposed, rollArgs, volleySize, weaponFromNote } from "../src/match/attack";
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

describe("two wordings of one place are one group (live test, 20/12/2026)", () => {
  const party = [{ name: "Ada Ferri", npc: false }, { name: "Bruno Neri", npc: true }];
  it("merges a detailed and a short wording, keeps both times for the Master", () => {
    const { text, split } = renderPresence({
      "posizione.ada_ferri": { chi: "Ada Ferri", luogo: "Scala del faro di Punta Nera, presso la porta della lanterna", momento: "pochi istanti dopo il crollo" },
      "posizione.bruno_neri": { chi: "Bruno Neri", luogo: "scala del faro", momento: "subito dopo" },
      "intorno.scala_del_faro": [{ nome: "Il guardiano" }],
    }, party, "Ada Ferri");
    expect(split).toBe(false);
    expect(text).toContain("Party (qui agisce il PG di questo turno): Ada Ferri, Bruno Neri (PNG del party) — Scala del faro di Punta Nera, presso la porta della lanterna");
    expect(text).toContain("momenti scritti in modo diverso: pochi istanti dopo il crollo / subito dopo");
    expect(text).toContain("Intorno: Il guardiano");
  });
  it("keeps different rooms apart", () => {
    const { split } = renderPresence({
      "posizione.ada_ferri": { chi: "Ada Ferri", luogo: "faro di Punta Nera, cucina" },
      "posizione.bruno_neri": { chi: "Bruno Neri", luogo: "faro di Punta Nera, cantine" },
    }, party, "Ada Ferri");
    expect(split).toBe(true);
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

describe("combat turns (Riccardo, 20/12/2026)", () => {
  const s = startCombat([
    { nome: "Ada Ferri", des: 60, tipo: "pg" }, { nome: "Il guardiano", des: 70, tipo: "nemico" },
    { nome: "Bruno Neri", des: 40, tipo: "pg" }, { nome: "Carla Rossi", des: 50, tipo: "png" },
  ]);
  const none = () => false;
  it("orders by DEX and resolves the non-PCs up to the next PC", () => {
    expect(s.ordine.map((c) => c.nome)).toEqual(["Il guardiano", "Ada Ferri", "Carla Rossi", "Bruno Neri"]);
    const r = resolveSlots(s, "Ada Ferri", none);
    expect(r.resolved.map((x) => x.c.nome)).toEqual(["Il guardiano", "Ada Ferri", "Carla Rossi"]);
    expect(r.waitingFor?.nome).toBe("Bruno Neri");
    const r2 = resolveSlots(r.next, "Bruno Neri", none);
    expect(r2.resolved.map((x) => `${x.c.nome}@${x.round}`)).toEqual(["Bruno Neri@1", "Il guardiano@2"]);
    expect(r2.next.round).toBe(2);
    expect(r2.waitingFor?.nome).toBe("Ada Ferri");
  });
  it("skips once the slot of a PC who already acted out of order", () => {
    const r = resolveSlots({ ...s, agito: ["Ada Ferri"] }, "Bruno Neri", none);
    expect(r.resolved.map((x) => x.c.nome)).toEqual(["Il guardiano", "Carla Rossi", "Bruno Neri", "Il guardiano"]);
    expect(r.waitingFor?.nome).toBe("Ada Ferri"); // round 2: her turn again
    expect(r.next.agito).toEqual([]);
  });
  it("holds an action that waits for a roll and skips who is out", () => {
    const r = resolveSlots(s, null, none);
    expect(r.resolved.map((x) => x.c.nome)).toEqual(["Il guardiano"]);
    expect(r.waitingFor?.nome).toBe("Ada Ferri");
    const r2 = resolveSlots(s, "Bruno Neri", (c) => c.nome === "Ada Ferri");
    expect(r2.resolved.map((x) => x.c.nome)).toEqual(["Il guardiano", "Carla Rossi", "Bruno Neri", "Il guardiano", "Carla Rossi"]);
  });
});

describe("attacks by the rulebook (Riccardo, 20/12/2026; match/attack.ts)", () => {
  it("firearms: range sets the difficulty, conditions give bonus or penalty dice", () => {
    expect(firearmDice("lunga", ["bersaglio_veloce"])).toMatchObject({ difficulty: "hard", bonus: 0, penalty: 1 });
    expect(firearmDice("molto_lunga", [])).toMatchObject({ difficulty: "extreme" });
    expect(firearmDice("bruciapelo", [], { aimed: true })).toMatchObject({ difficulty: "regular", bonus: 2, penalty: 0 });
    expect(firearmDice("base", ["bersaglio_grande", "in_mischia"], { shots: 3 })).toMatchObject({ bonus: 1, penalty: 2 });
    expect(rollArgs("Firearms (Handgun)", { difficulty: "hard", bonus: 1, penalty: 3 })).toBe("Firearms (Handgun) difficile penalità 2");
    expect(rollArgs("Fighting (Brawl)", { difficulty: "regular", bonus: 0, penalty: 0 })).toBe("Fighting (Brawl)");
  });

  it("bursts, impales and maneuvers", () => {
    expect(volleySize(25)).toBe(3);
    expect(volleySize(65)).toBe(6);
    expect(burstHits("regular", true, 6, "regular")).toEqual({ hits: 3, impaling: 0 });
    expect(burstHits("extreme", true, 6, "regular")).toEqual({ hits: 6, impaling: 3 });
    expect(burstHits("extreme", true, 6, "extreme")).toEqual({ hits: 3, impaling: 0 });
    expect(burstHits("failure", false, 6, "regular")).toEqual({ hits: 0, impaling: 0 });
    expect(extremeDamage("extreme", "regular")).toBe(true);
    expect(extremeDamage("extreme", "extreme")).toBe(false); // at very long range only a 01
    expect(extremeDamage("critical", "extreme")).toBe(true);
    expect(attackKind(undefined, "coltello", "")).toBe("mischia");
    expect(attackKind(undefined, "Colt .45", "")).toBe("fuoco");
    expect(impales("mischia", "coltello")).toBe(true);
    expect(impales("mischia", "pugno")).toBe(false);
    expect(maneuverDice(0, 2)).toMatchObject({ penalty: 2, impossible: false });
    expect(maneuverDice(-1, 2)).toMatchObject({ impossible: true });
    expect(maneuverEffect("disarmare", "Ada")).toMatchObject({ state: "disarmato", penalty: false });
    expect(maneuverEffect("immobilizzare", "Ada")).toMatchObject({ state: "immobilizzato da Ada", penalty: true });
  });

  it("opposed rolls: a dodge wins ties, fighting back loses them", () => {
    const r = (level: "regular" | "hard" | "failure") => ({ level, success: level !== "failure" });
    expect(opposed(r("regular"), r("regular"), "schiva")).toEqual({ attackerWins: false, defenderHits: false });
    expect(opposed(r("hard"), r("regular"), "schiva")).toEqual({ attackerWins: true, defenderHits: false });
    expect(opposed(r("regular"), r("regular"), "contrattacca")).toEqual({ attackerWins: true, defenderHits: false });
    expect(opposed(r("regular"), r("hard"), "contrattacca")).toEqual({ attackerWins: false, defenderHits: true });
    expect(opposed(r("failure"), r("failure"), "contrattacca")).toEqual({ attackerWins: false, defenderHits: false });
    expect(opposed(r("regular"), null, "nessuna")).toEqual({ attackerWins: true, defenderHits: false });
  });
});

describe("combat narration held short (live test 14)", () => {
  it("keeps one line of dialogue, the word limit and the closing question", () => {
    const t = "Moe cala il ferro. «Giù!» ringhia, e manca Bruno. Silas ride: «Finiscila, Moe.» La lampada oscilla sopra le casse, gettando ombre lunghe sul cemento bagnato del capannone.\n\nCosa fa Bruno?";
    const r = tightenCombat(t, 14);
    expect(r).toBe("Moe cala il ferro. «Giù!» ringhia, e manca Bruno.\n\nCosa fa Bruno?");
  });
  it("drops a sentence cut by the token limit", () => {
    expect(tightenCombat("Silas spara. Cosa fa Ada? Il fumo si alza tra le cas")).toBe("Silas spara. Cosa fa Ada?");
  });
});

describe("the scene as a weapon and an enemy's weapon from its notes (live test 15)", () => {
  it("reads the weapon in the notes", () => {
    expect(weaponFromNote("Rivoltella .38 puntata su Jacob; Firearms 50, danno 1d10, malfunzionamento 100")).toMatchObject({ tipo: "fuoco", danno: "1d10", valore: 50 });
    expect(weaponFromNote("Coltello; Fighting 45, danno 1d4+db")).toMatchObject({ arma: "Coltello", tipo: "mischia", danno: "1d4+db", valore: 45 });
    expect(weaponFromNote("Ostile, leale a nessuno")).toBeUndefined();
    expect(attackKind("ambiente", "lampada a olio", "")).toBe("ambiente");
  });
});

describe("point-blank and three shots (rulebook p. 112, Harvey's example; Riccardo, 20/12/2026)", () => {
  it("the bonus die of point-blank cancels the penalty die of three handgun shots", () => {
    expect(firearmDice("bruciapelo", [], { shots: 3 })).toMatchObject({ difficulty: "regular", bonus: 1, penalty: 1 });
  });
});

describe("rounds in a firearm (rulebook p. 113; Riccardo, 20/12/2026)", () => {
  it("knows the usual guns, the rounds each mode uses and how reloading works", async () => {
    const { defaultAmmo, modesWithAmmo, reloaded, shotsFor } = await import("../src/match/ammo");
    expect(defaultAmmo("rivoltella .38", false)).toEqual({ capienza: 6, caricatore: false });
    expect(defaultAmmo("Thompson", true)).toEqual({ capienza: 20, caricatore: true });
    expect(shotsFor("tre_colpi", 50)).toBe(3);
    expect(shotsFor("raffica", 45)).toBe(4);
    expect(modesWithAmmo(["singolo", "mira", "due_colpi", "tre_colpi"], 1)).toEqual(["singolo", "mira"]);
    expect(reloaded({ arma: "rivoltella", colpi: 1, capienza: 6, caricatore: false }).colpi).toBe(3);
    expect(reloaded({ arma: "pistola", colpi: 0, capienza: 8, caricatore: true }).colpi).toBe(8);
  });
});

describe("enemy armour, immunities and weaknesses (rulebook p. 108; Riccardo, 20/12/2026)", () => {
  it("applies the specials, then the armour", async () => {
    const { applyDefenses, damageTags } = await import("../src/match/wounds");
    const bullets = damageTags("fuoco", "rivoltella .38", true);
    // A crawling one: bullets do a single point.
    expect(applyDefenses(8, 1, bullets, { speciali: [{ contro: "proiettili", effetto: "uno" }] })).toMatchObject({ total: 1 });
    // 2 points of hide.
    expect(applyDefenses(6, 1, damageTags("mischia", "piede di porco", false), { armatura: 2 }).total).toBe(4);
    // Immune to physical weapons, not to fire; fire doubles, then the armour.
    const fireVampire = { armatura: 1, speciali: [{ contro: "armi materiali", effetto: "immune" as const }] };
    expect(applyDefenses(9, 1, bullets, fireVampire).total).toBe(0);
    expect(applyDefenses(5, 1, damageTags("magia", "Fiamma nera", false), fireVampire).total).toBe(5);
    expect(applyDefenses(4, 1, damageTags("ambiente", "lampada a olio", false), { armatura: 1, speciali: [{ contro: "fuoco", effetto: "doppio" }] }).total).toBe(7);
  });
});

describe("a weakness to one object of the plot (Riccardo, 20/12/2026)", () => {
  it("matches the special on the weapon's name", async () => {
    const { applyDefenses, damageTags } = await import("../src/match/wounds");
    const silver = { armatura: 3, speciali: [{ contro: "argento", effetto: "doppio" as const }] };
    expect(applyDefenses(4, 1, damageTags("mischia", "pugnale d'argento", true), silver, "pugnale d'argento").total).toBe(5); // 4 × 2 − 3
    expect(applyDefenses(4, 1, damageTags("mischia", "coltello", true), silver, "coltello").total).toBe(1);
  });
});

describe("no dialogue in a fight unless the PC spoke (live test 17)", () => {
  it("drops every quoted sentence with maxQuotes 0, keeps the closing question", () => {
    expect(tightenCombat("La Cosa scatta. «Sempre le mani, Jacob.» Gli artigli scendono. Cosa fa Jacob?", 100, 0)).toBe("La Cosa scatta. Gli artigli scendono. Cosa fa Jacob?");
  });
});

describe("god mode replies (Riccardo, 20/12/2026)", () => {
  it("reads the fight written as a world key, keys with a character id, and drops only the bad operations", async () => {
    const { parseGod } = await import("../src/match/god");
    const r = parseGod(JSON.stringify({
      risposta: "ok",
      operazioni: [
        { tipo: "mondo", chiave: "combattimento", valore: { round: 6, ordine: [{ nome: "Jacob" }, { nome: "La Cosa", des: 50 }], indice: 1 } },
        { tipo: "mondo", chiave: "condizioni.30phsjEh10He" },
        { tipo: "volare" },
        // Written as it reads (spell test, 20/12/2026): the server's own keys.
        { tipo: "mondo", chiave: "nemici.Elia Moro", valore: { nome: "Elia Moro", pf: 12 } },
        { tipo: "mondo", chiave: "Scena.Luogo del culto" },
      ],
    }));
    expect(r.ops[2]).toMatchObject({ chiave: "nemici.elia_moro" });
    expect(r.ops[3]).toMatchObject({ chiave: "scena.Luogo_del_culto" });
    expect(r.ops[0]).toEqual({ tipo: "scontro", round: 6, ordine: [{ nome: "Jacob" }, { nome: "La Cosa", des: 50 }], tocca_a: "La Cosa" });
    expect(r.ops[1]).toMatchObject({ tipo: "mondo", chiave: "condizioni.30phsjEh10He" });
    expect(r.invalid).toHaveLength(1);
  });
});

describe("automatic fire (rulebook p. 113, Riccardo 20/12/2026)", () => {
  it("adds a penalty die per volley, then raises the difficulty past two", async () => {
    const { volleyDice } = await import("../src/match/attack");
    const base = { difficulty: "regular" as const, bonus: 0, penalty: 0 };
    expect(volleyDice(0, base)).toEqual({ difficulty: "regular", bonus: 0, penalty: 0 });
    expect(volleyDice(1, base)).toEqual({ difficulty: "regular", bonus: 0, penalty: 1 });
    expect(volleyDice(2, base)).toEqual({ difficulty: "regular", bonus: 0, penalty: 2 });
    expect(volleyDice(3, base)).toEqual({ difficulty: "hard", bonus: 0, penalty: 2 });
    expect(volleyDice(5, base)).toEqual({ difficulty: "critical", bonus: 0, penalty: 2 });
    expect(volleyDice(6, base).difficulty).toBe("impossible");
    // A bonus die (point-blank) is removed first.
    expect(volleyDice(1, { ...base, bonus: 1 })).toEqual({ difficulty: "regular", bonus: 0, penalty: 0 });
  });
  it("cuts the declared bullets into volleys per target (the manual's 12 shots on three targets)", async () => {
    const { splitVolleys, volleySize } = await import("../src/match/attack");
    expect(volleySize(63)).toBe(6);
    expect(volleySize(25)).toBe(3);
    expect(splitVolleys([{ bersaglio: "A", colpi: 13 }], 6).map((v) => v.colpi)).toEqual([6, 6, 1]);
    expect(splitVolleys([{ bersaglio: "A", colpi: 4 }, { bersaglio: "B", colpi: 4 }, { bersaglio: "C", colpi: 4 }], 6).map((v) => v.bersaglio)).toEqual(["A", "B", "C"]);
  });
  it("picks Submachine Gun or Machine Gun for bursts, Rifle for single shots from a machine gun", async () => {
    const { fireSkill, canFireSeveral } = await import("../src/match/attack");
    expect(fireSkill("Thompson", "Firearms (Handgun)", "raffica", true)).toBe("Firearms (Submachine Gun)");
    expect(fireSkill("mitragliatrice Lewis", "Firearms (Rifle/Shotgun)", "raffica", true)).toBe("Firearms (Machine Gun)");
    expect(fireSkill("mitragliatrice Lewis", "Firearms (Machine Gun)", "singolo", true)).toBe("Firearms (Rifle/Shotgun)");
    expect(fireSkill("fucile da caccia", "Firearms (Rifle/Shotgun)", "singolo", false)).toBe("Firearms (Rifle/Shotgun)");
    expect(canFireSeveral("fucile M1 Garand", "Firearms (Rifle/Shotgun)", false)).toBe(true);
    expect(canFireSeveral("fucile da caccia", "Firearms (Rifle/Shotgun)", false)).toBe(false);
  });
  it("changes a machine gun belt in two rounds", async () => {
    const { defaultAmmo, reloaded } = await import("../src/match/ammo");
    const d = defaultAmmo("mitragliatrice Browning M1917", true);
    expect(d).toMatchObject({ capienza: 250, nastro: true });
    const a = { arma: "Browning", colpi: 10, ...d };
    const half = reloaded(a);
    expect(half).toMatchObject({ colpi: 0, ricarica: 1 });
    expect(reloaded(half)).toMatchObject({ colpi: 250, ricarica: 0 });
  });
});

describe("malfunction of well-known automatic weapons (live test 19)", () => {
  it("a Thompson jams on 96+, the planner's number wins when it gave one", async () => {
    const { knownMalfunction } = await import("../src/match/attack");
    expect(knownMalfunction("Thompson SMG", 100)).toBe(96);
    expect(knownMalfunction("Thompson SMG", 98)).toBe(98);
    expect(knownMalfunction("rivoltella .38", 100)).toBe(100);
  });
});

describe("a spell cast in the player's words (spell test, 20/12/2026)", () => {
  it("finds the spell of the sheet that the action casts", async () => {
    const { castSpellNamed } = await import("../src/do/match");
    const sheet = "Ada Ferri\nMagia: Incantesimi conosciuti: Shrivelling, Contact Deity (Nodens), Summon/Bind Byakhee, Elder Sign";
    expect(castSpellNamed("Lancio Shrivelling su Elia Moro.", sheet)).toBe("Shrivelling");
    expect(castSpellNamed("Lancio Contact Deity per chiamare Nodens.", sheet)).toBe("Contact Deity (Nodens)");
    expect(castSpellNamed("Traccio l'Elder Sign sulla porta", sheet)).toBe("Elder Sign");
    expect(castSpellNamed("Leggo dell'Elder Sign nel libro", sheet)).toBeNull();
    expect(castSpellNamed("Lancio Shrivelling", "Ada Ferri, nessuna magia")).toBeNull();
  });
});

describe("the planner picks how long the narration is (Riccardo, 21/12/2026; rebuilt 22/12/2026)", () => {
  const plan = (lunghezza?: unknown) => {
    const r = parseTurnPlan({ valutazione: { esito: "procedi" }, battute: [{ testo: "a", condizione: "sempre" }], ...(lunghezza === undefined ? {} : { stile: { lunghezza } }) });
    if (!r.ok) throw new Error("piano non valido");
    return r.value;
  };
  it("a scale from 1 to 10 (Riccardo, 22/12/2026), 5 by default, old names still read", () => {
    expect(plan().stile.lunghezza).toBe(5);
    expect(plan(1).stile.lunghezza).toBe(1);
    expect(plan("10").stile.lunghezza).toBe(10);
    expect(plan("breve").stile.lunghezza).toBe(3);
    expect(plan("minima").stile.lunghezza).toBe(1);
    expect(plan("medio").stile.lunghezza).toBe(5);
    expect(plan("lungo").stile.lunghezza).toBe(8);
    expect(plan(11).stile.lunghezza).toBe(5);
    expect(plan("enorme").stile.lunghezza).toBe(5);
  });
  it("the narrator gets lines and words, the scenario's details and the rolls to come", () => {
    expect(narratorPlan(plan(1), {})).toContain("Lunghezza indicativa: 1 su 10, una riga, una ventina di parole. È un'indicazione, non un limite");
    expect(narratorPlan(plan(10), {})).toContain("Lunghezza indicativa: 10 su 10, circa 550 parole o più.");
    const r = parseTurnPlan({
      valutazione: { esito: "procedi" }, battute: [{ testo: "a", condizione: "sempre" }],
      dettagli: ["l'orologio è fermo"], richieste_tiro: [{ chi: "Ada Ferri", prova: "Law", scopo: "per trovare un appiglio legale" }],
    });
    const text = narratorPlan(r.ok ? r.value : (null as never), {});
    expect(text).toContain("· l'orologio è fermo");
    expect(text).toContain("Ada Ferri, Law (per trovare un appiglio legale)");
    expect(text).toContain("Prima si tira, poi si racconta: non descrivere la giocata di chi deve tirare né il suo esito");
  });
});
