import { useCallback, useState } from "react";

import { act, useLoad } from "../ui.js";

// Phase 3 admin: the sheet template (7.1) and the two-column check of every imported sheet (7.2).

const ORIGIN = { pregen: "pregenerato", custom: "personalizzato", sequel: "dal seguito" };

export default function CharactersTab({ c, fail }) {
  const [selected, setSelected] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const loader = useCallback(
    async () => ({ tpl: await c.sheetTemplate(), list: (await c.characters(showArchived)).characters, creation: await c.creationRules() }),
    [c, showArchived],
  );
  const [data, reload] = useLoad(loader, fail);
  if (!data) return <p className="muted">Caricamento…</p>;
  if (selected) return <CharacterReview c={c} fail={fail} id={selected} onBack={() => { setSelected(null); reload(); }} />;
  const toCheck = data.list.filter((ch) => !ch.verified_at).length;
  return (
    <>
      <TemplateSection c={c} fail={fail} tpl={data.tpl} reload={reload} />
      <CreationRulesSection c={c} fail={fail} rules={data.creation.rules} reload={reload} />
      <section className="extension-form">
        <div className="card-title">
          <strong>Personaggi ({data.list.length})</strong>
          <label className="check">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> mostra archiviati
          </label>
        </div>
        <p className="muted">
          Si importano con <code>tools/ingest pregens</code> (una scheda per pagina) o <code>tools/ingest sheet</code>. Ogni scheda va
          verificata: testo originale a sinistra, campi a destra, in rosso quelli che i controlli non ritrovano nel testo. Una scheda non
          verificata si può usare, ma il Master la vede marcata «non verificata». Da verificare: {toCheck}.
        </p>
        {data.list.length === 0 && <p className="muted">Nessun personaggio.</p>}
        <div className="cards">
          {data.list.map((ch) => (
            <button key={ch.id} className="card card-btn" onClick={() => setSelected(ch.id)} style={{ borderLeft: `4px solid ${ch.color}` }}>
              <div className="card-title">
                <strong>{ch.name}</strong>
                {ch.verified_at ? <span className="tag ok">verificata</span> : <span className="tag">da verificare</span>}
              </div>
              <div className="card-meta">
                {ch.concept || "—"} · {ORIGIN[ch.origin]}{ch.scenario_id ? " · di uno scenario" : ""}{ch.archived ? " · archiviato" : ""}
              </div>
              {ch.issues > 0 && <div className="warn-text small">{ch.issues} campi da controllare</div>}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function TemplateSection({ c, fail, tpl, reload }) {
  const initial = tpl.draft ? tpl.draft.json : tpl.template ? JSON.stringify(tpl.template, null, 2) : "";
  const [text, setText] = useState(initial);
  const [example, setExample] = useState("");
  const [busy, setBusy] = useState(false);
  const save = act(fail, async () => {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error(`JSON non valido: ${err.message}`);
    }
    await c.saveSheetTemplate(parsed);
  }, reload);
  const [upgraded, setUpgraded] = useState(null);
  const upgrade = act(fail, async () => setUpgraded(await c.upgradeSheets()), reload);
  const propose = act(fail, async () => {
    setBusy(true);
    try {
      const { draft } = await c.proposeSheetTemplate(example);
      setText(draft.json);
    } finally {
      setBusy(false);
    }
  }, reload);
  return (
    <section className="extension-form">
      <div className="card-title">
        <strong>Modello di scheda</strong>
        <span className="tag">{tpl.version ? `versione ${tpl.version}` : "nessuno"}</span>
      </div>
      <p className="muted">
        I campi di una scheda di questo gioco. <code>prompt</code> dice cosa vede il Master: <code>full</code> per il PG che agisce,{" "}
        <code>short</code> anche per gli altri, <code>retrieval</code> solo quando serve, <code>hidden</code> mai. <code>dynamic</code> sono i
        valori che cambiano in partita. <code>derived</code> li calcola il server con una formula, per esempio <code>floor((con + siz) / 10)</code>. <code>table</code> li ricava da una tabella del manuale (bonus al danno e Corporatura da STR+TAG). <code>default</code> è il valore iniziale quando la scheda non ce l'ha (Fortuna 50). Se la scheda stampa un valore diverso da quello calcolato, viene segnalata.
      </p>
      {tpl.draft && (
        <p className={tpl.draft.error ? "warn-text small" : "ok-text small"}>
          Bozza proposta dall'LLM, non ancora salvata{tpl.draft.error ? `: ${tpl.draft.error}` : ": valida, controllala e salvala."}
        </p>
      )}
      <textarea className="log-editor" style={{ minHeight: 260 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <div className="card-actions">
        <button className="primary" onClick={save} disabled={!text.trim()}>Salva il modello</button>
        {tpl.template && <small className="muted">Le schede già importate tengono la versione con cui sono nate, finché non le aggiorni.</small>}
      </div>
      {tpl.outdated > 0 && (
        <div className="card-actions">
          <span className="warn-text small">{tpl.outdated} schede usano una versione precedente del modello.</span>
          <button onClick={upgrade}>Aggiorna le schede alla versione {tpl.version}</button>
        </div>
      )}
      {upgraded && (
        <p className="muted">
          Aggiornate {upgraded.upgraded} schede.{" "}
          {upgraded.unverified.length > 0 ? `Da verificare di nuovo, perché i controlli hanno trovato qualcosa: ${upgraded.unverified.join(", ")}.` : "Quelle verificate restano verificate."}
        </p>
      )}
      <details className="sub-card">
        <summary>Proponi un modello da una scheda di esempio</summary>
        <textarea rows={6} value={example} onChange={(e) => setExample(e.target.value)} placeholder="Incolla il testo di una scheda" />
        <button onClick={propose} disabled={busy || example.trim().length < 20}>{busy ? "Proposta in corso…" : "Proponi"}</button>
      </details>
    </section>
  );
}

/** Custom characters (Riccardo, 21/12/2026): the rulebook's creation rules, as JSON in the database. */
function CreationRulesSection({ c, fail, rules, reload }) {
  const [text, setText] = useState(rules ? JSON.stringify(rules, null, 2) : "");
  const save = act(fail, async () => {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error(`JSON non valido: ${err.message}`);
    }
    await c.saveCreationRules(parsed);
  }, reload);
  return (
    <details className="extension-form">
      <summary className="card-title">
        <strong>Regole di creazione dei personaggi</strong>
        <span className="tag">{rules ? `${rules.occupations.length} occupazioni` : "nessuna"}</span>
      </summary>
      <p className="muted">
        Con queste regole i giocatori creano i loro personaggi dalla pagina della campagna («Crea un personaggio»): metodi per le caratteristiche,
        età, occupazioni con abilità, Credito e formula dei punti, interessi personali. Le abilità usano i nomi dell'elenco delle prove possibili;
        serve anche quell'elenco approvato. Le regole restano nel database, mai nel repository.
      </p>
      <textarea className="log-editor" style={{ minHeight: 260 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <div className="card-actions">
        <button className="primary" onClick={save} disabled={!text.trim()}>Salva le regole</button>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- two-column check (7.2)

const asText = (v) => (v === null || v === undefined ? "" : String(v));

function CharacterReview({ c, fail, id, onBack }) {
  const loader = useCallback(() => c.character(id), [c, id]);
  const [view, reload] = useLoad(loader, fail);
  const [edit, setEdit] = useState(null);
  if (!view) return <p className="muted">Caricamento…</p>;
  const data = edit ?? view.sheet.data;
  const issues = new Map();
  for (const i of view.sheet.report?.issues ?? []) issues.set(i.path, [...(issues.get(i.path) ?? []), i.message]);
  const change = (group, field, value, index) => {
    const next = structuredClone(data);
    if (index === undefined) next[group] = { ...next[group], [field]: value };
    else next[group][index] = { ...next[group][index], [field]: value };
    setEdit(next);
  };
  const changeList = (group, items) => setEdit({ ...structuredClone(data), [group]: items });
  const save = (verify) => act(fail, () => c.saveSheet(id, data, verify), async () => { setEdit(null); await reload(); })();
  const archive = act(fail, () => c.updateCharacter(id, { archived: !view.character.archived }), reload);

  return (
    <>
      <div className="panel-head">
        <div>
          <button className="link-btn" onClick={onBack}>← Personaggi</button>
          <h2>{view.character.name}</h2>
          <p>
            Scheda v{view.sheet.version} · {view.sheet.verified_at ? `verificata il ${new Date(view.sheet.verified_at).toLocaleString("it-IT")}` : "non verificata"}
            {view.character.source_name ? ` · ${view.character.source_name}` : ""}
          </p>
        </div>
        <div className="head-actions">
          <button className="danger-text" onClick={archive}>{view.character.archived ? "Ripristina" : "Archivia"}</button>
        </div>
      </div>
      <div className="review-grid">
        <div>
          <h3 className="review-title">Testo della scheda</h3>
          <pre className="source-pre">{view.sheet.source_text || "(nessun testo)"}</pre>
        </div>
        <div>
          <h3 className="review-title">Campi estratti</h3>
          {issues.size > 0 && <p className="warn-text small">{issues.size} campi da controllare: sono in rosso.</p>}
          {view.template.groups.map((g) =>
            g.type === "list" ? (
              <ListGroup key={g.key} g={g} items={data[g.key] ?? []} issues={issues} onChange={change} onItems={changeList} />
            ) : (
              <fieldset key={g.key} className="sheet-group">
                <legend>{g.label}</legend>
                {g.fields.map((f) => {
                  const path = `${g.key}.${f.key}`;
                  const msgs = issues.get(path);
                  const value = data[g.key]?.[f.key];
                  return (
                    <label key={f.key} className={`field-row ${msgs ? "flagged" : ""}`}>
                      <span>{f.label}{f.dynamic ? " ·" : ""}</span>
                      {f.derived || f.table ? (
                        <input value={asText(value)} disabled title="Calcolato dal server" />
                      ) : f.type === "longtext" ? (
                        <textarea rows={2} value={asText(value)} onChange={(e) => change(g.key, f.key, e.target.value)} />
                      ) : f.type === "bool" ? (
                        <input type="checkbox" checked={!!value} onChange={(e) => change(g.key, f.key, e.target.checked)} />
                      ) : (
                        <input value={asText(value)} onChange={(e) => change(g.key, f.key, e.target.value)} />
                      )}
                      {msgs && <small className="warn-text">{msgs.join("; ")}</small>}
                    </label>
                  );
                })}
              </fieldset>
            ),
          )}
          <BaseSkills skills={view.base_skills} />
          <div className="card-actions">
            <button onClick={() => save(false)} disabled={!edit}>Salva</button>
            <button className="primary" onClick={() => save(true)}>
              {edit ? "Salva e verifica" : view.sheet.verified_at ? "Verifica di nuovo" : "Verifica: è tutto giusto"}
            </button>
            {edit && <button onClick={() => setEdit(null)}>Annulla le modifiche</button>}
          </div>
          <h3 className="review-title">Cosa vede il Master</h3>
          <div className="prose">{view.render_full}</div>
          <small className="muted">Gli altri giocatori, nella scheda breve:</small>
          <div className="prose">{view.render_short}</div>
        </div>
      </div>
    </>
  );
}

function ListGroup({ g, items, issues, onChange, onItems }) {
  const editable = g.item_fields.filter((f) => !f.derived && !f.table);
  const derived = g.item_fields.filter((f) => f.derived || f.table);
  return (
    <fieldset className="sheet-group">
      <legend>{g.label} ({items.length})</legend>
      <table className="sheet-list">
        <thead>
          <tr>
            {editable.map((f) => <th key={f.key}>{f.label}</th>)}
            {derived.length > 0 && <th>{derived.map((f) => f.label).join(" / ")}</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const msgs = g.item_fields.flatMap((f) => issues.get(`${g.key}[${i}].${f.key}`) ?? []);
            return (
              <tr key={i} className={msgs.length ? "flagged" : ""} title={msgs.join("; ")}>
                {editable.map((f) => (
                  <td key={f.key}>
                    <input value={asText(item[f.key])} onChange={(e) => onChange(g.key, f.key, e.target.value, i)} />
                  </td>
                ))}
                {derived.length > 0 && <td className="muted">{derived.map((f) => asText(item[f.key])).join(" / ")}</td>}
                <td>
                  <button className="danger-text" onClick={() => onItems(g.key, items.filter((_, j) => j !== i))} title="Togli">×</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {items.some((_, i) => g.item_fields.some((f) => issues.has(`${g.key}[${i}].${f.key}`))) && (
        <small className="warn-text">
          {items.flatMap((_, i) => g.item_fields.flatMap((f) => (issues.get(`${g.key}[${i}].${f.key}`) ?? []).map((m) => `${items[i]?.name ?? i + 1}: ${m}`))).join(" · ")}
        </small>
      )}
      <button onClick={() => onItems(g.key, [...items, Object.fromEntries(editable.map((f) => [f.key, null]))])}>+ Aggiungi</button>
    </fieldset>
  );
}

/** Skills without points, at the base value of the approved catalogue computed on this character. */
export function BaseSkills({ skills, open = false }) {
  if (!skills) return null;
  return (
    <details className="sheet-group" open={open}>
      <summary className="base-skills-title">Abilità al valore base ({skills.length})</summary>
      {skills.length === 0 ? (
        <p className="muted">Compaiono quando approvi le «Prove possibili» nella scheda Regole.</p>
      ) : (
        <>
          <p className="muted">Quelle in cui il personaggio non ha punti: valgono il valore base del manuale, calcolato su di lui.</p>
          <div className="base-skills">
            {skills.map((s) => (
              <span key={s.nome}>{s.nome_it && s.nome_it !== s.nome ? `${s.nome_it} (${s.nome})` : s.nome} <strong>{s.value}</strong></span>
            ))}
          </div>
        </>
      )}
    </details>
  );
}
