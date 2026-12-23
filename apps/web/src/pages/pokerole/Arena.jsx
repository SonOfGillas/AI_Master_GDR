import { useCallback, useEffect, useRef, useState } from "react";

import { choiceOf, byRound, diceText, effect, groupOptions, latest, MAX_ACTIONS, needText, REACTIONS, rollText, sealText, WILLS } from "./battle.js";
import { capital } from "./data.js";
import { HpBar, PkImage, TypeTag } from "./parts.jsx";
import "./arena.css";

const RANKS = ["iniziale", "principiante", "standard", "avanzato", "esperto", "asso", "maestro", "campione"];
const EFFECTS_KEY = "aimaster.pk_effects";
const stored = () => {
  try {
    return localStorage.getItem(EFFECTS_KEY) !== "off";
  } catch {
    return true;
  }
};

/** The practice arena (docs/PIANO_POKEROLE.md, phase 4): a whole battle against the server, on copies of the team. */
export default function Arena({ table, campaignId, dex, fail }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const working = useRef(false);

  const load = useCallback(() => table.arena().then(setState, fail), [table, fail]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (action) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice("");
    try {
      setState(await action());
    } catch (err) {
      // The same battle open elsewhere, or a second tap: show how things stand.
      if (err.code === "stale" || err.status === 409) {
        setNotice(err.message);
        await load();
      } else fail(err);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  if (!state) return <p className="muted">Caricamento…</p>;
  const { battle } = state;
  return (
    <>
      {notice && <p className="pk-note" role="status">{notice}</p>}
      {battle
        ? <Battle key={battle.id} b={battle} busy={busy} act={act} table={table} campaignId={campaignId} />
        : <Setup team={state.team} dex={dex} campaignId={campaignId} busy={busy} onStart={(body) => act(() => table.arenaStart(body))} />}
    </>
  );
}

function Setup({ team, dex, campaignId, busy, onStart }) {
  const usable = team.filter((p) => !p.missing);
  const [kind, setKind] = useState("wild");
  const [rank, setRank] = useState(usable[0]?.rank ?? "principiante");
  const [size, setSize] = useState(1);
  const [species, setSpecies] = useState("");
  const [picked, setPicked] = useState(usable.map((p) => p.id));
  const [ability, setAbility] = useState({});
  const [reactions, setReactions] = useState("chiedi");
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <form
      className="pk-create"
      onSubmit={(e) => {
        e.preventDefault();
        onStart({ kind, rank, size: kind === "wild" ? 1 : size, species: species || null, team: picked.map((id) => ({ id, ability: ability[id] ?? null })), reactions });
      }}
    >
      <h2>Arena di prova</h2>
      <p>Una lotta vera contro il gioco, per imparare le regole. I tuoi Pokémon partono al massimo dei PS e alla fine tutto torna com&apos;era: niente ferite, niente strumenti consumati.</p>
      <fieldset className="pk-points">
        <legend>Chi manda in campo</legend>
        <p className="muted">Entrano nell&apos;ordine in cui li scegli. Il primo comincia.</p>
        {usable.map((p) => (
          <div key={p.id} className="pk-fighter">
            <label className="check">
              <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
              <PkImage campaignId={campaignId} sha={p.portrait} alt="" type={p.types[0]} />
              <span><strong>{picked.includes(p.id) ? `${picked.indexOf(p.id) + 1}. ` : ""}{p.name}</strong><small className="muted">{p.species} · {capital(p.rank)}</small></span>
            </label>
            {p.abilities.length > 1 && (
              <select value={ability[p.id] ?? p.abilities[0].id} onChange={(e) => setAbility({ ...ability, [p.id]: e.target.value })} aria-label={`Abilità di ${p.name}`}>
                {p.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
          </div>
        ))}
        {team.length > usable.length && <p className="muted">Qualche Pokémon manca: la sua specie non è più nei dati di gioco.</p>}
      </fieldset>
      <fieldset className="pk-points">
        <legend>Avversario</legend>
        <div className="pk-arena-form">
          <label className="pk-field"><span>Chi è</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="wild">Un Pokémon selvatico</option><option value="trainer">Un altro allenatore</option></select>
          </label>
          {kind === "trainer" && (
            <label className="pk-field"><span>Quanti Pokémon ha</span>
              <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
          )}
          <label className="pk-field"><span>Rango</span>
            <select value={rank} onChange={(e) => setRank(e.target.value)}>{RANKS.map((r) => <option key={r} value={r}>{capital(r)}</option>)}</select>
          </label>
          <label className="pk-field"><span>Specie</span>
            <select value={species} onChange={(e) => setSpecies(e.target.value)}>
              <option value="">A sorpresa</option>
              {dex.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        </div>
      </fieldset>
      <ReactionSelect value={reactions} onChange={setReactions} />
      <div className="pk-bar">
        <p>{picked.length ? "" : "Scegli almeno un Pokémon."}</p>
        <div className="row-actions"><button className="primary" disabled={busy || !picked.length}>{busy ? "Preparo la lotta…" : "Comincia la lotta"}</button></div>
      </div>
    </form>
  );
}

export function ReactionSelect({ value, onChange, disabled }) {
  return (
    <label className="pk-field"><span>Quando viene attaccato</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>{REACTIONS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
      <small>{REACTIONS.find(([k]) => k === value)?.[2]}.</small>
    </label>
  );
}

/**
 * A battle on the page. `table` is where the choices go: the arena, or the story (Story.jsx), which also has Balls,
 * the Master's telling and a way back to the story. `watching`: someone else's, without choices.
 */
export function Battle({ b, busy, act, table, campaignId, story = false, watching = false }) {
  const [effects, setEffects] = useState(stored);
  const top = useRef(null);
  const shown = useRef(b.seq);
  // After each choice the eyes, and the screen reader, go back to what happened.
  useEffect(() => {
    if (shown.current === b.seq) return;
    shown.current = b.seq;
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [b.seq]);
  const flip = () => {
    setEffects(!effects);
    try {
      localStorage.setItem(EFFECTS_KEY, effects ? "off" : "on");
    } catch { /* private window */ }
  };
  const mine = b.me.mons.find((m) => m.id === b.me.active) ?? null;
  const news = latest(b.log, b.seq);
  const send = (choice) => act(() => table.arenaChoose(b.seq, choice));
  return (
    <div className={`pk-battle ${effects ? "lively" : ""}`} aria-busy={busy}>
      <div className="pk-stage" ref={top} tabIndex={-1} aria-label={`Round ${b.round}`}>
        <div className="pk-battle-head">
          <strong>Round {b.round}</strong>
          {b.weather && <span className="chip">{b.weather.name}{b.weather.left ? ` (${b.weather.left})` : ""}</span>}
          {b.terrain && <span className="chip">{b.terrain.name}{b.terrain.left ? ` (${b.terrain.left})` : ""}</span>}
          {b.order.length > 1 && !b.over && <span className="muted">Ordine: {b.order.map((m) => m.name).join(" → ")}</span>}
        </div>
        <div className="pk-sides">
          <Fighter m={b.foe.active} campaignId={campaignId} field={b.foe.field} title={b.foe.trainer ? `${b.foe.name} · ancora in piedi ${b.foe.left} su ${b.foe.total}` : "Selvatico"} foe />
          <Fighter m={mine} campaignId={campaignId} field={b.me.field} title={b.me.name} />
        </div>
      </div>
      {b.tells?.length > 0 && <blockquote className="pk-tell" aria-live="polite"><small className="muted">Round {b.tells.at(-1).round}</small>{b.tells.at(-1).text}</blockquote>}
      <section className="pk-news" aria-live="polite" aria-label="Cosa è successo">
        {news.length ? news.map((x, i) => <Line key={i} x={x} />) : <p className="muted">La lotta comincia.</p>}
      </section>
      {b.over ? (
        <div className={`pk-over ${b.over.result}`}>
          <h3>{b.over.caught ? "Catturato!" : { won: "Hai vinto!", lost: "Hai perso", even: "Nessun vincitore" }[b.over.result]}</h3>
          <p>{capital(b.over.why)}.</p>
          {!watching && b.over.balls?.length > 0 && (
            <>
              <p>Puoi ancora provare a catturarlo, ma da svenuto è più difficile: niente aiuti per le ferite, e all&apos;inizio non si fiderà di te.</p>
              <div className="pk-moves">{b.over.balls.map((o) => <BallButton key={o.item} o={o} busy={busy} send={() => act(() => table.ballAfter(b.seq, o.item))} />)}</div>
            </>
          )}
          {!watching && <button className="primary" disabled={busy} onClick={() => act(() => table.arenaClose(b.seq))}>{story ? "Torna alla storia" : "Nuova lotta"}</button>}
        </div>
      ) : b.ask && <Choices key={b.seq} b={b} mine={mine} busy={busy} send={send} />}
      {!watching && <div className="pk-battle-tools">
        {!b.over && <ReactionSelect value={b.reactions} disabled={busy} onChange={(r) => act(() => table.arenaReactions(r))} />}
        <div className="row-actions">
          <button disabled={busy || !b.can_undo} onClick={() => act(() => table.arenaUndo(b.seq))}>↶ Annulla l&apos;ultima scelta</button>
          <button aria-pressed={effects} onClick={flip}>Effetti: {effects ? "sì" : "no"}</button>
        </div>
      </div>}
      {mine && <Details m={mine} />}
      <details className="pk-log">
        <summary>Diario della lotta</summary>
        {byRound(b.log).map((r) => <div key={r.round}><h4>Round {r.round}</h4>{b.tells?.some((t) => t.round === r.round) && <p><em>{b.tells.find((t) => t.round === r.round).text}</em></p>}{r.lines.map((x, i) => <Line key={i} x={x} />)}</div>)}
      </details>
    </div>
  );
}

function Line({ x }) {
  return (
    <p className={`pk-line ${x.kind} ${x.side === 0 ? "ours" : x.side === 1 ? "theirs" : ""}`}>
      {x.text}
      {x.dice?.length > 0 && <span className="pk-rolled" role="img" aria-label={`dadi: ${x.dice.join(", ")}`}>{x.dice.map((n, i) => <i key={i} className={n >= 4 ? "ok" : ""}>{n}</i>)}</span>}
    </p>
  );
}

function Fighter({ m, campaignId, field, title, foe = false }) {
  const before = useRef(null);
  const hp = m ? (foe ? m.hp : m.hp.now) : 0;
  const was = before.current;
  const hit = m && was?.id === m.id && hp < was.hp;
  useEffect(() => {
    before.current = m ? { id: m.id, hp } : null;
  }, [m, hp]);
  if (!m) return <div className={`pk-fighter-card card ${foe ? "foe" : ""}`}><small className="muted">{title}</small><p className="muted">Nessuno in campo.</p></div>;
  return (
    <div className={`pk-fighter-card card ${foe ? "foe" : ""} ${hp <= 0 ? "out" : ""}`}>
      <span key={hp} className={hit ? "pk-hit" : ""}><PkImage campaignId={campaignId} sha={m.portrait} alt={m.name} type={m.types[0]} /></span>
      <div>
        <small className="muted">{title}</small>
        <strong>{m.name}</strong>
        <span className="pk-types">{m.types.map((t) => <TypeTag key={t} type={t} />)}</span>
        {foe ? <FoeBar p={m.hp} /> : <HpBar hp={m.hp} />}
        {!foe && <small>Volontà {m.will.now}/{m.will.max}{m.pain ? ` · il dolore toglie ${m.pain} ${m.pain === 1 ? "successo" : "successi"}` : ""}</small>}
        <span className="pk-acts" role="img" aria-label={`azioni usate: ${m.acts} su ${MAX_ACTIONS}`}>{Array.from({ length: MAX_ACTIONS }, (_, i) => <i key={i} className={i < m.acts ? "on" : ""} />)}</span>
        {(m.badges.length > 0 || field.length > 0) && (
          <span className="pk-badges">
            {m.badges.map((x) => <span key={x.text} className={x.kind}>{x.text}</span>)}
            {field.map((x) => <span key={x} className="info">{x}</span>)}
          </span>
        )}
      </div>
    </div>
  );
}

/** Of the opponent only how full the bar is. */
function FoeBar({ p }) {
  const state = p <= 0 ? "esausto" : p <= 25 ? "critico" : p <= 50 ? "ferito" : "in forma";
  return <span className={`pk-hp ${state.replace(" ", "-")}`}><span className="bar"><i style={{ width: `${p}%` }} /></span><small>{p <= 0 ? "Esausto" : `PS circa ${p}% · ${state}`}</small></span>;
}

function Details({ m }) {
  if (!m.ability && !m.held) return null;
  const row = (what, x) => x && <p><strong>{what}: {x.name}.</strong> {x.effect}{!x.auto && <em className="muted"> Il gioco non la applica ancora da solo.</em>}</p>;
  return <details className="pk-log"><summary>Abilità e strumento di {m.name}</summary>{row("Abilità", m.ability)}{row("Strumento", m.held)}</details>;
}

const TITLES = { act: (m) => `Cosa fa ${m?.name}?`, react: (m) => `Come risponde ${m?.name}?`, late: (m) => `${m?.name} può rispondere adesso`, send: () => "Chi mandi in campo?" };

function Choices({ b, mine, busy, send }) {
  const { ask } = b;
  const g = groupOptions(ask);
  const [panel, setPanel] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const who = b.me.mons.find((m) => m.id === ask.mon) ?? mine;
  const nameOf = (id) => b.me.mons.find((m) => m.id === id)?.name ?? id;
  const tool = (k, name, list) => list.length > 0 && <button aria-expanded={panel === k} onClick={() => setPanel(panel === k ? null : k)}>{name}</button>;
  return (
    <section className="pk-choices">
      <h3>{TITLES[ask.kind](who)}</h3>
      {ask.play && (ask.kind === "react" ? (
        <div className="pk-incoming">
          <p><strong>{ask.play.by_name}</strong> usa <strong>{ask.play.name}</strong> <TypeTag type={ask.play.move_type} />{ask.play.crit && " Colpo critico!"}</p>
          <p className="muted">{ask.play.net === 1 ? "1 successo" : `${ask.play.net} successi`} oltre il necessario. {ask.play.effect}</p>
        </div>
      ) : <p className="muted">Una reazione tardiva a {ask.play.name}. Se non serve, lascia correre.</p>)}
      {g.simple.length > 0 && (
        <div className="pk-moves">
          {g.simple.map((o) => (
            <button key={o.type} className="pk-choice" disabled={busy || !!o.why} onClick={() => send(choiceOf(o))}>
              <strong>{{ take: ask.kind === "late" ? "Lascia correre" : "Incassa il colpo", dodge: "Schiva", flames: "Spegni le fiamme" }[o.type]}</strong>
              <small>{o.type === "take" ? "Non usa azioni" : rollText(o)}</small>
            </button>
          ))}
        </div>
      )}
      {ask.kind === "send" ? <Bench list={g.switches} b={b} busy={busy} send={send} /> : (
        <>
          <div className="pk-moves">{g.moves.map((o) => <MoveButton key={`${o.type}-${o.move}`} o={o} busy={busy} send={send} />)}</div>
          <div className="row-actions pk-tools">
            {g.pace.map((o) => <button key={o.type} disabled={busy} onClick={() => send(choiceOf(o))}>{o.type === "hold" ? "Aspetta" : "Finisci il round"}</button>)}
            {tool("bench", "Cambia", g.switches)}
            {tool("balls", "Lancia una Ball", g.balls)}
            {tool("bag", "Strumenti", g.items)}
            {tool("will", "Volontà", g.wills)}
            {tool("exit", "Fuga o resa", g.exits)}
          </div>
          {g.pace.some((o) => o.type === "hold") && <p className="muted">Aspetta: passa la mano, e se l&apos;altro agisce tocca di nuovo a te. Finisci il round: non attacca più, ma può ancora difendersi.</p>}
        </>
      )}
      {panel === "bench" && <Bench list={g.switches} b={b} busy={busy} send={send} />}
      {panel === "balls" && (
        <>
          <p className="muted">Costa un&apos;azione dell&apos;allenatore. Più il Pokémon è indebolito, più è facile: metà PS, 1 PS, problemi di stato.</p>
          <div className="pk-moves">{g.balls.map((o) => <BallButton key={o.item} o={o} busy={busy} send={() => send(choiceOf(o))} />)}</div>
        </>
      )}
      {panel === "bag" && g.items.map((o) => <ItemRow key={o.item} o={o} nameOf={nameOf} busy={busy} send={send} />)}
      {panel === "will" && (
        <div className="pk-moves">{g.wills.map((o) => <button key={o.use} className="pk-choice" disabled={busy} onClick={() => send(choiceOf(o))}><strong>{WILLS[o.use][0]}</strong><small>{WILLS[o.use][1]}. Costa 1 punto Volontà.</small></button>)}</div>
      )}
      {panel === "exit" && (
        <div className="pk-moves">
          {g.exits.map((o) => (
            <button key={o.type} className="pk-choice" disabled={busy || !!o.why} onClick={() => (o.type === "leave" && !leaving ? setLeaving(true) : send(choiceOf(o)))}>
              <strong>{o.type === "flee" ? "Scappa" : leaving ? "Sì, abbandona" : "Abbandona la lotta"}</strong>
              <small>{o.why ? capital(o.why) : o.type === "flee" ? "A fine round, con una prova di velocità" : leaving ? "Tocca ancora per confermare" : "La lotta finisce subito"}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function BallButton({ o, busy, send }) {
  return (
    <button className="pk-choice" disabled={busy} onClick={send}>
      <strong>{o.name} <small>×{o.qty}</small></strong>
      {o.need > 0 && <small>Lancio: {diceText(o.dice)}, {o.need === 1 ? "serve" : "servono"} {needText(o.need)}</small>}
      <small>{sealText(o)}</small>
    </button>
  );
}

function MoveButton({ o, busy, send }) {
  const [hits, setHits] = useState(1);
  const e = o.category === "supporto" ? { text: "" } : effect(o.eff);
  const name = o.type === "clash" ? `Contrasta con ${o.name}` : o.type === "ice" ? `Rompi il ghiaccio con ${o.name}` : o.name;
  return (
    <div className={`pk-choice move ${o.why ? "off" : ""}`}>
      <button disabled={busy || !!o.why} onClick={() => send(choiceOf(o, o.hits > 1 ? { hits } : {}))}>
        <span className="pk-choice-head"><strong>{name}</strong><TypeTag type={o.move_type} /></span>
        <small>{o.type === "ice" ? `${diceText(o.dice)} di danno al ghiaccio` : rollText(o)}{o.damage ? ` · danno circa ${diceText(o.damage)}` : ""}{o.level ? ` · reazione ${o.level}` : ""}</small>
        {e.text && !o.why && <small className={`pk-eff ${e.kind}`}>{e.text}</small>}
        {o.why && <small className="pk-why">{capital(o.why)}</small>}
        {o.coverage === "parziale" && <small className="pk-why">In parte da applicare a mano: {o.manual.join(". ")}</small>}
      </button>
      {o.hits > 1 && !o.why && (
        <label className="pk-hits">Colpi
          <select value={hits} onChange={(ev) => setHits(Number(ev.target.value))} aria-label={`Quanti colpi con ${o.name}`}>{Array.from({ length: o.hits }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        </label>
      )}
      <details><summary>Cosa fa</summary><p>{o.effect}</p></details>
    </div>
  );
}

function Bench({ list, b, busy, send }) {
  const ids = [...new Set(list.map((o) => o.to))];
  return (
    <div className="pk-moves">
      {ids.map((id) => {
        const m = b.me.mons.find((x) => x.id === id);
        return (
          <div key={id} className="pk-choice bench">
            <span className="pk-choice-head"><strong>{m.name}</strong><span className="pk-types">{m.types.map((t) => <TypeTag key={t} type={t} />)}</span></span>
            <HpBar hp={m.hp} />
            <div className="row-actions">
              {list.filter((o) => o.to === id).map((o) => (
                <button key={o.when} disabled={busy || !!o.why} title={o.why} onClick={() => send(choiceOf(o))}>
                  {b.ask.kind === "send" ? "Vai!" : o.when === "now" ? `Subito${o.costs ? " (1 azione tua)" : ""}` : "A fine round"}
                </button>
              ))}
            </div>
            {list.find((o) => o.to === id && o.why) && <small className="pk-why">{capital(list.find((o) => o.to === id && o.why).why)}</small>}
          </div>
        );
      })}
      {b.ask.kind !== "send" && <p className="muted">Chi entra subito non agisce fino al round dopo, ma può essere colpito. A fine round entra al sicuro.</p>}
    </div>
  );
}

function ItemRow({ o, nameOf, busy, send }) {
  const [target, setTarget] = useState(o.targets[0]);
  const [qty, setQty] = useState(o.max);
  return (
    <div className="pk-choice item">
      <strong>{o.name}</strong>
      <small>{o.effect} · {o.doses === null ? `ne hai ${o.qty}` : `${o.doses} ${o.doses === 1 ? "dose" : "dosi"} in tutto`}</small>
      <div className="row-actions">
        {o.targets.length > 1
          ? <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="A chi">{o.targets.map((t) => <option key={t} value={t}>{nameOf(t)}</option>)}</select>
          : <span>per {nameOf(target)}</span>}
        {o.max > 1 && <select value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label="Quante dosi">{Array.from({ length: o.max }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? "dosi" : "dose"}</option>)}</select>}
        <button className="primary" disabled={busy} onClick={() => send(choiceOf(o, { target, qty }))}>Usa</button>
      </div>
    </div>
  );
}
