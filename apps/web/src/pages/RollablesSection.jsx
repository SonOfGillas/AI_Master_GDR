import { useCallback, useState } from "react";

import { act, useLoad } from "../ui.js";

// Every check a character can make (Riccardo, 19/12/2026): characteristics and all the skills with
// their base value, extracted from the rulebook and approved here. The Master reads it every turn.

const parsePages = (text) =>
  text
    .split(",")
    .map((p) => p.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/))
    .filter(Boolean)
    .map((m) => ({ page_from: Number(m[1]), page_to: Number(m[2] ?? m[1]) }));

export default function RollablesSection({ c, fail, docs }) {
  const loader = useCallback(async () => (await c.rollables()).rollables, [c]);
  const [cat, reload] = useLoad(loader, fail);
  const rulesDocs = docs.filter((d) => d.kind === "rules");
  const [docId, setDocId] = useState("");
  const [pages, setPages] = useState("30-32, 54-80, 154-159");
  const [edit, setEdit] = useState(null);
  const [queued, setQueued] = useState(false);

  const extract = act(fail, async () => {
    const doc = docId || rulesDocs[0]?.id;
    await c.extractRollables(parsePages(pages).map((p) => ({ doc_id: doc, ...p })));
    setQueued(true);
  });
  const data = edit ?? cat;
  const setRow = (group, i, key, value) => {
    const next = structuredClone(data);
    next[group][i] = { ...next[group][i], [key]: value === "" ? null : value };
    setEdit(next);
  };
  const rows = (group) => data?.[group] ?? [];
  const addRow = (group) => setEdit({ ...structuredClone(data), [group]: [...rows(group), { nome: "", nome_it: null, base: null, dadi: null, uso: null }] });
  const delRow = (group, i) => setEdit({ ...structuredClone(data), [group]: rows(group).filter((_, j) => j !== i) });
  const save = act(fail, () => c.saveRollables(edit), async () => { setEdit(null); await reload(); });
  const approve = act(fail, () => c.approveRollables(), reload);

  return (
    <section className="extension-form">
      <div className="card-title">
        <strong>Prove possibili</strong>
        {cat && (cat.approved_at ? <span className="tag ok">approvato</span> : <span className="tag">da approvare</span>)}
      </div>
      <p className="muted">
        Tutte le caratteristiche e tutte le abilità del manuale con il loro valore base, e le tabelle su cui si tira (attacchi di follia e loro durata). Il Master le legge a ogni turno, così sa
        sempre quali prove esistono; <code>/roll Ascoltare</code> usa il valore della scheda o, se l'abilità non c'è, quello base.
      </p>
      <div className="form-row">
        {rulesDocs.length > 1 && (
          <select value={docId} onChange={(e) => setDocId(e.target.value)}>
            {rulesDocs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        )}
        <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="Pagine, per esempio 30-32, 54-80" />
        <button onClick={extract} disabled={!rulesDocs.length || !parsePages(pages).length}>{cat ? "Estrai di nuovo" : "Estrai dal manuale"}</button>
      </div>
      {queued && <p className="muted">Estrazione in coda: guarda «Job e costi», poi ricarica questa scheda.</p>}
      {data && (
        <>
          {data.issues?.length > 0 && (
            <p className="warn-text small">Da controllare: {data.issues.map((i) => `${i.nome}: ${i.message}`).join(" · ")}</p>
          )}
          {[["caratteristiche", "Caratteristiche", null], ["abilita", "Abilità", ["base", "Base"]], ["tabelle", "Tabelle e durate da tirare", ["dadi", "Dadi"]]].map(([group, label, extra]) => (
            <details key={group} className="sub-card">
              <summary>{label} ({rows(group).length})</summary>
              <table className="sheet-list">
                <thead>
                  <tr><th>Nome nel manuale</th><th>Nome italiano</th>{extra && <th>{extra[1]}</th>}{group === "tabelle" && <><th>Durata</th><th>Risultati</th></>}<th>A cosa serve</th><th /></tr>
                </thead>
                <tbody>
                  {rows(group).map((r, i) => (
                    <tr key={i} className={data.issues?.some((x) => x.nome === r.nome) ? "flagged" : ""}>
                      <td><input value={r.nome ?? ""} onChange={(e) => setRow(group, i, "nome", e.target.value)} /></td>
                      <td><input value={r.nome_it ?? ""} onChange={(e) => setRow(group, i, "nome_it", e.target.value)} /></td>
                      {extra && <td style={{ width: 80 }}><input value={r[extra[0]] ?? ""} onChange={(e) => setRow(group, i, extra[0], e.target.value)} /></td>}
                      {group === "tabelle" && (
                        <>
                          <td style={{ width: 120 }}>
                            <input key={`d${i}-${durationText(r.durata)}`} defaultValue={durationText(r.durata)} placeholder="1d10 round"
                              onBlur={(e) => setRow(group, i, "durata", parseDuration(e.target.value))} />
                          </td>
                          <td style={{ minWidth: 260 }}>
                            <textarea key={`r${i}-${rowsText(r.righe)}`} rows={3} defaultValue={rowsText(r.righe)} placeholder={"1: cosa succede\n2-3: …"}
                              onBlur={(e) => setRow(group, i, "righe", parseRows(e.target.value))} />
                          </td>
                        </>
                      )}
                      <td><input value={r.uso ?? ""} onChange={(e) => setRow(group, i, "uso", e.target.value)} /></td>
                      <td><button className="danger-text" onClick={() => delRow(group, i)} title="Togli">×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button onClick={() => addRow(group)}>+ Aggiungi</button>
            </details>
          ))}
          <div className="card-actions">
            <button onClick={save} disabled={!edit}>Salva le modifiche</button>
            {edit && <button onClick={() => setEdit(null)}>Annulla</button>}
            <button className="primary" onClick={approve} disabled={!!edit || cat.approved_at}>Approva</button>
            <small className="muted">Ogni modifica toglie l'approvazione.</small>
          </div>
          {cat.block && (
            <details className="sub-card">
              <summary>Cosa legge il Master (~{cat.block.tokens} token su {cat.block.budget})</summary>
              <div className="prose small-prose">{cat.block.text}</div>
            </details>
          )}
        </>
      )}
    </section>
  );
}

// A table's duration, rolled with it ("1d10 round"), and what each result means ("2-3: testo").
const durationText = (d) => (d ? `${d.dadi}${d.unita ? ` ${d.unita}` : ""}` : "");
function parseDuration(text) {
  const m = /^\s*(\S+)\s*(.*)$/.exec(text);
  return m && m[1] ? { dadi: m[1], unita: m[2].trim() } : null;
}
const rowsText = (rows) => (rows ?? []).map((r) => `${r.da === r.a ? r.da : `${r.da}-${r.a}`}: ${r.testo}`).join("\n");
function parseRows(text) {
  const rows = text.split("\n").map((line) => /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*[:.)]\s*(.*)$/.exec(line)).filter(Boolean)
    .map((m) => ({ da: Number(m[1]), a: Number(m[2] ?? m[1]), testo: m[3] }));
  return rows.length ? rows : null;
}
