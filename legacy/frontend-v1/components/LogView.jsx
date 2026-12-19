import { useEffect, useState } from "react";

export default function LogView({ content, onSave, onError }) {
  const [draft, setDraft] = useState(content || "");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(content || "");
  }, [content]);

  const save = async () => {
    try {
      await onSave(draft);
      setSaved(true);
    } catch (error) {
      onError(error.message);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Story log</h2>
          <p>Memoria canonica della campagna. Viene aggiornato automaticamente dopo ogni scena in modalità Narrativa; puoi modificarlo a mano.</p>
        </div>
        <div className="head-actions">
          {saved && <span className="tag ok">Salvato</span>}
          <button className="primary" onClick={save}>Salva</button>
        </div>
      </div>
      <textarea
        className="log-editor"
        value={draft}
        onChange={(e) => { setDraft(e.target.value); setSaved(false); }}
        spellCheck={false}
        aria-label="Story log markdown"
      />
    </div>
  );
}
