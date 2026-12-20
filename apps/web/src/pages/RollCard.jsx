import { useState } from "react";

import { api } from "../api.js";

// A roll in the transcript. A failed d100 check waits for its player (rulebook pp. 84–86, 99):
// accept it, spend Luck to reach a level, or push it with what the character does. A pushed roll
// cannot take Luck, and if it fails the Master has free rein.

const LEVEL = {
  critical: { text: "Successo critico", tone: "crit" },
  extreme: { text: "Successo estremo", tone: "great" },
  hard: { text: "Successo difficile", tone: "good" },
  regular: { text: "Successo normale", tone: "ok" },
  failure: { text: "Fallimento", tone: "bad" },
  fumble: { text: "Fallimento disastroso", tone: "awful" },
};
const LEVEL_SHORT = { regular: "normale", hard: "difficile", extreme: "estremo" };
const DIFFICULTY = { regular: null, hard: "prova difficile", extreme: "prova estrema" };

export default function RollCard({ message, color, mine, luck, matchId, onDecided, fail }) {
  const r = message.roll;
  // A table, or a roll whose note names one ("1d10 # Attacco di follia (Tabella VII)"): what came out.
  if (r.kind === "table" || r.meaning) {
    const madness = /follia|madness|insan/i.test(`${r.label} ${message.content}`);
    return (
      <div className={`roll-card table ${madness ? "madness" : ""}`} style={{ borderLeftColor: color }}>
        <div className="roll-head">
          <strong style={{ color }}>{message.content.match(/^Tiro di ([^:,]+)/)?.[1] ?? "Tiro"}</strong>
          <span className="roll-label">{r.label}</span>
        </div>
        <div className="roll-main">
          <div className="roll-number"><span>{r.total}</span></div>
          <div className="roll-detail">
            {r.meaning ? <div className="roll-meaning">{r.meaning}</div> : <small className="roll-faces">{r.resolved}</small>}
            {r.duration && <div className="roll-duration">Durata: <strong>{r.duration.total} {r.duration.unit}</strong> <small>({r.duration.resolved})</small></div>}
          </div>
        </div>
      </div>
    );
  }
  if (r.kind === "dice" || r.target == null) {
    return (
      <div className="roll-card dice" style={{ borderLeftColor: color }}>
        <div className="roll-head">
          <strong style={{ color }}>{message.content.match(/^Tiro di ([^:,]+)/)?.[1] ?? "Tiro"}</strong>
          <span className="roll-label">{r.label}</span>
        </div>
        <div className="roll-dice-line">
          <span className="roll-expr">{r.resolved}</span>
          <span className="roll-total">{r.total}</span>
        </div>
      </div>
    );
  }
  const shown = r.luck_spent ? r.total - r.luck_spent : r.total;
  const rolled = LEVEL[r.level] ?? LEVEL.failure;
  // A success below the difficulty asked is still a failed check (a 41 on an extreme check).
  const short = r.outcome === "failure" && !["failure", "fumble"].includes(r.level);
  const level = short ? { text: `Fallita: ${rolled.text.toLowerCase()}, serviva ${r.difficulty === "extreme" ? "un successo estremo" : "un successo difficile"}`, tone: "bad" } : rolled;
  const who = message.content.match(/^(?:Tiro forzato di|Tiro di) ([^,:]+)/)?.[1] ?? "";
  return (
    <div className={`roll-card d100 tone-${level.tone}${r.status === "pushed" ? " superseded" : ""}`} style={{ borderLeftColor: color }}>
      <div className="roll-head">
        <strong style={{ color }}>{who}</strong>
        <span className="roll-label">
          {r.pushed_from ? "Tiro forzato · " : ""}
          {r.label} {r.target}
          {DIFFICULTY[r.difficulty] ? ` · ${DIFFICULTY[r.difficulty]}` : ""}
          {r.net > 0 ? ` · ${r.net} dado bonus` : r.net < 0 ? ` · ${-r.net} dado penalità` : ""}
        </span>
      </div>
      {r.pushed_from && r.push_reason && <p className="roll-reason">«{r.push_reason}»</p>}
      <div className="roll-main">
        <div className="roll-number">
          {r.luck_spent ? <><s>{r.total}</s><span>{shown}</span></> : <span>{r.total}</span>}
        </div>
        <div className="roll-detail">
          <div className={`roll-level tone-${level.tone}`}>{level.text}</div>
          <Thresholds target={r.target} value={shown} />
          <small className="roll-faces">
            decine {r.tens?.map((t) => String(t * 10).padStart(2, "0")).join(" · ")} · unità {r.units}
            {r.luck_spent ? ` · ${r.luck_spent} punti Fortuna spesi` : ""}
          </small>
        </div>
      </div>
      {r.pushed_from && r.outcome === "failure" && (
        <div className="push-warning"><strong>Tiro forzato fallito</strong><p>Il Master decide la conseguenza.</p></div>
      )}
      <Choices r={r} who={who} mine={mine} luck={luck} matchId={matchId} onDecided={onDecided} fail={fail} />
      {r.status === "pushed" && <p className="roll-note">Forzato: vale il tiro qui sotto.</p>}
    </div>
  );
}

