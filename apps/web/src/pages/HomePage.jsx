import { useState } from "react";

import { api } from "../api.js";
import { byGame, GAMES, TUTORIAL } from "../games.js";
import { go } from "../router.js";
import { DEFAULT_SETTINGS } from "./pokerole/settings.js";
import SettingsFields from "./pokerole/SettingsFields.jsx";

export default function HomePage({ isAdmin, refresh, fail, campaigns }) {
  const [title, setTitle] = useState("");
  const [matchTitle, setMatchTitle] = useState("");
  const [game, setGame] = useState(GAMES[0].id);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const { campaign } = await api.createCampaign(title.trim(), matchTitle.trim(), game, game === "pokerole3" ? settings : undefined);
      setTitle("");
      setMatchTitle("");
      setSettings(DEFAULT_SETTINGS);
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

      <a className="card card-btn tutorial-card" href={TUTORIAL}>
        <div className="card-title"><strong>Impara a giocare a Pokérole</strong></div>
        <div className="card-meta">14 lezioni con dadi, quiz e una lotta di prova. Per tutti, anche senza invito.</div>
      </a>

      {isAdmin && (
        <form className="extension-form" onSubmit={create}>
          <strong>Nuovo gioco</strong>
          <div className="game-choice" role="radiogroup" aria-label="Quale gioco">
            {GAMES.map((g) => (
              <label key={g.id} className={`card game-option ${game === g.id ? "chosen" : ""}`}>
                <input type="radio" name="game" value={g.id} checked={game === g.id} onChange={() => setGame(g.id)} />
                <span>
                  <strong>{g.name}</strong>
                  <small>{g.hint}</small>
                </span>
              </label>
            ))}
          </div>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titolo del gioco (per esempio il nome del vostro gruppo)" aria-label="Titolo del gioco" maxLength={120} />
          <input value={matchTitle} onChange={(e) => setMatchTitle(e.target.value)} placeholder="Titolo della prima partita (facoltativo)" aria-label="Titolo della prima partita" maxLength={120} />
          {game === "pokerole3" && <SettingsFields value={settings} onChange={setSettings} />}
          <div className="form-row">
            <button className="primary" type="submit" disabled={busy || !title.trim()}>
              {busy ? "Creazione…" : "Crea gioco"}
            </button>
          </div>
        </form>
      )}

      {byGame(campaigns).map((g) => (
        <section key={g.id} className="game-section">
          <h3>{g.name}</h3>
          <div className="cards">
            {g.campaigns.map((c) => (
              <button key={c.id} className="card card-btn" onClick={() => go(`/campaign/${c.id}`)}>
                <div className="card-title"><strong>{c.title}</strong></div>
                <div className="card-meta">Creato il {new Date(c.created_at).toLocaleDateString("it-IT")}</div>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
