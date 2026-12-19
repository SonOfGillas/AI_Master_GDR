import { useState } from "react";

const SCOPES = [
  ["narrative", "In gioco"],
  ["oog", "Fuori gioco"],
  ["all", "Sempre"],
];

export default function ExtensionsView({ extensions, onCreate, onUpdate, onDelete, onError }) {
  const [name, setName] = useState("");
  const [rule, setRule] = useState("");
  const [scope, setScope] = useState("narrative");

  const add = async (event) => {
    event.preventDefault();
    if (!name.trim() || !rule.trim()) return;
    try {
      await onCreate({ name: name.trim(), rule: rule.trim(), scope });
      setName("");
      setRule("");
    } catch (error) {
      onError(error.message);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Estensioni del master</h2>
          <p>Ogni istruzione data in modalità Tuning diventa una voce persistenti e riutilizzabile in tutte le chat della campagna.</p>
        </div>
      </div>

      <form className="extension-form" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome estensione" aria-label="Nome estensione" />
        <textarea value={rule} onChange={(e) => setRule(e.target.value)} placeholder="Istruzione operativa per il master" rows={2} aria-label="Istruzione" />
        <div className="form-row">
          <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Ambito">
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button className="primary" type="submit">Aggiungi manualmente</button>
        </div>
      </form>

      <div className="cards">
        {extensions.map((extension) => (
          <div className={`card ${extension.enabled ? "" : "disabled"}`} key={extension.id}>
            <div className="card-title">
              <strong>{extension.name}</strong>
              <span className="tag">{extension.source === "tuning" ? "da tuning" : "manuale"}</span>
            </div>
            <p className="rule-text">{extension.rule}</p>
            <div className="card-actions">
              <label className="check">
                <input
                  type="checkbox"
                  checked={extension.enabled}
                  onChange={(e) => onUpdate(extension.id, { enabled: e.target.checked })}
                />
                Attiva
              </label>
              <select
                value={extension.scope}
                onChange={(e) => onUpdate(extension.id, { scope: e.target.value })}
                aria-label="Ambito estensione"
              >
                {SCOPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <button className="danger-text" onClick={() => onDelete(extension.id)}>Rimuovi</button>
            </div>
          </div>
        ))}
        {extensions.length === 0 && (
          <div className="empty-state small">
            <p>Nessuna estensione. Scrivi in modalità Tuning nella chat per crearne una.</p>
          </div>
        )}
      </div>
    </div>
  );
}
