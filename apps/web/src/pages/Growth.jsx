import { useState } from "react";

// What a scenario teaches (Call of Cthulhu, rulebook p. 94; Riccardo, 02/01/2027): only when it is over. The admin says
// so, then each player rolls once for every skill used with success.

/** The scenario is over: my skills with a tick, and the roll. */
export function SkillGrowth({ growth, onRoll }) {
  const [busy, setBusy] = useState(false);
  if (!growth?.open) return null;
  const roll = () => { setBusy(true); Promise.resolve(onRoll()).finally(() => setBusy(false)); };
  return (
    <section className="long-ask growth-ask" aria-label="Crescita delle abilità">
      <p>📈 <strong>Scenario concluso: che cosa hai imparato?</strong></p>
      {growth.ticks.length > 0 ? (
        <>
          <p>Hai usato con successo queste abilità. Per ognuna si tira 1d100: se supera il valore, o va oltre 95, guadagna 1d10 punti. La scheda resta cambiata anche per le prossime avventure.</p>
          <p className="growth-skills">{growth.ticks.map((t) => <span key={t.name} className="tag">{t.name} <strong>{t.value}</strong></span>)}</p>
          <div className="row-actions"><button type="button" className="primary" disabled={busy} onClick={roll}>Tira la crescita</button></div>
        </>
      ) : <p>In questo scenario nessuna abilità è riuscita in un tiro che insegna qualcosa: questa volta non si tira.</p>}
    </section>
  );
}

/** In the chat: one line for each skill, the ones that have grown first. */
export function GrowthCard({ event: e, text }) {
  const skills = [...e.skills].sort((a, b) => (b.to > b.from) - (a.to > a.from));
  return (
    <div className="combat-event growth" title={text}>
      <span className="ce-icon">📈</span>
      <div className="ce-main">
        <span><strong>{e.who}</strong> · Crescita delle abilità</span>
        <ul className="growth-list">
          {skills.map((s) => (
            <li key={s.name} className={s.to > s.from ? "up" : ""}>
              <span>{s.name}</span>
              <span>{s.to > s.from ? <>{s.from} → <strong>{s.to}</strong> (+{s.to - s.from})</> : <>resta {s.from}</>} <small className="muted">1d100: {s.roll}</small></span>
            </li>
          ))}
        </ul>
        {e.sanity > 0 && <small>Un&apos;abilità è arrivata a 90: <strong>+{e.sanity} Sanità</strong></small>}
      </div>
    </div>
  );
}

/** Admin: says that the scenario is over, or that it was not. `looksOver`: every chapter of the Master's plan is done. */
export function ScenarioEnd({ over, looksOver, disabled, onSet }) {
  const [busy, setBusy] = useState(false);
  const set = (next) => {
    if (next && !window.confirm("Lo scenario è davvero concluso? I giocatori potranno tirare la crescita delle abilità, una volta sola.")) return;
    setBusy(true);
    Promise.resolve(onSet(next)).finally(() => setBusy(false));
  };
  return (
    <section className="admin-state">
      <h3 className="review-title">Admin: fine dello scenario</h3>
      <p className="muted">{over ? "Lo scenario è concluso: ogni giocatore può tirare la crescita delle abilità. Finché nessuno ha tirato puoi tornare indietro." : looksOver ? "Tutti i capitoli del piano del Master sono finiti: se la storia è arrivata alla fine, concludi lo scenario." : "Le abilità crescono solo quando lo scenario è finito. Concludilo dopo il finale."}</p>
      <div className="row-actions">
        {over ? <button type="button" disabled={busy || disabled} onClick={() => set(false)}>Non è ancora concluso</button>
          : <button type="button" className={looksOver ? "primary" : ""} disabled={busy || disabled} onClick={() => set(true)}>Concludi lo scenario</button>}
      </div>
    </section>
  );
}
