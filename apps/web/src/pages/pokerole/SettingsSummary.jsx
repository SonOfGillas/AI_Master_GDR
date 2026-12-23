import { rankLabel } from "./settings.js";

export default function SettingsSummary({ settings: s }) {
  if (!s) return null;
  return (
    <div className="match-where">
      {s.region && <span>Regione: <strong>{s.region}</strong></span>}
      <span>Rango di partenza: <strong>{rankLabel(s.starting_rank)}</strong></span>
      <span>Difesa Speciale: <strong>{s.special_defense === "vitalita" ? "Vitalità" : "Percezione"}</strong></span>
      <span>Danno letale: <strong>{s.lethal ? "sì" : "no"}</strong></span>
    </div>
  );
}