/** Where the roll fell among the extreme, hard and regular thresholds. */
function Thresholds({ target, value }) {
  const pct = (v) => `${Math.min(100, Math.max(1, v))}%`;
  const ext = Math.floor(target / 5);
  const hard = Math.floor(target / 2);
  return (
    <div className="thresholds" aria-hidden="true">
      <div className="band ext" style={{ width: pct(ext) }} />
      <div className="band hard" style={{ left: pct(ext), width: `${Math.max(0, hard - ext)}%` }} />
      <div className="band reg" style={{ left: pct(hard), width: `${Math.max(0, Math.min(100, target) - hard)}%` }} />
      <div className="marker" style={{ left: pct(value) }} />
      <div className="tick-labels">
        <span style={{ left: pct(ext) }}>{ext}</span>
        <span style={{ left: pct(hard) }}>{hard}</span>
        <span style={{ left: pct(target) }}>{target}</span>
      </div>
    </div>
  );
}

function Choices({ r, who, mine, luck, matchId, onDecided, fail }) {
  const [pushing, setPushing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!r.choices) return null;
  if (!mine) {
    return <p className="roll-wait">{r.status === "push_requested" ? `${who} sta per forzare il tiro: «${r.push_reason}»` : `In attesa della scelta di ${who}…`}</p>;
  }
  const decide = async (body) => {
    setBusy(true);
    try {
      onDecided(await api.decideRoll(matchId, r.id, body));
      setPushing(false);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  if (r.status === "push_requested") {
    return (
      <div className="roll-choices push-confirm">
        <p className="roll-reason">«{r.push_reason}»</p>
        <div className="push-warning">
          <strong>Attenzione</strong>
          <p>{r.push_warning}</p>
        </div>
        <div className="roll-buttons">
          <button className="primary" disabled={busy} onClick={() => decide({ choice: "push_confirm" })}>Ritira il dado</button>
          <button disabled={busy} onClick={() => decide({ choice: "push_cancel" })}>Ci ripenso</button>
        </div>
      </div>
    );
  }

  return (
    <div className="roll-choices">
      <div className="roll-buttons">
        <button className="primary" disabled={busy} onClick={() => decide({ choice: "accept" })}>Accetta</button>
        {r.choices.luck.map((o) => {
          const short = luck != null && luck < o.cost;
          return (
            <button key={o.level} className="luck" disabled={busy || short} title={short ? `Hai ${luck} punti Fortuna` : undefined}
              onClick={() => decide({ choice: "luck", level: o.level })}>
              {o.cost} Fortuna → {LEVEL_SHORT[o.level]}
            </button>
          );
        })}
        {r.choices.can_push && !pushing && <button className="push" disabled={busy} onClick={() => setPushing(true)}>Forza il tiro</button>}
      </div>
      {luck != null && r.choices.luck.length > 0 && <small className="roll-luck-left">Fortuna disponibile: {luck}</small>}
      {pushing && (
        <form className="push-form" onSubmit={(e) => { e.preventDefault(); decide({ choice: "push", reason }); }}>
          <label htmlFor={`push-${r.id}`}>Cosa fa {who} per forzare la situazione?</label>
          <textarea id={`push-${r.id}`} rows={2} maxLength={300} value={reason} autoFocus
            placeholder="Es.: mi butto contro la porta senza badare alle schegge" onChange={(e) => setReason(e.target.value)} />
          <div className="roll-buttons">
            <button className="primary" disabled={busy || reason.trim().length < 3}>Avanti</button>
            <button type="button" onClick={() => setPushing(false)}>Annulla</button>
          </div>
        </form>
      )}
    </div>
  );
}
