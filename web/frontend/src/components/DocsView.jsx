import { useState } from "react";

const CATEGORIES = [
  ["rules", "Regolamento"],
  ["scenario", "Scenario"],
  ["characters", "Personaggi"],
  ["other", "Altro"],
];

export default function DocsView({ campaignId, docs, onUpload, onUpdate, onDelete, onError }) {
  const [file, setFile] = useState(null);
  const [category, setCategory] = useState("rules");
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    try {
      await onUpload(file, category);
      setFile(null);
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Documenti della campagna</h2>
          <p>Regolamento, scenario e schede personaggio vengono inclusi nel contesto del master.</p>
        </div>
      </div>

      <div className="upload-box">
        <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Categoria documento">
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button className="primary" onClick={upload} disabled={!file || busy}>
          {busy ? "Estrazione…" : "Carica PDF"}
        </button>
      </div>

      <div className="cards">
        {docs.map((doc) => (
          <div className={`card ${doc.active ? "" : "disabled"}`} key={doc.id}>
            <div className="card-title">
              <strong>{doc.filename}</strong>
              <span className="tag">{CATEGORIES.find((c) => c[0] === doc.category)?.[1] || "Altro"}</span>
            </div>
            <div className="card-meta">{doc.chars.toLocaleString("it-IT")} caratteri · {new Date(doc.created_at).toLocaleDateString("it-IT")}</div>
            <div className="card-actions">
              <label className="check">
                <input
                  type="checkbox"
                  checked={doc.active}
                  onChange={(e) => onUpdate(doc.id, { active: e.target.checked })}
                />
                Nel contesto
              </label>
              <select
                value={doc.category}
                onChange={(e) => onUpdate(doc.id, { category: e.target.value })}
                aria-label="Categoria"
              >
                {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <a href={`/api/campaigns/${campaignId}/docs/${doc.id}/file`} target="_blank" rel="noreferrer">Apri PDF</a>
              <button className="danger-text" onClick={() => onDelete(doc.id)}>Rimuovi</button>
            </div>
          </div>
        ))}
        {docs.length === 0 && <div className="empty-state small"><p>Nessun PDF caricato.</p></div>}
      </div>
    </div>
  );
}
