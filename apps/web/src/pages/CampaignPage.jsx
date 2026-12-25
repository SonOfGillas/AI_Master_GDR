import { useCallback, useEffect, useState } from "react";

import { api } from "../api.js";
import { gameName, gameOf } from "../games.js";
import { absoluteLink, go } from "../router.js";

export default function CampaignPage({ campaignId, isAdmin, fail }) {
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [newLink, setNewLink] = useState(null);
  const [matchTitle, setMatchTitle] = useState("");
  const [matchScenario, setMatchScenario] = useState("");
  const [scenarios, setScenarios] = useState([]);
  const [deleting, setDeleting] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getCampaign(campaignId));
      setLoadError(null);
      if (isAdmin) {
        setInvites((await api.listInvites(campaignId)).invites);
        setScenarios((await api.content(campaignId).scenarios()).scenarios.filter((x) => !x.archived));
      }
    } catch (err) {
      setLoadError(err.message);
    }
  }, [campaignId, isAdmin]);

  useEffect(() => {
    setData(null);
    setNewLink(null);
    load();
  }, [load]);

  if (loadError) return <div className="empty-state"><h2>Gioco non disponibile</h2><p>{loadError}</p></div>;
  if (!data) return <div className="empty-state"><p>Caricamento…</p></div>;

  // Investigators, scenarios and rulebooks are Cthulhu's; Pokérole gets its own pages (docs/PIANO_POKEROLE.md).
  const cthulhu = gameOf(data.campaign) === "coc7";

  const createMatch = async (e) => {
    e.preventDefault();
    if (!matchTitle.trim() || (cthulhu && !matchScenario)) return;
    try {
      await api.createMatch(campaignId, matchTitle.trim(), matchScenario);
      setMatchTitle("");
      setMatchScenario("");
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const createInvite = async () => {
    try {
      const res = await api.createInvite(campaignId);
      setNewLink(absoluteLink(res.join_path));
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const revoke = async (id) => {
    try {
      await api.revokeInvite(campaignId, id);
      await load();
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>{data.campaign.title}</h2>
          <p>{!cthulhu && <>{gameName(gameOf(data.campaign))}. </>}Partite di questo gioco. Ogni partita ha la sua storia e i suoi posti.</p>
        </div>
        {cthulhu && <div className="head-actions">
          <button onClick={() => go(`/create/${campaignId}`)}>Crea un personaggio</button>
          {isAdmin && <button className="primary" onClick={() => go(`/content/${campaignId}`)}>Manuali e scenari</button>}
        </div>}
        {!cthulhu && isAdmin && <div className="head-actions">
          <><button className="primary" onClick={() => go(`/avventure/${campaignId}`)}>Avventure e personaggi</button><button onClick={() => go(`/pokedex/${campaignId}`)}>Dati di gioco</button></>
        </div>}
      </div>

      <div className="cards">
        {data.matches.map((m) => (
          <div key={m.id} className="card match-card">
            <button className="card-btn plain" onClick={() => go(`/match/${m.id}`)}>
              <div className="card-title"><strong>{m.title}</strong></div>
              <div className="card-meta">
                {!cthulhu ? null : m.scenario ? <>Scenario: <strong>{m.scenario.title}</strong></> : <span className="danger-text">Nessuno scenario</span>}
                {cthulhu ? " · creata il" : "Creata il"} {new Date(m.created_at).toLocaleDateString("it-IT")}
              </div>
            </button>
            {isAdmin && <button className="danger-text" onClick={() => setDeleting(m)}>Elimina</button>}
          </div>
        ))}
        {data.matches.length === 0 && <div className="empty-state small"><p>Nessuna partita.</p></div>}
      </div>

      {isAdmin && (
        <>
          <form className="upload-box" onSubmit={createMatch}>
            {cthulhu && (
              <select value={matchScenario} onChange={(e) => setMatchScenario(e.target.value)} aria-label="Scenario" required>
                <option value="">Scenario…</option>
                {scenarios.map((sc) => <option key={sc.id} value={sc.id}>{sc.title}</option>)}
              </select>
            )}
            <input className="grow-input" value={matchTitle} onChange={(e) => setMatchTitle(e.target.value)} placeholder="Titolo della partita (per esempio il gruppo o la serata)" aria-label="Titolo nuova partita" maxLength={120} />
            <button className="primary" type="submit" disabled={!matchTitle.trim() || (cthulhu && !matchScenario)}>Nuova partita</button>
          </form>
          {cthulhu && scenarios.length === 0 && <p className="muted">Carica prima uno scenario in «Manuali e scenari»: ogni partita ne gioca uno.</p>}

          <div className="extension-form">
            <div className="card-title">
              <strong>Inviti</strong>
              <button className="primary" onClick={createInvite}>Crea link d'invito</button>
            </div>
            {newLink && (
              <div className="invite-link">
                <p>Manda questo link agli amici. <strong>Lo vedi solo ora</strong>: il server conserva solo un'impronta.</p>
                <div className="form-row">
                  <input readOnly value={newLink} onFocus={(e) => e.target.select()} aria-label="Link d'invito" />
                  <button className="primary" onClick={() => navigator.clipboard?.writeText(newLink)}>Copia</button>
                </div>
              </div>
            )}
            {invites.map((inv) => (
              <div key={inv.id} className="invite-row">
                <span>Invito del {new Date(inv.created_at).toLocaleString("it-IT")}</span>
                {inv.revoked_at ? (
                  <span className="tag">revocato</span>
                ) : (
                  <button className="danger-text" onClick={() => revoke(inv.id)}>Revoca</button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {deleting && <DeleteMatch match={deleting} onClose={() => setDeleting(null)} onDone={async () => { setDeleting(null); await load(); }} fail={fail} />}
    </div>
  );
}

/** Deleting a match cannot be undone: the admin key is typed again and checked by the server. */
function DeleteMatch({ match, onClose, onDone, fail }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.deleteMatch(match.id, key);
      await onDone();
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={submit}>
        <div className="card-title">
          <h2>Elimina «{match.title}»</h2>
          <button type="button" onClick={onClose}>Chiudi</button>
        </div>
        <p>
          Cancella per sempre messaggi, tiri, posti, memoria e piano del Master di questa partita.
          <strong> Non si può annullare.</strong> I personaggi e lo scenario restano nel gioco.
        </p>
        <label className="field-row">
          <span>Chiave admin, per conferma</span>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} autoFocus />
        </label>
        <div className="row-actions">
          <button className="danger" disabled={!key || busy}>Elimina la partita</button>
        </div>
      </form>
    </div>
  );
}
