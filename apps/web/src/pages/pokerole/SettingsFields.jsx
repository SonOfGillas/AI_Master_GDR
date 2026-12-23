import { RANKS, rankLabel } from "./settings.js";

/** The choices made once, when a Pokérole game is created. */
export default function SettingsFields({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <fieldset className="pk-settings">
      <legend>Regole di questo gioco</legend>
      <label>
        <span>Regione</span>
        <input value={value.region} onChange={(e) => set({ region: e.target.value })} placeholder="Una esistente o inventata (facoltativo)" maxLength={60} />
      </label>
      <label>
        <span>Rango di partenza degli allenatori</span>
        <select value={value.starting_rank} onChange={(e) => set({ starting_rank: e.target.value })}>
          {RANKS.map((r) => <option key={r} value={r}>{rankLabel(r)}</option>)}
        </select>
      </label>
      <label>
        <span>Difesa Speciale basata su</span>
        <select value={value.special_defense} onChange={(e) => set({ special_defense: e.target.value })}>
          <option value="percezione">Percezione</option>
          <option value="vitalita">Vitalità</option>
        </select>
        <small>{value.special_defense === "vitalita" ? "Più semplice, con Pokémon più resistenti." : "Più strategia: i Pokémon sono più diversi tra loro, e un po' più fragili."}</small>
      </label>
      <label className="check">
        <input type="checkbox" checked={value.lethal} onChange={(e) => set({ lethal: e.target.checked })} />
        <span>Danno letale: persone e Pokémon possono morire</span>
      </label>
    </fieldset>
  );
}
