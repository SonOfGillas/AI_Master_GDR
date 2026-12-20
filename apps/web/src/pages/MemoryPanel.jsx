import { useCallback, useEffect, useState } from "react";

import { api } from "../api.js";

// Admin only (9.5, 16.6, 12.2): the match's live memory, editable; sheet proposals; the turns with
// their backstage; the Master plan with its locks; chapter, rebuild and settings.

const PLAN_LISTS = ["semi", "colpi_di_scena", "agende_png", "divergenze", "orologi"];
const PLAN_FIELDS = ["punto_della_storia", ...PLAN_LISTS, "ritmo"];
const PLAN_IT = {
  punto_della_storia: "Punto della storia", semi: "Semi", colpi_di_scena: "Colpi di scena", agende_png: "Agende dei PNG",
  divergenze: "Divergenze", orologi: "Orologi", ritmo: "Ritmo",
};

export default function MemoryPanel({ matchId, seats, refreshKey, fail, onChanged }) {
  const mem = api.memory(matchId);
  const [view, setView] = useState(null);
  const [tab, setTab] = useState("facts");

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
      <div className="segmented wrap">
        {[["facts", "Fatti"], ["entities", "Schede"], ["world", "Stato"], ["proposals", `Proposte${pending.length ? ` (${pending.length})` : ""}`], ["turns", "Turni"], ["plan", "Master plan"], ["tools", "Strumenti"]].map(([k, label]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "facts" && <Facts view={view} run={run} mem={mem} />}
      {tab === "entities" && <Entities view={view} run={run} mem={mem} />}
      {tab === "world" && <World view={view} run={run} mem={mem} />}
      {tab === "proposals" && <Proposals view={view} run={run} mem={mem} names={names} />}
      {tab === "turns" && <Turns view={view} run={run} mem={mem} names={names} fail={fail} />}
      {tab === "plan" && <Plan mem={mem} fail={fail} refreshKey={refreshKey} />}
      {tab === "tools" && <Tools view={view} run={run} mem={mem} names={names} fail={fail} />}
    </section>
  );
}

function Facts({ view, run, mem }) {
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
            <small className="muted">
              turno {f.turn_id ?? "—"} · importanza {f.importance}{f.visibility === "gm" ? " · segreto" : ""}{f.source === "admin" ? " · admin" : ""}{f.embedded ? "" : " · senza vettore"}
            </small>
            <span className="row-actions">
              <button className="link-btn" onClick={() => {
                const t = window.prompt("Testo del fatto", f.text);
                if (t && t.trim() !== f.text) run(() => mem.edit({ kind: "fact_edit", id: f.id, text: t.trim() }));
              }}>Modifica</button>
              <button className="link-btn" onClick={() => run(() => mem.edit({ kind: "fact_edit", id: f.id, visibility: f.visibility === "gm" ? "party" : "gm" }))}>
                {f.visibility === "gm" ? "Rendi noto" : "Rendi segreto"}
              </button>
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
      <table className="kv">
        <tbody>
          {Object.entries(view.world).map(([k, v]) => (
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
    </div>
  );
}

/** 16.6: the plan is the Master's alone; here the admin reads it, edits it and locks what must stay. */
function Plan({ mem, fail, refreshKey }) {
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

function Tools({ view, run, mem, names, fail }) {
  const [est, setEst] = useState(null);
  const [settings, setSettings] = useState(view.settings);
  return (
    <div className="tools">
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
