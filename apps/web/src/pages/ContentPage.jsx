import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";

// Admin page for the material of a game (Phase 2): rules and digest, glossary, scenarios, jobs.
// Everything the model will read passes through here for approval.

const TABS = [
  ["rules", "Regole"],
  ["glossary", "Glossario"],
  ["scenarios", "Scenari"],
  ["jobs", "Job e costi"],
];

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("it-IT") : "—");

export default function ContentPage({ campaignId, isAdmin, fail }) {
  const [tab, setTab] = useState("rules");
  const c = useMemo(() => api.content(campaignId), [campaignId]);
  if (!isAdmin) return <div className="empty-state"><h2>Solo per l'admin</h2><p>Sblocca l'admin nella barra a sinistra.</p></div>;
  return (
    <div className="content-page">
      <div className="panel-head padded">
        <div>
          <h2>Manuali e scenari</h2>
          <p>Ciò che il modello leggerà. Nulla entra nei prompt finché non lo approvi.</p>
        </div>
        <button onClick={() => go(`/campaign/${campaignId}`)}>← Partite</button>
      </div>
      <div className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="panel">
        {tab === "rules" && <RulesTab c={c} fail={fail} />}
        {tab === "glossary" && <GlossaryTab c={c} fail={fail} />}
        {tab === "scenarios" && <ScenariosTab c={c} fail={fail} />}
        {tab === "jobs" && <JobsTab c={c} fail={fail} />}
      </div>
    </div>
  );
}

/** Loads with `loader`, exposes [data, reload]. */
function useLoad(loader, fail) {
  const [data, setData] = useState(null);
  const reload = useCallback(async () => {
    try {
      setData(await loader());
    } catch (err) {
      fail(err);
    }
  }, [loader, fail]);
  useEffect(() => {
    reload();
  }, [reload]);
  return [data, reload];
}

const act = (fail, fn, after) => async (...args) => {
  try {
    await fn(...args);
    if (after) await after();
  } catch (err) {
    fail(err);
  }
};

// ---------------------------------------------------------------- rules

