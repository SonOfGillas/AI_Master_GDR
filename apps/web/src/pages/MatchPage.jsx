import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";
import { suggest } from "../rollSuggest.js";
import { BaseSkills } from "./CharactersTab.jsx";
import RollCard from "./RollCard.jsx";

// Phase 3: seats (7.6), messages and /roll, the own sheet. The Master's replies arrive in Phase 4;
// until the WebSocket of Phase 6 the transcript is polled every 5 seconds.

const NAME_KEY = "aimaster.display_name";

export default function MatchPage({ matchId, isAdmin, fail }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [seats, setSeats] = useState(null);
  const [spectator, setSpectator] = useState(false);
  const [picking, setPicking] = useState(false);
  const [messages, setMessages] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [pane, setPane] = useState("chat"); // phone only: chat, or sheet and seats
  const lastId = useRef(0);
  const rollsRev = useRef(0);

  /** New messages are appended; a roll whose choice changed replaces the one on its message. */
  const merge = useCallback((msgs = [], rolls = []) => {
    if (msgs.length) lastId.current = Math.max(lastId.current, ...msgs.map((m) => m.id));
    setMessages((prev) => {
      const byMsg = new Map(rolls.map((r) => [r.message_id, r]));
      const next = prev.map((m) => (byMsg.has(m.id) ? { ...m, roll: byMsg.get(m.id) } : m));
      return [...next, ...msgs.filter((m) => !next.some((p) => p.id === m.id))];
    });
  }, []);

  useEffect(() => {
    setInfo(null);
    lastId.current = 0;
    rollsRev.current = 0;
    setMessages([]);
    api.getMatch(matchId).then(setInfo).catch((err) => setError(err.message));
  }, [matchId]);

  const loadSeats = useCallback(async () => {
    try {
      setSeats(await api.seats(matchId));
      setSpectator(false);
    } catch (err) {
      // The admin who never joined with an invite watches as a spectator.
      if (isAdmin && err.status === 403) {
        setSeats(await api.seatsAsAdmin(matchId));
        setSpectator(true);
      } else fail(err);
    }
  }, [matchId, isAdmin, fail]);

  const poll = useCallback(async () => {
    try {
      const res = spectator
        ? await api.messagesAsAdmin(matchId, lastId.current, rollsRev.current)
        : await api.messages(matchId, lastId.current, rollsRev.current);
      rollsRev.current = Math.max(rollsRev.current, res.rolls_rev ?? 0);
      merge(res.messages, res.rolls);
    } catch {
      /* next poll retries */
    }
  }, [matchId, spectator, merge]);

  const mine = seats?.my_character_id ?? null;
  const loadSheet = useCallback(async () => {
    if (!mine) return setSheet(null);
    try {
      setSheet(await api.characterView(matchId, mine));
    } catch (err) {
      fail(err);
    }
  }, [matchId, mine, fail]);

  useEffect(() => {
    if (info) loadSeats();
  }, [info, loadSeats]);
  useEffect(() => {
    if (!seats) return;
    poll();
    const t = setInterval(() => {
      poll();
      loadSeats();
    }, 5000);
    return () => clearInterval(t);
  }, [seats === null, poll]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadSheet();
  }, [loadSheet, messages.length]);
  useEffect(() => {
    if (seats && !mine && !spectator) setPicking(true);
  }, [seats, mine, spectator]);

  if (error) return <div className="empty-state"><h2>Partita non disponibile</h2><p>{error}</p></div>;
  if (!info || !seats) return <div className="empty-state"><p>Caricamento…</p></div>;

  const myChar = seats.characters.find((ch) => ch.id === mine);
  const colors = Object.fromEntries(seats.characters.map((ch) => [ch.id, ch.color]));

  return (
    <div className="match-layout" data-pane={pane}>
      <div className="match-tabs" role="tablist">
        <button className={pane === "chat" ? "active" : ""} onClick={() => setPane("chat")}>Chat</button>
        <button className={pane === "side" ? "active" : ""} onClick={() => setPane("side")}>{mine ? "Scheda e tavolo" : "Tavolo"}</button>
      </div>
      <div className="chat-view">
        <div className="panel-head padded">
          <div>
            <button className="link-btn" onClick={() => go(`/campaign/${info.campaign.campaign_id}`)}>← {info.campaign.title}</button>
            <h2>{info.match.title}</h2>
            <p>{spectator ? "Guardi come admin: per giocare entra con un link d'invito." : myChar ? `Giochi ${myChar.name}.` : "Scegli un personaggio per giocare."}</p>
          </div>
          {!spectator && <button onClick={() => setPicking(true)}>{mine ? "Cambia personaggio" : "Scegli il personaggio"}</button>}
        </div>
        <Transcript messages={messages} colors={colors} mine={spectator ? null : mine} matchId={matchId} fail={fail}
          luck={sheet?.luck_key ? sheet.state?.[sheet.luck_key] ?? null : null}
          onDecided={(res) => { merge(res.messages, [res.roll]); loadSheet(); }} />
        <Composer
          matchId={matchId}
          disabledReason={spectator ? "Sei spettatore." : !mine ? "Scegli un personaggio per scrivere." : null}
          onSent={(msgs) => merge(msgs)}
          fail={fail}
          options={sheet?.roll_options}
          modifiers={sheet?.check_modifiers}
        />
      </div>
      <aside className="side-panel">
        <SeatsList seats={seats} isAdmin={isAdmin} matchId={matchId} reload={loadSeats} fail={fail} />
        {sheet && <SheetPanel sheet={sheet} />}
        {isAdmin && <AdminState matchId={matchId} seats={seats} fail={fail} onDone={poll} />}
      </aside>
      {picking && !spectator && (
        <SeatPicker
          matchId={matchId}
          seats={seats}
          onClose={mine ? () => setPicking(false) : null}
          onDone={async (res) => {
            setSeats(res);
            setPicking(false);
            await poll();
          }}
          fail={fail}
        />
      )}
    </div>
  );
}

