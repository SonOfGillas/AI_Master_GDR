import { SceneDocument } from "./SceneDocument.jsx";
import { useCallback, useEffect, useState } from "react";

import { api } from "../api.js";

// Admin only (9.5, 16.6, 12.2): the match's live memory, editable; sheet proposals; the turns with
// their backstage; the Master plan with its locks; chapter, rebuild and settings.

const PLAN_LISTS = ["semi", "colpi_di_scena", "agende_png", "divergenze", "orologi", "fili_pg", "indicazioni_medio", "indicazioni_turno"];
const PLAN_FIELDS = ["punto_della_storia", ...PLAN_LISTS, "ritmo"];
const PLAN_IT = {
  punto_della_storia: "Punto della storia", semi: "Semi", colpi_di_scena: "Colpi di scena", agende_png: "Agende dei PNG",
  divergenze: "Divergenze", orologi: "Orologi (fronti)", ritmo: "Ritmo",
  fili_pg: "Fili dei PG", indicazioni_medio: "Indicazioni per le prossime scene", indicazioni_turno: "Indicazioni per il turno",
};

export default function MemoryPanel({ matchId, seats, refreshKey, fail, onChanged }) {
  const mem = api.memory(matchId);
  const [view, setView] = useState(null);
  const [tab, setTab] = useState("session");

  const load = useCallback(() => api.memory(matchId).view().then(setView).catch(fail), [matchId, fail]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const run = async (fn) => {
    try {
      const res = await fn();
      if (res && res.facts) setView(res);
      else await load();
      onChanged?.();
    } catch (err) {
      fail(err);
    }
  };

  if (!view) return <p className="muted">Caricamento…</p>;
  const pending = view.proposals.filter((p) => p.status === "pending");
  const names = Object.fromEntries(seats.characters.map((c) => [c.id, c.name]));

  return (
    <section className="memory-panel">
      {/* Grouped tabs with a line on what each one is (Riccardo, 20/12/2026: clearer memory panel). */}
      <nav className="mem-nav">
        {MEM_TABS.map(([group, tabs]) => (
          <div key={group} className="mem-nav-group">
            <div className="mem-nav-label">{group}</div>
            <div className="mem-nav-tabs">
              {tabs.map(([k, label]) => (
                <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
                  {label}
                  {k === "proposals" && pending.length > 0 && <span className="badge">{pending.length}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <p className="mem-hint">{MEM_HINT[tab]}</p>
      {tab === "session" && <SessionPrep mem={mem} fail={fail} refreshKey={refreshKey} />}
      {tab === "facts" && <Facts view={view} run={run} mem={mem} />}
      {tab === "entities" && <Entities view={view} run={run} mem={mem} />}
      {tab === "world" && <World view={view} run={run} mem={mem} />}
      {tab === "relations" && <Relations view={view} run={run} mem={mem} names={names} />}
      {tab === "proposals" && <Proposals view={view} run={run} mem={mem} names={names} />}
      {tab === "turns" && <Turns view={view} run={run} mem={mem} names={names} fail={fail} />}
      {tab === "plan" && <Plan mem={mem} fail={fail} refreshKey={refreshKey} />}
      {tab === "tools" && <Tools view={view} run={run} mem={mem} names={names} fail={fail} matchId={matchId} />}
    </section>
  );
}

const MEM_TABS = [
  ["La storia", [["session", "Sessione"], ["facts", "Fatti"], ["entities", "Schede"], ["world", "Stato"], ["relations", "Relazioni"]]],
  ["Il Master", [["proposals", "Proposte"], ["turns", "Turni"], ["plan", "Master plan"], ["tools", "Strumenti"]]],
];
const MEM_HINT = {
  session: "Le scene che il Master ha preparato per questa sessione e quella in cui si trova il gruppo.",
  facts: "Ciò che è successo, un fatto per riga. Quelli di importanza 5 sono le svolte: il Master le ha davanti a ogni turno, finché non si concludono. Gli altri tornano quando c'entrano con la scena. I segreti li vede solo il Master.",
  entities: "Le schede di persone, luoghi, oggetti e fazioni che il Master tiene a mente.",
  world: "Dove si trova il gruppo, chi c'è intorno, i nemici e lo stato della scena.",
  relations: "Come ogni personaggio vede gli altri, una freccia per direzione.",
  proposals: "Cambi permanenti alle schede che l'archivista propone: approvali o rifiutali.",
  turns: "Ogni turno del Master: cosa ha letto, il piano, le chiamate e i costi.",
  plan: "Il piano segreto del Master sulla storia: semi, colpi di scena, agende dei PNG.",
  tools: "Modalità del turno, capitoli, profili dei personaggi e ricostruzione della memoria.",
};

const TRIGGER_IT = { inizio: "inizio della partita", nuova_sessione: "nuova sessione", scene_finite: "scene preparate finite", fuori_piano: "giocatori fuori dal piano", admin: "a mano",
  fronte: "un orologio è avanzato", periodico: "aggiornamento periodico", aggancio: "i giocatori perdevano il filo", filone: "serviva il filone successivo", lungo_termine: "nuovo master plan" };

const HOOK_IT = { perso: "da decidere", recupera: "si recupera", lascia: "perso per sempre", recuperato: "recuperato" };

/**
 * What the players have missed (Riccardo, 29/12/2026: "devo decidere se fargliele recuperare e come"): the Master
 * decides, and here the admin can decide otherwise. The next scenes follow.
 */
export function Hooks({ drift, onDecide }) {
  const [edit, setEdit] = useState(null); // { id, how }
  if (!drift || (!drift.hooks.length && !drift.still && !drift.push)) return null;
  const decide = async (id, decision) => {
    await onDecide(id, decision, edit.how);
    setEdit(null);
  };
  return (
    <section className="hooks" aria-label="Il filo della storia">
      <h4>Il filo della storia</h4>
      {drift.still > 0 && <p className="muted">La storia non fa un passo da {drift.still === 1 ? "un turno" : `${drift.still} turni`}. Dopo quattro il Master ripensa le scene da solo.</p>}
      {drift.push && <p><strong>Sta per succedere:</strong> {drift.push}</p>}
      {drift.hooks.length > 0 && <p className="muted">Che cosa hanno perso i giocatori. Decide il Master, ma puoi cambiare tu: le prossime scene ne tengono conto.</p>}
      <ul>
        {drift.hooks.map((h) => (
          <li key={h.id}>
            <p>{h.what} <span className={`tag ${h.state === "recuperato" ? "ok" : h.state === "perso" ? "warn" : ""}`}>{HOOK_IT[h.state]}{h.by === "admin" ? ", deciso da te" : ""}</span></p>
            {h.how && <p className="muted">{h.state === "lascia" ? "Conseguenza" : "Come"}: {h.how}</p>}
            {edit?.id === h.id ? (
              <>
                <textarea rows={2} maxLength={400} value={edit.how} aria-label="Come" onChange={(e) => setEdit({ ...edit, how: e.target.value })} placeholder="Facoltativo: come torna, o che cosa succede perché l'hanno perso" />
                <div className="row-actions">
                  <button className="primary" onClick={() => decide(h.id, "recupera")}>Fallo recuperare</button>
                  <button onClick={() => decide(h.id, "lascia")}>Resta perso</button>
                  <button className="link-btn" onClick={() => setEdit(null)}>Annulla</button>
                </div>
              </>
            ) : h.state !== "recuperato" && <button className="link-btn" onClick={() => setEdit({ id: h.id, how: h.how })}>Decidi tu</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const PUSH_IT = { room: "I giocatori hanno spazio.", draw: "La storia aspetta: il Master li stimola.", due: "La tappa succede al prossimo turno." };
const BEAT_IT = { aggancio: "aggancio", indizio: "indizio", ostacolo: "ostacolo", svolta: "svolta", climax: "climax", conseguenza: "conseguenza" };

/** The threads of the story, beat by beat (Riccardo, 01/01/2027: "creare dei filoni narrativi"): what has happened, and what comes next. */
export function Threads({ threads }) {
  if (!threads?.list.length) return null;
  return (
    <section className="hooks" aria-label="I filoni della storia">
      <h4>I filoni della storia</h4>
      <p className="muted">Ritmo adesso: {threads.pace}. {PUSH_IT[threads.push] ?? "Il filone principale è finito: il Master ne prepara un altro."}</p>
      {threads.list.map((t) => (
        <details key={t.id} className="pk-log" open={t.main}>
          <summary>{t.name}{t.main ? "" : " (secondario)"}: {t.beats.filter((b) => b.done).length} tappe su {t.beats.length}</summary>
          <p className="muted">{t.question}{t.stake && <> In gioco: {t.stake}</>}</p>
          <ul>
            {t.beats.map((b) => (
              <li key={b.id}><p>{b.what} <span className={`tag ${b.done ? "ok" : b.next ? "warn" : ""}`}>{BEAT_IT[b.kind]}{b.done ? ", fatta" : b.next ? ", la prossima" : ""}</span></p></li>
            ))}
          </ul>
          {t.stage?.length > 0 && <p className="muted">In scena per questo filone: {t.stage.join(", ")}.</p>}
          {t.movers?.length > 0 && <p className="muted">Si muovono per questo filone: {t.movers.map((m) => m.name).join(", ")}.</p>}
        </details>
      ))}
    </section>
  );
}

/** Who has a plan of their own: the steps done, the one under way, and the hour of each. The same in both games. */
export function Agendas({ agendas, threads, error }) {
  if (!agendas?.length && !error) return null;
  const serves = (id) => threads?.list.find((t) => t.id === id)?.name;
  return (
    <section className="hooks" aria-label="Le agende dei personaggi">
      <h4>Le agende dei personaggi</h4>
      <p className="muted">Fuori scena un passo si compie da solo quando arriva la sua ora. Quelli che sono una tappa della storia aspettano i giocatori.</p>
      {error && <p className="danger-text">Ultimo aggiornamento non riuscito: {error}</p>}
      {(agendas ?? []).map((a) => {
        const now = a.steps.findIndex((x) => !x.done);
        return (
          <details key={a.name} className="pk-log">
            <summary>{a.name}{a.party ? " (del party)" : ""}: {a.wants}</summary>
            <p className="muted">
              {serves(a.thread) ? `Si muove per «${serves(a.thread)}». ` : a.party ? "" : "Vive la sua vita, fuori dai filoni. "}
              {a.where && `Si trova: ${a.where}. `}{a.believes && `Crede: ${a.believes}`}
            </p>
            {a.blocked && <p className="danger-text">Bloccato: {a.blocked}</p>}
            <ol>
              {a.steps.map((x, i) => (
                <li key={i}>
                  <p>
                    {x.what}{x.by && `, entro ${x.by}`}{" "}
                    {(x.done || i === now || x.beat) && <span className={`tag ${x.done ? "ok" : i === now ? "warn" : ""}`}>{[x.done ? "fatto" : i === now ? "adesso" : "", x.beat && "tappa della storia"].filter(Boolean).join(", ")}</span>}
                  </p>
                  {x.trace && <p className="muted">Traccia: {x.trace}</p>}
                </li>
              ))}
            </ol>
          </details>
        );
      })}
    </section>
  );
}

/**
 * Session preparation (Riccardo, 20/12/2026): the scenes the Master planned before the session, the one
 * the party is in, and "Prepara la sessione" with notes. Rare and wide: it reads the scenario ahead.
 */
export function SessionPrep({ mem, fail, refreshKey }) {
  const [v, setV] = useState(null);
  const [notes, setNotes] = useState("");
  const [open, setOpen] = useState(null);
  const load = useCallback(() => mem.sessionPrep().then(setV).catch(fail), [mem.sessionPrep]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!v?.pending) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [v?.pending, load]);
  if (!v) return <p className="muted">Caricamento…</p>;
  const p = v.prep?.plan;
  const prepare = async () => {
    try {
      setV(await mem.prepareSession(notes));
      setNotes("");
    } catch (err) {
      fail(err);
    }
  };
  return (
    <div className="prep">
      <p className="muted">
        Prima di una sessione il Master rilegge lo scenario dal punto in cui siete in avanti e prepara le prossime scene. Succede da sola all'inizio della partita,
        dopo ore di pausa, quando le scene preparate finiscono o i giocatori escono dal piano; oppure qui, a mano.
      </p>
      {v.pending && <p className="prep-pending"><span className="dots"><i /><i /><i /></span> Il Master sta preparando la sessione ({TRIGGER_IT[v.pending] ?? v.pending})…</p>}
      {/* In Pokérole the page has its own lists, from the story. */}
      <Threads threads={v.threads} />
      <Agendas agendas={v.agendas} threads={v.threads} />
      <Hooks drift={v.drift} onDecide={(id, decision, how) => mem.decideHook(id, decision, how).then(setV, fail)} />
      {v.error && !v.pending && <p className="danger-text">Ultima preparazione non riuscita: {v.error}</p>}
      {p ? (
        <>
          <div className="prep-head">
            <div><strong>Dove siamo</strong><p>{p.dove_siamo}</p></div>
            {p.obiettivo_sessione && <div><strong>Obiettivo della sessione</strong><p>{p.obiettivo_sessione}</p></div>}
          </div>
          {v.off_plan > 0 && <p className="tag warn">Fuori dal piano da {v.off_plan} turn{v.off_plan > 1 ? "i" : "o"}</p>}
          <ol className="prep-scenes">
            {p.scene.map((sc) => (
              <li key={sc.id} className={sc.id === v.prep.current_scene ? "current" : ""}>
                <button className="link-btn prep-scene-title" onClick={() => setOpen(open === sc.id ? null : sc.id)}>
                  <span className="tag">{sc.id}</span> {sc.titolo}{sc.id === v.prep.current_scene && <span className="tag ok">in corso</span>}
                </button>
                <small className="muted">{sc.scopo}</small>
                {open === sc.id && (
                  <div className="prep-detail">
                    {sc.cosa_succede && <p>{sc.cosa_succede}</p>}
                    {sc.cosa_mostrare.length > 0 && <p><strong>Da mostrare:</strong> {sc.cosa_mostrare.join("; ")}</p>}
                    {sc.indizi.length > 0 && (
                      <ul>{sc.indizi.map((i, k) => <li key={k}>{i.essenziale && <span className="tag warn">essenziale</span>} {i.cosa}{i.come ? `: ${i.come}` : ""}{i.alternative?.length ? ` (altrimenti: ${i.alternative.join("; ")})` : ""}</li>)}</ul>
                    )}
                    {sc.png.length > 0 && <p><strong>PNG:</strong> {sc.png.map((n) => `${n.nome} (vuole ${n.vuole || "—"}): ${n.reazioni}`).join(" · ")}</p>}
                    {sc.incontri?.length > 0 && <p><strong>Incontri:</strong> {sc.incontri.join("; ")}</p>}
                    {sc.segreti.length > 0 && <p><strong>Segreti:</strong> {sc.segreti.join("; ")}</p>}
                    {sc.tiri_probabili.length > 0 && <p><strong>Tiri probabili:</strong> {sc.tiri_probabili.join("; ")}</p>}
                    {sc.uscite.length > 0 && <p><strong>Uscite:</strong> {sc.uscite.map((u) => `se ${u.se} → ${u.verso}`).join("; ")}</p>}
                    {sc.sezioni.length > 0 && <small className="muted">Sezioni dello scenario: {sc.sezioni.map((n) => `§${n}`).join(", ")}{sc.capitolo !== null ? ` · capitolo ${sc.capitolo + 1}` : ""}</small>}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {p.reazioni_previste.length > 0 && (
            <details>
              <summary>Se i giocatori… ({p.reazioni_previste.length})</summary>
              <ul>{p.reazioni_previste.map((r, k) => <li key={k}><strong>{r.se}</strong> → {r.allora}</li>)}</ul>
            </details>
          )}
          {p.passaggio_capitolo?.quando && <p><strong>Passaggio al capitolo successivo:</strong> {p.passaggio_capitolo.quando}</p>}
          <small className="muted">
            Versione {v.prep.version} · {TRIGGER_IT[v.prep.trigger] ?? v.prep.trigger} · dopo il turno {v.prep.based_on_turn} · ha letto circa {Math.round(v.prep.context_tokens / 1000)}k token
            {v.prep.notes ? ` · note: «${v.prep.notes}»` : ""}
          </small>
        </>
      ) : (
        !v.pending && <p className="muted">Ancora nessuna preparazione: la prima si fa con «Inizia la partita» o qui sotto.</p>
      )}
      <div className="prep-form">
        <textarea rows={2} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)}
          placeholder="Note per il Master (facoltative): dove vorresti arrivare stasera, cosa evitare, chi manca…" />
        <button className="primary" disabled={!!v.pending} onClick={prepare}>Prepara la sessione</button>
      </div>
      {v.versions.length > 1 && (
        <details>
          <summary>Preparazioni precedenti ({v.versions.length - 1})</summary>
          <ul>{v.versions.slice(1).map((x) => <li key={x.version}>v{x.version} · {TRIGGER_IT[x.trigger] ?? x.trigger} · turno {x.based_on_turn} · {x.created_at.slice(0, 16).replace("T", " ")}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

const LEVEL_COLOR = { ostile: "#ef4444", diffidente: "#f97316", freddo: "#94a3b8", neutro: "#a1a1aa", cordiale: "#86efac", fiducioso: "#22c55e", legato: "#a78bfa" };

/**
 * Relations (Riccardo, 20/12/2026): who sees whom how. Directed edges with an articulated impression;
 * the archivist changes them slowly, the admin can set or remove any.
 */
export function Relations({ view, run, mem }) {
  const [edit, setEdit] = useState(null);
  const rels = view.relations;
  const people = [...new Set(rels.flatMap((r) => [r.from_name, r.to_name]))];
  const R = 120;
  const pos = Object.fromEntries(people.map((n, i) => {
    const a = (2 * Math.PI * i) / Math.max(people.length, 1) - Math.PI / 2;
    return [n, { x: 160 + R * Math.cos(a), y: 150 + R * Math.sin(a) }];
  }));
  const blank = { da: "", verso: "", livello: "neutro", impressione: "", pensa: "", prova: "", vuole: "", diffida: "", episodio: "" };
  return (
    <div className="relations">
      <p className="muted">Come ogni personaggio vede gli altri: una freccia per direzione. Il Master le cambia poco per volta e solo con un episodio; la fiducia sale di un gradino ogni {8} turni al massimo, un tradimento pesa subito.</p>
      {people.length > 1 && (
        <svg viewBox="0 0 320 300" className="rel-graph" role="img" aria-label="Grafo delle relazioni">
          <defs>
            {Object.entries(LEVEL_COLOR).map(([k, c]) => (
              <marker key={k} id={`arr-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={c} /></marker>
            ))}
          </defs>
          {rels.map((r) => {
            const a = pos[r.from_name], b = pos[r.to_name];
            const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
            const ox = (-dy / len) * 6, oy = (dx / len) * 6; // two directions side by side
            return (
              <line key={`${r.from_key}>${r.to_key}`} x1={a.x + (dx / len) * 22 + ox} y1={a.y + (dy / len) * 22 + oy} x2={b.x - (dx / len) * 22 + ox} y2={b.y - (dy / len) * 22 + oy}
                stroke={LEVEL_COLOR[r.livello]} strokeWidth="2" markerEnd={`url(#arr-${r.livello})`}>
                <title>{`${r.from_name} → ${r.to_name}: ${r.livello}`}</title>
              </line>
            );
          })}
          {people.map((n) => (
            <g key={n}>
              <circle cx={pos[n].x} cy={pos[n].y} r="20" fill="#221d35" stroke="#a78bfa" />
              <text x={pos[n].x} y={pos[n].y + 34} textAnchor="middle" fontSize="10" fill="#e8e6f0">{n}</text>
            </g>
          ))}
        </svg>
      )}
      {rels.length === 0 && <p className="muted">Ancora nessuna relazione: nascono quando i personaggi si incontrano e qualcosa succede tra loro.</p>}
      {rels.map((r) => (
        <div key={`${r.from_key}>${r.to_key}`} className="card rel-card" style={{ borderLeft: `4px solid ${LEVEL_COLOR[r.livello]}` }}>
          <div className="message-head">
            <strong>{r.from_name} → {r.to_name}</strong>
            <span className="tag">{r.livello}</span>
          </div>
          <p>{r.impressione}</p>
          {r.pensa && <p><strong>Pensa:</strong> {r.pensa}</p>}
          {r.prova && <p><strong>Prova:</strong> {r.prova}</p>}
          {r.vuole && <p><strong>Vuole:</strong> {r.vuole}</p>}
          {r.diffida && <p><strong>Diffida di:</strong> {r.diffida}</p>}
          <small className="muted">Nasce da: {JSON.parse(r.episodi_json).join("; ")}</small>
          <div className="row-actions">
            <button className="link-btn" onClick={() => setEdit({ ...blank, da: r.from_name, verso: r.to_name, livello: r.livello, impressione: r.impressione, pensa: r.pensa ?? "", prova: r.prova ?? "", vuole: r.vuole ?? "", diffida: r.diffida ?? "" })}>Modifica</button>
            <button className="link-btn danger-text" onClick={() => run(() => mem.edit({ kind: "relation_delete", da: r.from_name, verso: r.to_name }))}>Elimina</button>
          </div>
        </div>
      ))}
      {!edit && <button onClick={() => setEdit(blank)}>Nuova relazione</button>}
      {edit && (
        <form className="rel-form" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await mem.edit({ kind: "relation", ...edit });
            setEdit(null);
            return r;
          });
        }}>
          <div className="inline-form">
            <input required placeholder="Chi (da)" value={edit.da} onChange={(e) => setEdit({ ...edit, da: e.target.value })} />
            <span>→</span>
            <input required placeholder="Verso chi" value={edit.verso} onChange={(e) => setEdit({ ...edit, verso: e.target.value })} />
            <select value={edit.livello} onChange={(e) => setEdit({ ...edit, livello: e.target.value })}>{view.relation_levels.map((l) => <option key={l}>{l}</option>)}</select>
          </div>
          <textarea required minLength={10} rows={3} placeholder="Impressione articolata" value={edit.impressione} onChange={(e) => setEdit({ ...edit, impressione: e.target.value })} />
          {["pensa", "prova", "vuole", "diffida"].map((k) => <input key={k} placeholder={k === "diffida" ? "Diffida di…" : `${k[0].toUpperCase()}${k.slice(1)}…`} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />)}
          <input required minLength={5} placeholder="Episodio da cui nasce (obbligatorio)" value={edit.episodio} onChange={(e) => setEdit({ ...edit, episodio: e.target.value })} />
          <div className="inline-form"><button className="primary">Salva</button><button type="button" onClick={() => setEdit(null)}>Annulla</button></div>
        </form>
      )}
    </div>
  );
}

export function Facts({ view, run, mem }) {
  const [text, setText] = useState("");
  const [gm, setGm] = useState(false);
  return (
    <div>
      <form className="inline-form" onSubmit={(e) => {
        e.preventDefault();
        if (text.trim().length >= 3) run(() => mem.edit({ kind: "fact_add", text: text.trim(), visibility: gm ? "gm" : "party" })).then(() => setText(""));
      }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Aggiungi un fatto…" maxLength={400} />
        <label className="check"><input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} /> segreto</label>
        <button>Aggiungi</button>
      </form>
      <ul className="memory-list">
        {view.facts.map((f) => (
          <li key={f.id} className={f.retracted ? "retracted" : ""}>
            <span>{f.text}</span>
            <span className="meta-pills">
              <span className="pill">turno {f.turn_id ?? "—"}</span>
              <select className="pill" aria-label={`Importanza di: ${f.text}`} title={`importanza ${f.importance} su 5`} value={f.importance}
                onChange={(e) => run(() => mem.edit({ kind: "fact_edit", id: f.id, importance: Number(e.target.value) }))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{"●".repeat(n)}{"○".repeat(5 - n)}{n === 5 ? " svolta" : ""}</option>)}
              </select>
              {f.closed_turn != null && <span className="pill">concluso</span>}
              {f.visibility === "gm" && <span className="pill secret">segreto</span>}
              {f.source === "admin" && <span className="pill">admin</span>}
              {!f.embedded && <span className="pill">senza vettore</span>}
            </span>
            <span className="row-actions">
              <button className="link-btn" onClick={() => {
                const t = window.prompt("Testo del fatto", f.text);
                if (t && t.trim() !== f.text) run(() => mem.edit({ kind: "fact_edit", id: f.id, text: t.trim() }));
              }}>Modifica</button>
              <button className="link-btn" onClick={() => run(() => mem.edit({ kind: "fact_edit", id: f.id, visibility: f.visibility === "gm" ? "party" : "gm" }))}>
                {f.visibility === "gm" ? "Rendi noto" : "Rendi segreto"}
              </button>
              <button className="link-btn" onClick={() => run(() => mem.edit({ kind: "fact_edit", id: f.id, closed: f.closed_turn == null }))}>{f.closed_turn == null ? "Concludi" : "Riapri"}</button>
              <button className="link-btn danger-text" onClick={() => run(() => mem.edit({ kind: "fact_edit", id: f.id, retracted: !f.retracted }))}>
                {f.retracted ? "Ripristina" : "Ritira"}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Entities({ view, run, mem }) {
  const empty = { id: undefined, tipo: "npc", nome: "", alias: "", scheda: "", visibilita: "party" };
  const [form, setForm] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <div>
      {!form && <button onClick={() => setForm(empty)}>Nuova scheda</button>}
      {form && (
        <form className="extension-form" onSubmit={(e) => {
          e.preventDefault();
          run(() => mem.edit({ kind: "entity", id: form.id, tipo: form.tipo, nome: form.nome.trim(), alias: form.alias.split(",").map((a) => a.trim()).filter(Boolean), scheda: form.scheda.trim(), visibilita: form.visibilita }))
            .then(() => setForm(null));
        }}>
          <select value={form.tipo} onChange={set("tipo")}>
            <option value="npc">Personaggio</option><option value="place">Luogo</option><option value="item">Oggetto</option>
            <option value="faction">Fazione</option><option value="other">Altro</option>
          </select>
          <input value={form.nome} onChange={set("nome")} placeholder="Nome" required maxLength={80} />
          <input value={form.alias} onChange={set("alias")} placeholder="Alias, separati da virgole" />
          <textarea rows={4} value={form.scheda} onChange={set("scheda")} placeholder="Scheda" required maxLength={900} />
          <select value={form.visibilita} onChange={set("visibilita")}>
            <option value="party">Nota ai giocatori</option><option value="gm">Segreta</option>
          </select>
          <div className="row-actions"><button className="primary">Salva</button><button type="button" onClick={() => setForm(null)}>Annulla</button></div>
        </form>
      )}
      <ul className="memory-list">
        {view.entities.map((e) => (
          <li key={e.id}>
            <span><strong>{e.name}</strong> <small className="muted">{e.kind}{e.visibility === "gm" ? " · segreta" : ""}</small></span>
            <span>{e.card}</span>
            <span className="row-actions">
              <button className="link-btn" onClick={() => setForm({ id: e.id, tipo: e.kind, nome: e.name, alias: JSON.parse(e.aliases_json).join(", "), scheda: e.card, visibilita: e.visibility })}>Modifica</button>
              <button className="link-btn danger-text" onClick={() => window.confirm(`Eliminare la scheda di ${e.name}?`) && run(() => mem.edit({ kind: "entity_delete", id: e.id }))}>Elimina</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function World({ view, run, mem }) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const parse = (v) => {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  };
  return (
    <div>
      <SceneDocument now={view.world.scopi ?? []} before={[...(view.world.usciti_di_scena ?? [])].reverse()} threads={view.threads} />
      <table className="kv">
        <tbody>
          {Object.entries(view.world).filter(([k]) => !["scopi", "usciti_di_scena", "impegni", "attivita_in_sospeso", "agganci"].includes(k)).map(([k, v]) => (
            <tr key={k}>
              <td><code>{k}</code></td>
              <td>{typeof v === "string" ? v : JSON.stringify(v)}</td>
              <td><button className="link-btn" onClick={() => { setKey(k); setValue(typeof v === "string" ? v : JSON.stringify(v)); }}>Modifica</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="inline-form" onSubmit={(e) => {
        e.preventDefault();
        run(() => mem.edit({ kind: "world", key: key.trim(), value: value.trim() === "" ? undefined : parse(value.trim()) })).then(() => { setKey(""); setValue(""); });
      }}>
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="chiave, es. scena.combattimento" required />
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="valore (vuoto per togliere)" />
        <button>Salva</button>
      </form>
    </div>
  );
}

function Proposals({ view, run, mem, names }) {
  if (!view.proposals.length) return <p className="muted">Nessuna proposta di modifica alla scheda.</p>;
  return (
    <ul className="memory-list">
      {view.proposals.map((p) => (
        <li key={p.id}>
          <span><strong>{names[p.character_id] ?? p.character_id}</strong>: <code>{p.field_key}</code> → {p.new_json}</span>
          <small className="muted">{p.reason} · turno {p.turn_id ?? "—"} · {p.status === "pending" ? "da decidere" : p.status === "approved" ? "approvata" : "rifiutata"}</small>
          {p.status === "pending" && (
            <span className="row-actions">
              <button className="primary" onClick={() => run(() => mem.decideProposal(p.id, true))}>Approva</button>
              <button onClick={() => run(() => mem.decideProposal(p.id, false))}>Rifiuta</button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Turns({ view, run, mem, names, fail }) {
  const [open, setOpen] = useState(null);
  const [data, setData] = useState(null);
  const show = async (id) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setData(null);
    try {
      setData(await mem.backstage(id));
    } catch (err) {
      fail(err);
    }
  };
  return (
    <ul className="memory-list">
      {view.turns.map((t) => (
        <li key={t.id}>
          <span>
            <strong>Turno {t.id}</strong> {names[t.actor_character_id] ?? ""} <small className="muted">{t.mode} · {t.status}{t.archive_status ? ` · archivio ${t.archive_status}` : ""}</small>
          </span>
          {(t.error || t.archive_error) && <small className="danger-text">{t.error ?? t.archive_error}</small>}
          <span className="row-actions">
            <button className="link-btn" onClick={() => show(t.id)}>{open === t.id ? "Chiudi" : "Dietro le quinte"}</button>
            {t.status === "done" && t.archive_status === "failed" && <button className="link-btn" onClick={() => run(() => mem.retryArchive(t.id))}>Riprova archivio</button>}
          </span>
          {open === t.id && (data ? <Backstage data={data} /> : <small className="muted">Caricamento…</small>)}
        </li>
      ))}
    </ul>
  );
}

function Backstage({ data }) {
  const ctx = data.turn.context;
  return (
    <div className="backstage">
      {ctx?.blocks && (
        <table className="kv">
          <tbody>
            {ctx.blocks.map((b) => <tr key={b.name}><td><code>{b.name}</code></td><td>{b.tokens} token</td></tr>)}
          </tbody>
        </table>
      )}
      {ctx?.warnings?.length > 0 && <p className="muted">{ctx.warnings.join(" · ")}</p>}
      <table className="kv">
        <tbody>
          {data.usage.map((u, i) => (
            <tr key={i}>
              <td>{u.role}</td>
              <td>{u.prompt_tokens ?? "?"} → {u.completion_tokens ?? "?"} token{u.cached_tokens ? ` (${u.cached_tokens} in cache)` : ""}</td>
              <td>{u.latency_ms} ms{u.ok ? "" : ` · ${u.error}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.facts.length > 0 && <ul>{data.facts.map((f) => <li key={f.id}>{f.text}</li>)}</ul>}
      {data.turn.plan_json && (
        <details>
          <summary>Piano del turno{data.turn.constraints_json ? ` · ${Object.values(JSON.parse(data.turn.constraints_json)).join(" · ")}` : ""}</summary>
          <pre className="pre-wrap">{JSON.stringify(JSON.parse(data.turn.plan_json), null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

/** 16.6: the plan is the Master's alone; here the admin reads it, edits it and locks what must stay. */
export function Plan({ mem, fail, refreshKey }) {
  const [p, setP] = useState(null);
  const [draft, setDraft] = useState(null);
  const [locked, setLocked] = useState({ fields: [], items: [] });

  const load = useCallback(async () => {
    try {
      const res = await mem.plan();
      setP(res);
      setLocked(res.plan?.locked ?? { fields: [], items: [] });
      setDraft(null);
    } catch (err) {
      fail(err);
    }
  }, [mem.plan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
  }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // While a new plan is being written the page waits for it, unless something here is being changed.
  const editing = draft !== null || (!!p?.plan && JSON.stringify(locked) !== JSON.stringify(p.plan.locked));
  useEffect(() => {
    if (!p?.pending || editing) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [p?.pending, editing, load]);

  if (!p) return <p className="muted">Caricamento…</p>;
  if (!p.plan) return (
    <div>
      <p className="muted">{p.pending ? "Il Master sta preparando il suo piano…" : "Ancora nessun piano: nasce dopo il primo turno."}</p>
      <button onClick={async () => { await mem.updatePlan().catch(fail); load(); }}>Prepara ora</button>
    </div>
  );
  const plan = p.plan.plan;
  const isLockedField = (f) => locked.fields.includes(f);
  const isLockedItem = (f, item) => locked.items.some((x) => x.field === f && JSON.stringify(x.item) === JSON.stringify(item));
  const toggleField = (f) => setLocked({ ...locked, fields: isLockedField(f) ? locked.fields.filter((x) => x !== f) : [...locked.fields, f] });
  const toggleItem = (f, item) =>
    setLocked({ ...locked, items: isLockedItem(f, item) ? locked.items.filter((x) => !(x.field === f && JSON.stringify(x.item) === JSON.stringify(item))) : [...locked.items, { field: f, item }] });
  const dirty = draft !== null || JSON.stringify(locked) !== JSON.stringify(p.plan.locked);

  const save = async () => {
    let next = plan;
    if (draft !== null) {
      try {
        next = JSON.parse(draft);
      } catch {
        return fail(new Error("Il piano non è JSON valido"));
      }
    }
    try {
      await mem.savePlan(next, locked);
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const ev = p.plan.evaluation;
  return (
    <div className="plan">
      <p className="muted">
        Versione {p.plan.version} · {p.plan.trigger} · dopo il turno {p.plan.based_on_turn} · {p.plan.tokens} token{p.pending ? " · aggiornamento in corso…" : ""}.
        Il piano non va mai ai giocatori. Le voci con il lucchetto restano uguali a ogni aggiornamento.
      </p>
      {p.fronts?.length > 0 && (
        <div className="plan-field">
          <div className="card-title"><strong>Fronti, come li conta il server ora</strong></div>
          <ul>
            {p.fronts.map((f) => (
              <li key={f.id}>
                <strong>{f.nome}</strong>: {f.passi_fatti}/{f.passi_totali}{f.passi_fatti >= f.passi_totali ? " (compiuto)" : ""}. Alla fine: {f.alla_fine}
                {f.avanza_quando ? <> · avanza quando: {f.avanza_quando}</> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft === null ? (
        PLAN_FIELDS.map((f) => (
          <div key={f} className="plan-field">
            <div className="card-title">
              <strong>{PLAN_IT[f]}</strong>
              <label className="check"><input type="checkbox" checked={isLockedField(f)} onChange={() => toggleField(f)} /> 🔒 tutto</label>
            </div>
            {Array.isArray(plan[f]) ? (
              plan[f].length ? (
                <ul>
                  {plan[f].map((item, i) => (
                    <li key={i}>
                      <label className="check">
                        <input type="checkbox" disabled={isLockedField(f)} checked={isLockedField(f) || isLockedItem(f, item)} onChange={() => toggleItem(f, item)} /> 🔒
                      </label>{" "}
                      {Object.values(item).map((v) => (Array.isArray(v) ? v.join("; ") : String(v ?? ""))).filter(Boolean).join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">—</p>
            ) : <p>{plan[f] || "—"}</p>}
          </div>
        ))
      ) : (
        <textarea className="mono" rows={18} value={draft} onChange={(e) => setDraft(e.target.value)} />
      )}
      {ev && (
        <details>
          <summary>Valutazione del Master</summary>
          <pre className="mono">{JSON.stringify(ev, null, 2)}</pre>
        </details>
      )}
      <div className="row-actions">
        {draft === null ? <button onClick={() => setDraft(JSON.stringify(plan, null, 2))}>Modifica il testo</button> : <button onClick={() => setDraft(null)}>Annulla modifica</button>}
        <button className="primary" disabled={!dirty} onClick={save}>Salva</button>
        <button onClick={async () => { try { await mem.updatePlan(); await load(); } catch (err) { fail(err); } }}>Aggiorna ora</button>
      </div>
      <details>
        <summary>Versioni ({p.versions.length})</summary>
        <ul>{p.versions.map((v) => <li key={v.version}>v{v.version} · {v.trigger} · turno {v.based_on_turn} · {v.created_at.slice(0, 16).replace("T", " ")}</li>)}</ul>
      </details>
    </div>
  );
}

function Tools({ view, run, mem, names, fail, matchId }) {
  const [est, setEst] = useState(null);
  const [settings, setSettings] = useState(view.settings);
  const [mode, setMode] = useState(null);
  useEffect(() => {
    api.getMatch(matchId).then((r) => setMode({ plan_mode: r.match.plan_mode, narrator_temperature: r.match.narrator_temperature })).catch(fail);
  }, [matchId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tools">
      <h4>Turno del Master</h4>
      {mode && (
        <form className="inline-form" onSubmit={(e) => {
          e.preventDefault();
          run(() => api.setPlanMode(matchId, mode.plan_mode, Number(mode.narrator_temperature)));
        }}>
          <label>Modalità{" "}
            <select value={mode.plan_mode} onChange={(e) => setMode({ ...mode, plan_mode: e.target.value })}>
              <option value="always">Pianifica → Narra a ogni messaggio</option>
              <option value="auto">Pianifica solo per azioni rischiose, combattimento e tiri</option>
              <option value="off">Chiamata unica</option>
            </select>
          </label>
          <label>Temperatura del narratore <input type="number" step="0.05" min={0.2} max={1.2} value={mode.narrator_temperature} onChange={(e) => setMode({ ...mode, narrator_temperature: e.target.value })} /></label>
          <button>Salva</button>
        </form>
      )}
      <p className="muted">Il pianificatore (temperatura 0,3) valuta la giocata, decide tiri, effetti e cambi di scena; il narratore la racconta. Se il narratore fa agire i PG dei giocatori, abbassa la sua temperatura.</p>
      <h4>Capitoli e piano</h4>
      <form className="inline-form" onSubmit={(e) => {
        e.preventDefault();
        run(() => mem.edit({ kind: "settings", values: { chapter_every_turns: Number(settings.chapter_every_turns), master_plan_every_turns: Number(settings.master_plan_every_turns) } }));
      }}>
        <label>Capitolo ogni <input type="number" min={2} max={100} value={settings.chapter_every_turns} onChange={(e) => setSettings({ ...settings, chapter_every_turns: e.target.value })} /> turni</label>
        <label>Piano ogni <input type="number" min={1} max={100} value={settings.master_plan_every_turns} onChange={(e) => setSettings({ ...settings, master_plan_every_turns: e.target.value })} /> turni</label>
        <button>Salva</button>
      </form>
      <button onClick={() => run(() => mem.closeChapter())}>Chiudi il capitolo ora</button>

      <h4>Profili dei personaggi</h4>
      {view.profiles.length === 0 && <p className="muted">I profili nascono alla fine del primo capitolo.</p>}
      {view.profiles.map((p) => (
        <details key={p.id}>
          <summary>{names[p.character_id] ?? p.character_id} <small className="muted">turno {p.based_on_turn}{p.source === "admin" ? " · admin" : ""}</small></summary>
          <p className="pre">{p.text}</p>
          <button className="link-btn" onClick={() => {
            const t = window.prompt("Profilo", p.text);
            if (t && t.trim() !== p.text) run(() => mem.edit({ kind: "profile", character_id: p.character_id, text: t.trim() }));
          }}>Modifica</button>
        </details>
      ))}

      <h4>Ricostruisci la memoria</h4>
      <p className="muted">Cancella fatti, schede, stato e riassunti e li rifà da capo, turno per turno, leggendo la partita.</p>
      {!est ? (
        <button onClick={async () => { try { setEst(await mem.rebuildEstimate()); } catch (err) { fail(err); } }}>Stima il costo</button>
      ) : (
        <div className="row-actions">
          <span>{est.turns} turni, circa {Math.round(est.estimated_tokens / 1000)}k token.</span>
          <button className="danger" onClick={() => window.confirm("Ricostruire tutta la memoria della partita?") && run(() => mem.rebuild()).then(() => setEst(null))}>Ricostruisci</button>
        </div>
      )}

      <h4>Lavori</h4>
      <ul className="memory-list">
        {view.jobs.map((j) => (
          <li key={j.id}><span>{j.kind} <small className="muted">{j.status}{j.attempts ? ` · tentativi ${j.attempts}` : ""}</small></span>{j.last_error && <small className="danger-text">{j.last_error}</small>}</li>
        ))}
      </ul>
    </div>
  );
}