function RulesTab({ c, fail }) {
  const loader = useCallback(async () => ({ docs: (await c.documents()).documents, digest: await c.digest() }), [c]);
  const [data, reload] = useLoad(loader, fail);
  const [text, setText] = useState(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(null);
  if (!data) return <p className="muted">Caricamento…</p>;
  const d = data.digest.digest;
  const editing = text !== null;

  return (
    <>
      <section className="extension-form">
        <div className="card-title"><strong>Documenti</strong></div>
        {data.docs.length === 0 && <p className="muted">Nessun documento. Caricali con tools/ingest (vedi il suo README).</p>}
        {data.docs.map((doc) => (
          <div key={doc.id} className="invite-row">
            <span>
              <strong>{doc.title}</strong> <span className="tag">{doc.kind}</span> <span className="tag">{doc.lang}</span>{" "}
              <small className="muted">{doc.chunks} frammenti · embedding {doc.embedded} · ~{doc.tokens} token</small>
            </span>
            <button className={doc.active ? "danger-text" : ""} onClick={act(fail, () => c.setDocumentActive(doc.id, !doc.active), reload)}>
              {doc.active ? "Disattiva" : "Riattiva"}
            </button>
          </div>
        ))}
      </section>

      <section className="extension-form">
        <div className="card-title">
          <strong>Riassunto delle regole (digest)</strong>
          <span className="head-actions">
            {d && (d.approved_at ? <span className="tag ok">approvato {fmtDate(d.approved_at)}</span> : <span className="tag">da approvare</span>)}
            <button onClick={act(fail, c.startDigest, reload)} title="Riassume i capitoli già fatti solo se il manuale è cambiato">Genera</button>
          </span>
        </div>
        {!d && <p className="muted">Non ancora generato.</p>}
        {d && !editing && (
          <>
            <p className="muted">~{d.tokens} token stimati (obiettivo 800). Entra in ogni prompt del Master: controlla soprattutto i numeri.</p>
            <div className="prose">{d.text}</div>
            <div className="form-row">
              <button onClick={() => setText(d.text)}>Modifica</button>
              {!d.approved_at && <button className="primary" onClick={act(fail, c.approveDigest, reload)}>Approva</button>}
            </div>
          </>
        )}
        {editing && (
          <>
            <textarea className="log-editor tall" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="form-row">
              <button onClick={() => setText(null)}>Annulla</button>
              <button className="primary" onClick={act(fail, () => c.updateDigest(text), async () => { setText(null); await reload(); })}>
                Salva (andrà riapprovato)
              </button>
            </div>
          </>
        )}
        {data.digest.parts.length > 0 && (
          <details>
            <summary>Sintesi per capitolo ({data.digest.parts.length})</summary>
            {data.digest.parts.map((p) => (
              <div key={p.chapter} className="sub-card">
                <strong>{p.chapter}</strong> <small className="muted">~{p.tokens} token</small>
                <div className="prose small">{p.text || <em className="muted">nessuna meccanica di uso frequente</em>}</div>
              </div>
            ))}
          </details>
        )}
      </section>

      <section className="extension-form">
        <div className="card-title"><strong>Prova la ricerca nel manuale</strong></div>
        <form className="form-row" onSubmit={(e) => { e.preventDefault(); if (query.trim()) act(fail, async () => setFound(await c.search(query.trim(), "rules")))(); }}>
          <input className="grow-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Una domanda come la farebbe un giocatore" />
          <button className="primary" type="submit">Cerca</button>
        </form>
        {found && <SearchResults found={found} />}
      </section>
    </>
  );
}

function SearchResults({ found }) {
  return (
    <div>
      {found.warning && <p className="warn-text">{found.warning}</p>}
      {Object.entries(found.bridged).map(([lang, q]) => (
        <p key={lang} className="muted">Parole chiave in {lang}: {q || "— (solo similarità di significato)"}</p>
      ))}
      {found.results.map((r) => (
        <details key={r.id} className="sub-card">
          <summary>
            p. {r.page_from}{r.page_to !== r.page_from ? `–${r.page_to}` : ""} · {r.heading_path}{" "}
            <small className="muted">(significato #{r.vector_rank ?? "–"} {r.vector_score ?? ""} · parole #{r.lexical_rank ?? "–"})</small>
          </summary>
          <div className="prose small">{r.text}</div>
        </details>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- glossary

function GlossaryTab({ c, fail }) {
  const loader = useCallback(async () => (await c.glossary()).glossary, [c]);
  const [items, reload] = useLoad(loader, fail);
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("proposed");
  const [play, setPlay] = useState("");
  const [source, setSource] = useState("");
  if (!items) return <p className="muted">Caricamento…</p>;
  const f = filter.trim().toLowerCase();
  const shown = items.filter(
    (g) => (status === "all" || g.status === status) && (!f || g.term_play.toLowerCase().includes(f) || g.term_source.toLowerCase().includes(f)),
  );
  const counts = items.reduce((acc, g) => ({ ...acc, [g.status]: (acc[g.status] || 0) + 1 }), {});
  const set = (g, s) => act(fail, () => c.setGlossary(g.term_play, g.term_source, s), reload)();
  const approveShown = act(fail, async () => {
    for (const g of shown.filter((x) => x.status === "proposed")) await c.setGlossary(g.term_play, g.term_source, "approved");
  }, reload);

  return (
    <section className="extension-form">
      <p className="muted">
        Termine di gioco in italiano → termine del manuale. Serve alla ricerca (anche i proposti) e, solo se approvato,
        al Master per tradurre in modo coerente. Proposti: {counts.proposed || 0} · approvati: {counts.approved || 0} · scartati: {counts.rejected || 0}.
      </p>
      <div className="form-row">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Stato">
          <option value="proposed">Proposti</option>
          <option value="approved">Approvati</option>
          <option value="rejected">Scartati</option>
          <option value="all">Tutti</option>
        </select>
        <input className="grow-input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtra" />
        {status === "proposed" && shown.length > 0 && (
          <button onClick={approveShown} title="Approva tutti i termini proposti mostrati">Approva i {shown.length} mostrati</button>
        )}
      </div>
      <div className="gloss-list">
        {shown.map((g) => (
          <div key={`${g.term_play}|${g.term_source}`} className="invite-row">
            <span><strong>{g.term_play}</strong> = {g.term_source}</span>
            <span className="head-actions">
              {g.status !== "approved" && <button onClick={() => set(g, "approved")} title="Approva">✓</button>}
              {g.status !== "rejected" && <button className="danger-text" onClick={() => set(g, "rejected")} title="Scarta">✗</button>}
            </span>
          </div>
        ))}
        {shown.length === 0 && <p className="muted">Nessun termine.</p>}
      </div>
      <form
        className="form-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (play.trim() && source.trim())
            act(fail, () => c.setGlossary(play.trim(), source.trim(), "approved"), async () => { setPlay(""); setSource(""); await reload(); })();
        }}
      >
        <input value={play} onChange={(e) => setPlay(e.target.value)} placeholder="Termine italiano" />
        <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Termine del manuale" />
        <button className="primary" type="submit">Aggiungi approvato</button>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------- scenarios

const MODE = { full: "intero nel prompt", long: "campagna lunga", incomplete: "caricamento incompleto" };

function ScenariosTab({ c, fail }) {
  const loader = useCallback(async () => (await c.scenarios()).scenarios, [c]);
  const [list, reload] = useLoad(loader, fail);
  const [open, setOpen] = useState(null);
  if (!list) return <p className="muted">Caricamento…</p>;
  if (open) return <ScenarioDetail c={c} fail={fail} id={open} onBack={() => { setOpen(null); reload(); }} />;
  return (
    <section className="cards">
      {list.length === 0 && <p className="muted">Nessuno scenario. Caricali con tools/ingest scenario.</p>}
      {list.map((s) => (
        <button key={s.id} className="card card-btn" onClick={() => setOpen(s.id)}>
          <div className="card-title">
            <strong>{s.title}</strong>
            {s.playable ? <span className="tag ok">giocabile</span> : <span className="tag">da approvare</span>}
          </div>
          <div className="card-meta">
            {MODE[s.mode]} · ~{s.full_tokens ?? "?"} token · {s.sections} sezioni{s.mode === "long" ? ` · ${s.chapters} capitoli` : ""}
            {s.page_from ? ` · pp. ${s.page_from}–${s.page_to}` : ""}
          </div>
        </button>
      ))}
    </section>
  );
}

function ScenarioDetail({ c, fail, id, onBack }) {
  const loader = useCallback(() => c.scenario(id), [c, id]);
  const [data, reload] = useLoad(loader, fail);
  const [excerpt, setExcerpt] = useState(null);
  const [chapter, setChapter] = useState(0);
  if (!data) return <p className="muted">Caricamento…</p>;
  const { scenario, version, mode, playable, chapters, references } = data;
  const long = mode === "long";

  return (
    <>
      <div className="card-title">
        <button onClick={onBack}>← Scenari</button>
        <strong>{scenario.title}</strong>
        <span className="head-actions">
          {playable ? <span className="tag ok">giocabile</span> : <span className="tag">da approvare</span>}
          <span className="tag">{MODE[mode]}</span>
          <small className="muted">~{version.full_tokens} token</small>
        </span>
      </div>

      <section className="extension-form">
        <div className="card-title">
          <strong>Estratto per il narratore</strong>
          <span className="head-actions">
            {version.excerpt_approved_at ? <span className="tag ok">approvato</span> : version.narrator_excerpt && <span className="tag">da approvare</span>}
            <button onClick={act(fail, () => c.prepare(id), reload)} title="Avvia le chiamate LLM che mancano: estratto e, per le campagne lunghe, indice e schede per capitolo">
              Prepara
            </button>
          </span>
        </div>
        <p className="muted">Tono e voci dei PNG, senza segreti. Il narratore non vede lo scenario: vede questo e le battute del planner.</p>
        {!version.narrator_excerpt && <p className="muted">Non ancora generato: premi «Prepara», poi controlla la scheda «Job e costi».</p>}
        {version.narrator_excerpt && excerpt === null && (
          <>
            <div className="prose">{version.narrator_excerpt}</div>
            <div className="form-row">
              <button onClick={() => setExcerpt(version.narrator_excerpt)}>Modifica</button>
              {!version.excerpt_approved_at && <button className="primary" onClick={act(fail, () => c.approve(id, "excerpt"), reload)}>Approva</button>}
            </div>
          </>
        )}
        {excerpt !== null && (
          <>
            <textarea className="log-editor tall" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} />
            <div className="form-row">
              <button onClick={() => setExcerpt(null)}>Annulla</button>
              <button className="primary" onClick={act(fail, () => c.updateExcerpt(id, excerpt), async () => { setExcerpt(null); await reload(); })}>Salva</button>
            </div>
          </>
        )}
      </section>

      {long && (
        <section className="extension-form">
          <div className="card-title">
            <strong>Capitoli ({chapters.length})</strong>
            {chapters.some((ch) => ch.extracted_at && !ch.approved_at) && (
              <button className="primary" onClick={act(fail, () => c.approve(id, "all_chapters"), reload)}>Approva tutti</button>
            )}
          </div>
          <p className="muted">Per ogni capitolo: righe dell'indice e schede con le frasi originali. In gioco entra il capitolo in corso in originale.</p>
          {chapters.map((ch) => (
            <ChapterCard key={ch.ord} c={c} fail={fail} id={id} ch={ch} refs={references.filter((r) => r.chapter_ord === ch.ord)} reload={reload} />
          ))}
        </section>
      )}

      <ContextPreview c={c} fail={fail} id={id} chapters={long ? chapters : null} chapter={chapter} setChapter={setChapter} />
    </>
  );
}

function ChapterCard({ c, fail, id, ch, refs, reload }) {
  const [text, setText] = useState(null);
  return (
    <details className="sub-card">
      <summary>
        {ch.ord + 1}. {ch.title} <small className="muted">~{ch.tokens} token · {refs.length} schede</small>{" "}
        {ch.approved_at ? <span className="tag ok">approvato</span> : ch.extracted_at ? <span className="tag">da approvare</span> : <span className="tag">da estrarre</span>}
      </summary>
      {text === null ? (
        <>
          <div className="prose small">{ch.index_text || <em className="muted">indice non ancora estratto</em>}</div>
          <div className="form-row">
            {ch.index_text && <button onClick={() => setText(ch.index_text)}>Modifica indice</button>}
            {ch.extracted_at && !ch.approved_at && <button className="primary" onClick={act(fail, () => c.approve(id, "chapter", ch.ord), reload)}>Approva capitolo</button>}
          </div>
        </>
      ) : (
        <>
          <textarea className="log-editor tall" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="form-row">
            <button onClick={() => setText(null)}>Annulla</button>
            <button className="primary" onClick={act(fail, () => c.updateChapter(id, ch.ord, text), async () => { setText(null); await reload(); })}>Salva</button>
          </div>
        </>
      )}
      {refs.map((r) => (
        <div key={r.id} className="ref-row">
          <span className="tag">{r.kind}</span> <strong>{r.name}</strong>{r.page ? <small className="muted"> p. {r.page}</small> : null}
          <button className="danger-text" title="Elimina la scheda" onClick={act(fail, () => c.updateReference(id, r.id, { delete: true }), reload)}>✗</button>
          <div className="prose small">{r.text}</div>
        </div>
      ))}
    </details>
  );
}

function ContextPreview({ c, fail, id, chapters, chapter, setChapter }) {
  const [action, setAction] = useState("Scendiamo in cantina con le lanterne e cerchiamo il passaggio.");
  const [preview, setPreview] = useState(null);
  const run = act(fail, async () => setPreview(await c.contextPreview(id, action, chapters ? chapter : undefined)));
  return (
    <section className="extension-form">
      <div className="card-title"><strong>Prova del contesto del planner</strong></div>
      <p className="muted">
        Cosa vedrebbe il Master per un'azione, senza scheda, stato e memoria (arrivano nelle fasi 3–4). Budget 16.7: scenario ≤ 25.000 token, regole ≤ 2.000.
      </p>
      <div className="form-row">
        {chapters && (
          <select value={chapter} onChange={(e) => setChapter(Number(e.target.value))} aria-label="Capitolo in corso">
            {chapters.map((ch) => <option key={ch.ord} value={ch.ord}>{ch.ord + 1}. {ch.title}</option>)}
          </select>
        )}
        <input className="grow-input" value={action} onChange={(e) => setAction(e.target.value)} aria-label="Azione di prova" />
        <button className="primary" onClick={run} disabled={!action.trim()}>Calcola</button>
      </div>
      {preview && (
        <>
          <p><strong>~{preview.tokens} token</strong> in totale ({MODE[preview.mode]})</p>
          {preview.blocks.map((b) => (
            <details key={b.name} className="sub-card">
              <summary>&lt;{b.name}&gt; <small className="muted">~{b.tokens} token</small></summary>
              <div className="prose small">{b.text || <em className="muted">vuoto</em>}</div>
            </details>
          ))}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- jobs

function JobsTab({ c, fail }) {
  const loader = useCallback(async () => ({ jobs: (await c.jobs()).jobs, usage: (await c.usage()).usage }), [c]);
  const [data, reload] = useLoad(loader, fail);
  useEffect(() => {
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data) return <p className="muted">Caricamento…</p>;
  const total = data.usage.reduce((n, u) => n + (u.cost_usd || 0), 0);
  return (
    <>
      <section className="extension-form">
        <div className="card-title"><strong>Job</strong> <small className="muted">si aggiorna ogni 5 secondi</small></div>
        {data.jobs.length === 0 && <p className="muted">Nessun job.</p>}
        {data.jobs.map((j) => (
          <div key={j.id} className="invite-row">
            <span>
              #{j.id} <strong>{j.kind}</strong> <span className={`tag ${j.status === "done" ? "ok" : ""}`}>{j.status}</span>{" "}
              <small className="muted">tentativi {j.attempts} · {fmtDate(j.finished_at || j.created_at)}</small>
              {j.last_error && <div className="warn-text small">{j.last_error}</div>}
            </span>
            {j.status === "failed" && <button onClick={act(fail, () => c.retryJob(j.id), reload)}>Riprova</button>}
          </div>
        ))}
      </section>
      <section className="extension-form">
        <div className="card-title"><strong>Uso del modello</strong> <span className="tag">totale ${total.toFixed(4)}</span></div>
        <table className="usage">
          <thead><tr><th>ruolo</th><th>chiamate</th><th>token in</th><th>token out</th><th>in cache</th><th>costo</th></tr></thead>
          <tbody>
            {data.usage.map((u) => (
              <tr key={u.role}>
                <td>{u.role}</td><td>{u.calls}</td><td>{u.prompt_tokens ?? "–"}</td><td>{u.completion_tokens ?? "–"}</td>
                <td>{u.cached_tokens ?? "–"}</td><td>${(u.cost_usd ?? 0).toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
