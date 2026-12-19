import { useEffect, useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";

export default function MatchPage({ matchId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setData(null);
    api.getMatch(matchId).then(setData).catch((err) => setError(err.message));
  }, [matchId]);

  if (error) return <div className="empty-state"><h2>Partita non disponibile</h2><p>{error}</p></div>;
  if (!data) return <div className="empty-state"><p>Caricamento…</p></div>;

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <button className="link-btn" onClick={() => go(`/campaign/${data.campaign.campaign_id}`)}>← {data.campaign.title}</button>
          <h2>{data.match.title}</h2>
          <p>Scenario: {data.match.scenario_id || "non ancora scelto"}</p>
        </div>
      </div>
      <div className="empty-state small">
        <p>La chat di gioco arriva nelle prossime fasi: personaggi e posti (Fase 3), turni e memoria (Fase 4).</p>
      </div>
    </div>
  );
}
