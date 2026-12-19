import { useCallback, useEffect, useState } from "react";

import { api } from "../api.js";
import { absoluteLink, go } from "../router.js";

export default function CampaignPage({ campaignId, isAdmin, fail }) {
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [newLink, setNewLink] = useState(null);
  const [matchTitle, setMatchTitle] = useState("");
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getCampaign(campaignId));
      setLoadError(null);
      if (isAdmin) setInvites((await api.listInvites(campaignId)).invites);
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

  const createMatch = async (e) => {
    e.preventDefault();
    if (!matchTitle.trim()) return;
    try {
      await api.createMatch(campaignId, matchTitle.trim());
      setMatchTitle("");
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
          <p>Partite di questo gioco. Ogni partita ha la sua storia e i suoi posti.</p>
        </div>
        {isAdmin && (
          <div className="head-actions">
            <button className="primary" onClick={() => go(`/content/${campaignId}`)}>Manuali e scenari</button>
          </div>
        )}
      </div>

      <div className="cards">
        {data.matches.map((m) => (
          <button key={m.id} className="card card-btn" onClick={() => go(`/match/${m.id}`)}>
            <div className="card-title"><strong>{m.title}</strong></div>
            <div className="card-meta">Creata il {new Date(m.created_at).toLocaleDateString("it-IT")}</div>
          </button>
        ))}
        {data.matches.length === 0 && <div className="empty-state small"><p>Nessuna partita.</p></div>}
      </div>

      {isAdmin && (
        <>
          <form className="upload-box" onSubmit={createMatch}>
            <input className="grow-input" value={matchTitle} onChange={(e) => setMatchTitle(e.target.value)} placeholder="Titolo nuova partita" aria-label="Titolo nuova partita" maxLength={120} />
            <button className="primary" type="submit" disabled={!matchTitle.trim()}>Nuova partita</button>
          </form>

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
    </div>
  );
}
