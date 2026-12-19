import { useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";

export default function HomePage({ isAdmin, refresh, fail, campaigns }) {
  const [title, setTitle] = useState("");
  const [matchTitle, setMatchTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const { campaign } = await api.createCampaign(title.trim(), matchTitle.trim());
      setTitle("");
      setMatchTitle("");
      await refresh();
      go(`/campaign/${campaign.id}`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Benvenuto</h2>
          <p>
            {isAdmin
              ? "Crea un gioco, poi genera un link d'invito da mandare agli amici."
              : campaigns.length
                ? "Scegli un gioco dalla barra laterale."
                : "Per entrare in un gioco ti serve il link d'invito del Master."}
          </p>
        </div>
      </div>

      {isAdmin && (
        <form className="extension-form" onSubmit={create}>
          <strong>Nuovo gioco</strong>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titolo del gioco (es. Call of Cthulhu)" aria-label="Titolo del gioco" maxLength={120} />
          <input value={matchTitle} onChange={(e) => setMatchTitle(e.target.value)} placeholder="Titolo della prima partita (facoltativo)" aria-label="Titolo della prima partita" maxLength={120} />
          <div className="form-row">
            <button className="primary" type="submit" disabled={busy || !title.trim()}>
              {busy ? "Creazione…" : "Crea gioco"}
            </button>
          </div>
        </form>
      )}

      {campaigns.length > 0 && (
        <div className="cards">
          {campaigns.map((c) => (
            <button key={c.id} className="card card-btn" onClick={() => go(`/campaign/${c.id}`)}>
              <div className="card-title"><strong>{c.title}</strong></div>
              <div className="card-meta">Creato il {new Date(c.created_at).toLocaleDateString("it-IT")}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