function Transcript({ messages, colors, mine, luck, matchId, onDecided, fail }) {
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);
  return (
    <div className="messages">
      {messages.length === 0 && <div className="empty-state small"><p>Ancora nessun messaggio. Il Master risponderà dalla Fase 4.</p></div>}
      {messages.map((m) =>
        m.roll ? (
          <RollCard key={m.id} message={m} color={colors[m.character_id] ?? "#6d5bd0"} mine={!!mine && m.roll.character_id === mine}
            luck={luck} matchId={matchId} onDecided={onDecided} fail={fail} />
        ) : m.role === "system" ? (
          <div key={m.id} className="system-line">{m.content}</div>
        ) : (
          <div key={m.id} className={`message ${m.role}`} style={{ borderLeftColor: colors[m.character_id] ?? "#6d5bd0" }}>
            <div className="message-head">
              <strong style={{ color: colors[m.character_id] }}>{m.display_name ?? "Master"}</strong>
              <small>{new Date(m.created_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small>
            </div>
            <div className="message-body">{m.content}</div>
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}

const KIND_LABEL = { abilita: "abilità", caratteristica: "caratteristica", attacco: "attacco", danno: "danno", tabella: "tabella", dadi: "dadi" };

function Composer({ matchId, disabledReason, onSent, fail, options = [], modifiers = [] }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState(null);
  const [active, setActive] = useState(null); // null: the menu's default
  const [closed, setClosed] = useState(false);
  const input = useRef(null);
  const menu = closed || disabledReason ? { items: [], title: null } : suggest(text, options, modifiers, category);
  // Modifiers are optional: after a space nothing is highlighted, so Enter sends the roll.
  const start = menu.defaultIndex ?? 0;
  const current = Math.min(active ?? start, menu.items.length - 1);

  const change = (value) => {
    setText(value);
    setActive(null);
    setClosed(false);
    if (!/^\/(roll|tira)\s/i.test(value)) setCategory(null);
  };
  const pick = (item) => {
    if (item.type === "category") {
      setCategory(item.kind);
      setActive(null);
    } else {
      setText(item.apply(text));
      if (item.type !== "modifier") setCategory(null);
      setActive(null);
    }
    input.current?.focus();
  };
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api.postMessage(matchId, text.trim());
      setText("");
      setCategory(null);
      onSent(res.messages);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (e) => {
    const n = menu.items.length;
    if (n && e.key === "ArrowDown") {
      e.preventDefault();
      setActive(current + 1 >= n ? 0 : current + 1);
    } else if (n && e.key === "ArrowUp") {
      e.preventDefault();
      setActive(current <= 0 ? n - 1 : current - 1);
    } else if (e.key === "Escape") {
      if (category) setCategory(null);
      else setClosed(true);
    } else if (n && e.key === "Tab") {
      e.preventDefault();
      pick(menu.items[Math.max(current, 0)]);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const item = current >= 0 ? menu.items[current] : null;
      if (item && (item.type === "category" || item.apply(text).trim() !== text.trim())) pick(item);
      else send();
    }
  };

  return (
    <div className="composer">
      {(menu.title || menu.items.length > 0) && (
        <div className="roll-menu" role="listbox">
          <div className="roll-menu-head">
            {category && <button className="link-btn" onClick={() => setCategory(null)}>← categorie</button>}
            <span>{menu.title}</span>
            <small className="muted keys-hint">↑↓ per scegliere · Invio o Tab per inserire · Esc per chiudere</small>
          </div>
          {menu.items.length === 0 && <div className="muted roll-empty">Nessun tiro con questo nome. Puoi scrivere anche dei dadi, per esempio 2d6+1.</div>}
          {menu.items.slice(0, 60).map((item, i) => (
            <button
              key={`${item.type}-${item.label}`}
              className={`roll-item ${i === current ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(item)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="roll-name">
                {item.type === "category" ? <strong>{item.label} →</strong> : item.label}
                {item.value !== null && item.value !== undefined && <strong className="roll-value">{item.value}</strong>}
                {item.type === "option" && !category && <span className="tag">{item.base ? "valore base" : KIND_LABEL[item.kind]}</span>}
              </span>
              <small className="muted">{item.detail}</small>
            </button>
          ))}
        </div>
      )}
      <div className="mode-switch">
        <span className="mode-hint">
          {disabledReason ?? "Scrivi cosa fa il tuo personaggio. Per tirare i dadi scrivi / e scegli dal menu."}
        </span>
      </div>
      <div className="input-row">
        <textarea
          ref={input}
          rows={2}
          value={text}
          disabled={!!disabledReason || busy}
          placeholder={disabledReason ?? "Cosa fa il tuo personaggio? (/ per i tiri)"}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button className="primary" onClick={send} disabled={!!disabledReason || busy || !text.trim()}>Invia</button>
      </div>
    </div>
  );
}

function SeatPicker({ matchId, seats, onClose, onDone, fail }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? "");
  const mine = seats.my_character_id;
  const claim = async (ch) => {
    if (!name.trim()) return fail(new Error("Scrivi il tuo nome"));
    if (mine && !window.confirm(`Lasci il tuo personaggio attuale per ${ch.name}?`)) return;
    localStorage.setItem(NAME_KEY, name.trim());
    try {
      onDone(await api.claimSeat(matchId, ch.id, name.trim(), !!mine));
    } catch (err) {
      fail(err);
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="card-title">
          <h2>Scegli il tuo personaggio</h2>
          {onClose && <button onClick={onClose}>Chiudi</button>}
        </div>
        <label className="field-row">
          <span>Il tuo nome</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Come ti vedono gli altri" maxLength={40} />
        </label>
        {seats.characters.length === 0 && <p className="muted">Nessun personaggio disponibile: l'admin deve importarli.</p>}
        <div className="cards">
          {seats.characters.map((ch) => {
            const taken = ch.seat && !ch.seat.mine;
            return (
              <button key={ch.id} className="card card-btn" disabled={!!taken} onClick={() => claim(ch)} style={{ borderLeft: `4px solid ${ch.color}` }}>
                <div className="card-title">
                  <strong>{ch.name}</strong>
                  {ch.seat ? <span className="tag">{ch.seat.mine ? "tuo" : ch.seat.display_name}</span> : <span className="tag ok">libero</span>}
                </div>
                <div className="card-meta">{ch.concept || "—"}{ch.verified ? "" : " · scheda non verificata"}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SeatsList({ seats, isAdmin, matchId, reload, fail }) {
  const taken = seats.characters.filter((ch) => ch.seat);
  return (
    <section>
      <h3 className="review-title">Al tavolo</h3>
      {taken.length === 0 && <p className="muted">Nessuno.</p>}
      {taken.map((ch) => (
        <div key={ch.id} className="invite-row">
          <span><strong style={{ color: ch.color }}>{ch.name}</strong> <small className="muted">{ch.seat.display_name}</small></span>
          {(ch.seat.mine || isAdmin) && (
            <button
              className="danger-text"
              onClick={async () => {
                try {
                  await api.releaseSeat(matchId, ch.id, !ch.seat.mine);
                  await reload();
                } catch (err) {
                  fail(err);
                }
              }}
            >
              {ch.seat.mine ? "Lascia" : "Libera"}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function SheetPanel({ sheet }) {
  return (
    <section>
      <h3 className="review-title">La tua scheda</h3>
      <div className="prose small-prose">{sheet.render}</div>
      {sheet.base_skills?.length > 0 && <BaseSkills skills={sheet.base_skills} />}
      {sheet.history.length > 0 && (
        <details className="sub-card">
          <summary>Cambiamenti ({sheet.history.length})</summary>
          {sheet.history.map((h, i) => (
            <div key={i} className="muted">
              {h.key}: {h.old_json ?? "—"} → {h.new_json} <em>({h.reason ?? h.source})</em>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

/** The admin changes a dynamic value by hand (7.3): validated and announced by the server. */
function AdminState({ matchId, seats, fail, onDone }) {
  const seated = seats.characters.filter((ch) => ch.seat);
  const [form, setForm] = useState({ character: "", key: "", value: "", reason: "" });
  if (seated.length === 0) return null;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      const n = Number(form.value);
      await api.setCharacterState(matchId, form.character, form.key, Number.isFinite(n) && form.value.trim() !== "" ? n : form.value, form.reason);
      setForm({ ...form, value: "", reason: "" });
      await onDone();
    } catch (err) {
      fail(err);
    }
  };
  return (
    <form className="extension-form" onSubmit={submit}>
      <h3 className="review-title">Admin: cambia un valore</h3>
      <select value={form.character} onChange={set("character")} required>
        <option value="">Personaggio…</option>
        {seated.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
      </select>
      <input value={form.key} onChange={set("key")} placeholder="Campo, per esempio derivati.hp" required />
      <input value={form.value} onChange={set("value")} placeholder="Nuovo valore" required />
      <input value={form.reason} onChange={set("reason")} placeholder="Motivo" required />
      <button className="primary" type="submit">Applica</button>
    </form>
  );
}
