import { go } from "../../router.js";
import SettingsSummary from "./SettingsSummary.jsx";

/** A Pokérole match, until its own table exists: it says what is there and what is not. */
export default function PokeroleMatch({ info }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <button className="link-btn" onClick={() => go(`/campaign/${info.campaign.campaign_id}`)}>← {info.campaign.title}</button>
          <h2>{info.match.title}</h2>
          <SettingsSummary settings={info.campaign.game_settings} />
        </div>
      </div>
      <div className="empty-state">
        <h2>Pokérole è in costruzione</h2>
        <p>Questa partita esiste già, ma non si può ancora giocare. Allenatori, squadra e lotte arriveranno qui.</p>
      </div>
    </div>
  );
}
