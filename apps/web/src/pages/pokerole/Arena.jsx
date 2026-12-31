import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { aimOf, aheadText, bookedText, chat, choiceOf, entry, unbooked, powerGroups, byRound, chance, diceText, effect, extraText, field, groupOptions, latest, MAX_ACTIONS, needText, REACTIONS, rollText, sealText, WILLS } from "./battle.js";
import { capital, TYPE_COLORS } from "./data.js";
import { Dice } from "./dice.jsx";
import { Face } from "./faces.jsx";
import { HpBar, MoveIcons, PkImage, TypeTag } from "./parts.jsx";
import { Calc, Extra } from "./calc.jsx";
import { extraOn, setExtra } from "./calc.js";
import { attacks, begin, follow, next, setWatched, skip, stay, watched } from "./replay.js";
import { battleWeather, blows, placeClass } from "./scene.js";
import "./arena.css";
import "./scene.css";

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
  const [slots, setSlots] = useState(1);
  const [inside, setInside] = useState(false);
  const [ambush, setAmbush] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [cover, setCover] = useState(0);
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
        onStart({ kind, rank, size, species: species || null, team: picked.map((id) => ({ id, ability: ability[id] ?? null })), reactions, slots: Math.min(slots, picked.length), inside: inside && kind === "wild", ...(ambush && kind === "wild" ? { ambush } : {}), place: { challenges: challenge ? [challenge] : [], cover } });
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
            <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="wild">Pokémon selvatici</option><option value="trainer">Un altro allenatore</option></select>
          </label>
          <label className="pk-field"><span>{kind === "wild" ? "Quanti sono" : "Quanti Pokémon ha"}</span>
            <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}{kind === "wild" && n > 1 ? ", tutti insieme" : ""}</option>)}</select>
          </label>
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
      <fieldset className="pk-points">
        <legend>Come si lotta</legend>
        <SlotsFields able={picked.length} slots={slots} setSlots={setSlots} inside={inside} setInside={setInside} ambush={ambush} setAmbush={setAmbush} wild={kind === "wild"} both={kind === "trainer"} />
        <div className="pk-arena-form">
          <label className="pk-field"><span>Il posto</span>
            <select value={challenge} onChange={(e) => setChallenge(e.target.value)}><option value="">Normale</option>{PLACES.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
          </label>
          <label className="pk-field"><span>Ripari</span>
            <select value={cover} onChange={(e) => setCover(Number(e.target.value))}>{["Nessuno", "Leggeri", "Buoni", "Robusti"].map((name, n) => <option key={n} value={n}>{name}</option>)}</select>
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

const PLACES = [["nebbia", "Nebbia"], ["fango", "Fango"], ["sottacqua", "Sott'acqua"], ["incendio", "In fiamme"], ["scariche", "Scariche elettriche"], ["fiori", "Fiori incantevoli"], ["discarica", "Discarica"], ["mine", "Trappole nascoste"], ["piattaforme", "Piattaforme elevate"], ["sorgente", "Una sorgente"], ["cimitero", "Luogo spaventoso"], ["irrigatori", "Irrigatori"], ["distorto", "Spazio distorto"], ["prova", "Prova di forza"]];

/** How many together, and whether one goes in too: for the arena and for an encounter of the story. */
export function SlotsFields({ able, slots, setSlots, inside, setInside, ambush, setAmbush, wild, both = false }) {
  return (
    <>
      {able > 1 && (
        <label className="pk-field"><span>Quanti ne mandi insieme</span>
          <select value={Math.min(slots, able)} onChange={(e) => setSlots(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].filter((n) => n <= able).map((n) => <option key={n} value={n}>{n}</option>)}</select>
          <small>{slots > 2 ? `In tanti è difficile farsi sentire: a ogni round ognuno tira Percezione e servono ${Math.min(slots, able)} successi, se no fa di testa sua. Il tiro non costa azioni.` : both ? "Anche l'altro ne manda altrettanti." : slots > 1 ? "Le tue azioni da allenatore restano le stesse." : "Gli altri aspettano il loro turno."}</small>
        </label>
      )}
      {wild && <label className="check"><input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} /> Scendi in campo anche tu: puoi agire, ma anche essere ferito</label>}
      {wild && <label className="check"><input type="checkbox" checked={ambush} onChange={(e) => setAmbush(e.target.checked)} /> Tenta un&apos;imboscata: se non se ne accorge, il primo che mandi agisce una volta prima di tutti</label>}
    </>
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
 * the Master's telling and a way back to the story. `scene`: where it happens. `watching`: someone else's, without choices.
 */
export function Battle({ b, busy, act, table, campaignId, scene = null, story = false, watching = false, rival = null }) {
  const [effects, setEffects] = useState(stored);
  // Watched one thing at a time, or all at once as it is.
  const [watch, setWatch] = useState(watched);
  const [extra, setExtraInfo] = useState(extraOn);
  const [play, setPlay] = useState(() => begin(b, watch));
  // While rendering, not after: otherwise the end would be seen for a moment before it is told.
  if (play.seq !== b.seq || play.id !== b.id) setPlay(follow(play, b, watch));
  const { line: told } = play;
  useEffect(() => {
    if (!told) return undefined;
    const t = setTimeout(() => setPlay(next), stay(told, extra));
    return () => clearTimeout(t);
  }, [told, extra]);
  const flipExtra = () => {
    setExtra(!extra);
    setExtraInfo(!extra);
  };
  const flipWatch = () => {
    setWatched(!watch);
    setWatch(!watch);
    setPlay(begin(b, false));
  };
  const top = useRef(null);
  const shown = useRef(b.seq);
  // In the story it opens in the middle of a long page.
  useEffect(() => {
    if (story) top.current?.scrollIntoView({ block: "start" });
  }, [story]);
  // After each choice the eyes, and the screen reader, go back to what happened.
  useEffect(() => {
    if (shown.current === b.seq) return;
    shown.current = b.seq;
    // A companion's move: nothing jumps while one waits.
    if (b.waits) return;
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [b.seq, b.waits]);
  const flip = () => {
    setEffects(!effects);
    try {
      localStorage.setItem(EFFECTS_KEY, effects ? "off" : "on");
    } catch { /* private window */ }
  };
  const { mine: ours, human, foes, allies } = field(b);
  const [picked, setPicked] = useState(null);
  const aim = foes.some((f) => f.id === picked) ? picked : (foes[0]?.id ?? null);
  const mine = ours.find((m) => m.id === b.ask?.mon) ?? ours[0] ?? null;
  const now = latest(b.log, b.seq);
  const near = ours.length + (human ? 1 : 0) + allies.reduce((n, a) => n + a.mons.length, 0);
  const foeTitle = b.foe.trainer ? `${b.foe.name} · ancora in piedi ${b.foe.left} su ${b.foe.total}` : foes.length > 1 ? "" : "Selvatico";
  // Words beside the move: they leave with it.
  const [line, setLine] = useState("");
  const say = async (f) => (await act(f)) !== false && setLine("");
  const send = (choice) => (line.trim() && b.talk?.lines ? say(() => table.arenaChoose(b.seq, choice, line.trim())) : act(() => table.arenaChoose(b.seq, choice)));
  return (
    <Extra.Provider value={extra}>
    <div className={`pk-battle ${effects || watch ? "lively" : ""} ${watch ? "watch" : ""} ${extra ? "extra" : ""}`} aria-busy={busy}>
      <div className={`pk-stage pk-place ${placeClass(scene)}`} ref={top} tabIndex={-1} aria-label={`Round ${b.round}`}>
        {b.weather && <i className={`pk-weather ${battleWeather(b.weather)}`} aria-hidden="true" />}
        <div className="pk-battle-head">
          <strong>Round {told ? told.round || 1 : b.round}</strong>
          {b.weather && <span className="chip">{b.weather.name}{b.weather.left ? ` (${b.weather.left})` : ""}</span>}
          {b.terrain && <span className="chip">{b.terrain.name}{b.terrain.left ? ` (${b.terrain.left})` : ""}</span>}
          {b.everywhere?.map((x) => <span key={x} className="chip">{x}</span>)}
          {b.order.length > 1 && !b.over && !told && <span className="muted">Ordine: {b.order.map((m) => m.name).join(" → ")}</span>}
        </div>
        {watch && !(b.over?.caught && !told) ? <Staged play={play} b={b} rival={rival} campaignId={campaignId} /> : <div className="pk-sides">
          <div className={`pk-group foes ${foes.length > 1 ? "many" : ""}`}>
            {rival && <div className="pk-rival"><Face campaignId={campaignId} face={rival} name={b.foe.name} className="rival" /><strong>{b.foe.name}</strong></div>}
            {foes.length > 1
              ? foes.map((m, i) => <Fighter key={m.id} m={m} news={now} campaignId={campaignId} field={i ? [] : b.foe.field} title={i ? "" : foeTitle} foe turn={b.ask?.play?.by === m.id} aimed={b.ask?.kind === "act" && aim === m.id} />)
              : <Fighter m={foes[0]} news={now} campaignId={campaignId} caught={!!b.over?.caught} field={b.foe.field} title={foeTitle} foe />}
          </div>
          <div className={`pk-group ${near > 1 ? "many" : ""}`}>
            {near > 1
              ? <>
                  {ours.map((m, i) => <Fighter key={m.id} m={m} news={now} campaignId={campaignId} field={i ? [] : b.me.field} title={b.me.name} turn={b.ask?.mon === m.id} />)}
                  {human && <Fighter m={human} news={now} campaignId={campaignId} field={[]} title="In campo" turn={b.ask?.mon === human.id} />}
                  {allies.map((a) => a.mons.map((m) => <Fighter key={m.id} m={m} news={now} campaignId={campaignId} field={[]} title={a.ready ? `${a.name} · ha già scelto` : a.name} part />))}
                </>
              : <Fighter m={ours[0] ?? human ?? allies[0]?.mons[0]} news={now} campaignId={campaignId} field={b.me.field} title={ours.length || human ? b.me.name : (allies[0]?.name ?? b.me.name)} part={!ours.length && !human && !!allies.length} />}
          </div>
        </div>}
      </div>
      {told && <Line x={told} left={play.queue.length} onNext={() => setPlay(next)} onSkip={() => setPlay(skip)} />}
      {watch && !told && b.tells?.length > 0 && <Told text={b.tells.at(-1).text} />}
      <div className="pk-switches">
        <button type="button" aria-pressed={watch} title="Guarda ogni azione, una alla volta" onClick={flipWatch}>Lotta animata</button>
        <button type="button" aria-pressed={extra} title="Mostra nella chat come si calcolano i dadi di ogni tiro" onClick={flipExtra}>Extra info</button>
      </div>
      {b.official && !told && <Official fouls={b.fouls ?? []} />}
      {!told && <Roster b={b} />}
      {b.place?.map((p) => <p key={p.id} className="pk-note">{p.text}.</p>)}
      {watch
        ? <details className="pk-log pk-folded" open={extra}><summary>Chat della lotta</summary><Feed b={{ ...b, log: b.log.slice(0, b.log.length - play.queue.length) }} campaignId={campaignId} rival={rival} fresh={false} /></details>
        : <Feed b={b} campaignId={campaignId} rival={rival} fresh={effects} />}
      {!told && <>
      {!watching && !b.over && b.talk && <Talk t={b.talk} busy={busy} line={line} setLine={setLine} moving={b.ask?.kind === "act"} onLine={() => say(() => table.say(line.trim()))} propose={(text) => act(() => table.propose(text))} roll={() => act(table.tryIt)} forget={() => act(table.forgetTry)} answer={(yes) => act(() => table.answerOffer(yes))} giveUp={() => say(() => table.giveUp(line.trim()))} />}
      {b.over ? (
        <div className={`pk-over ${b.over.result}`}>
          <h3>{b.over.caught ? "Catturato!" : { won: "Hai vinto!", lost: "Hai perso", even: "Nessun vincitore" }[b.over.result]}</h3>
          <p>{capital(b.over.why)}.</p>
          {!watching && b.over.balls?.length > 0 && (
            <>
              <p>Puoi ancora provare a catturarlo, ma da svenuto è più difficile: niente aiuti per le ferite, e all&apos;inizio non si fiderà di te.</p>
              <div className="pk-moves">{b.over.balls.flatMap((o) => (o.foes ?? [null]).map((f) => <BallButton key={`${o.item}/${f?.id}`} o={{ ...o, ...f }} on={f && (o.foes.length > 1) ? b.names?.[f.id] : null} busy={busy} send={() => act(() => table.ballAfter(b.seq, o.item, f?.id))} />))}</div>
            </>
          )}
          {!watching && <button className="primary" disabled={busy} onClick={() => act(() => table.arenaClose(b.seq))}>{story ? "Torna alla storia" : "Nuova lotta"}</button>}
        </div>
      ) : b.ask ? <Choices campaignId={campaignId} key={b.ask.kind === "act" ? `act/${b.since ?? b.seq}` : b.seq} b={b} mine={mine} busy={busy} send={send} aim={aim} onAim={setPicked} foes={foes} />
        : b.waits && <p className="pk-turn" role="status">{b.auto ? "Il gioco sceglie per te. " : ""}Tocca a {b.waits}: la lotta va avanti appena sceglie.</p>}
      {!watching && !b.over && !b.ask && !b.auto && b.book?.map((x) => <Ahead key={x.mon} x={x} b={b} campaignId={campaignId} busy={busy} aim={aim} onAim={setPicked} foes={foes} save={(choices) => act(() => table.book(x.mon, choices))} />)}
      {!watching && <div className="pk-battle-tools">
        {!b.over && <ReactionSelect value={b.reactions} disabled={busy} onChange={(r) => act(() => table.arenaReactions(r))} />}
        {story && !b.over && b.seats?.length > 1 && (
          <label className="check"><input type="checkbox" checked={!!b.auto} disabled={busy} onChange={(e) => act(() => table.auto(e.target.checked))} /> Devo andare: scegli tu per me. Non usa i tuoi strumenti e non scappa.</label>
        )}
        <div className="row-actions">
          <button disabled={busy || !b.can_undo} onClick={() => act(() => table.arenaUndo(b.seq))}>↶ Annulla l&apos;ultima scelta</button>
          <button aria-pressed={effects} onClick={flip}>Effetti: {effects ? "sì" : "no"}</button>
        </div>
      </div>}
      {ours.map((m) => <Details key={m.id} m={m} />)}
      </>}
      <details className="pk-log">
        <summary>Diario della lotta</summary>
        {byRound(b.log).map((r) => <div key={r.round} className="pk-chat-round"><h4><span>Round {r.round}</span></h4>{r.lines.map((x, i) => <Entry key={i} x={x} b={b} campaignId={campaignId} rival={rival} />)}{b.tells?.some((t) => t.round === r.round) && <Told text={b.tells.find((t) => t.round === r.round).text} />}</div>)}
      </details>
    </div>
    </Extra.Provider>
  );
}

/**
 * The Master's telling of the last round. Until the battle is over it always takes the same room: it arrives
 * while one is choosing, and the buttons must not move under the finger.
 */
const LOOKS = { luck: "luck", foul: "foul", hit: "hit", heal: "heal", faint: "down", over: "down", status: "status", roll: "roll" };

/** The battle as a chat: words in bubbles, blows with what they cost, the Master's telling at the end of each round. */
function Feed({ b, campaignId, rival, fresh }) {
  const box = useRef(null);
  const rounds = chat(b);
  const size = b.log.length + (b.tells?.length ?? 0);
  const extra = useContext(Extra);
  // Only the chat goes down to its last line: the page stays where it is.
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [size, extra]);
  const first = b.log.findIndex((x) => x.step >= (b.since ?? b.seq));
  return (
    <section className="pk-chat" ref={box} tabIndex={0} aria-live="polite" aria-label="Cosa è successo">
      {rounds.length ? rounds.map((r) => (
        <div key={r.round} className="pk-chat-round">
          <h4><span>{r.round ? `Round ${r.round}` : "La sfida"}</span></h4>
          {r.lines.map((x) => <Entry key={x.i} x={x} b={b} campaignId={campaignId} rival={rival} fresh={fresh && x.step >= b.seq} wait={b.log.slice(Math.max(0, first), x.i).filter((y) => y.step >= b.seq && y.dice?.length).length * 350} isNew={x.i >= first && first >= 0} />)}
          {r.tell && <Told text={r.tell} />}
        </div>
      )) : <p className="muted">La lotta comincia.</p>}
    </section>
  );
}

const Told = ({ text }) => <blockquote className="pk-told"><small>Il Master</small>{text}</blockquote>;

function Entry({ x, b, campaignId, rival, fresh = false, wait = 0, isNew = false }) {
  const extra = useContext(Extra);
  const e = entry(x, b.team);
  if (e.look === "words") return (
    <div className={`pk-bubble ${e.from} ${isNew ? "new" : ""}`}>
      {e.from === "foe" && rival ? <Face campaignId={campaignId} face={rival} name={e.who} className="tiny" /> : <i className="pk-initial" aria-hidden="true">{e.who.charAt(0)}</i>}
      <p><strong>{e.who}</strong>{e.text}</p>
    </div>
  );
  if (e.look === "deed") return <p className={`pk-deed ${isNew ? "new" : ""}`}>{e.text}</p>;
  return (
    <div className={`pk-fact ${LOOKS[x.kind] ?? ""} ${x.side === 0 ? "ours" : x.side === 1 ? "theirs" : ""} ${isNew ? "new" : ""}`}>
      <p>{x.text}</p>
      {x.n > 0 && (x.kind === "hit" || x.kind === "heal") && <b className="pk-cost" aria-hidden="true">{x.kind === "hit" ? "−" : "+"}{x.n} PS</b>}
      <Dice rolled={x.dice} swap={x.swap} fresh={fresh} wait={wait} plain={/^Iniziativa/.test(x.text)} />
      {extra && <Calc x={x} />}
    </div>
  );
}

/** What the League forbids, and what the referee has already seen. */
function Official({ fouls }) {
  return (
    <div className={`pk-note official ${fouls.length ? "warned" : ""}`} role={fouls.length ? "status" : undefined}>
      <p><strong>Lotta ufficiale.</strong> Vietati: medicine dalla borsa e un secondo problema di stato sullo stesso Pokémon. Le scelte irregolari hanno il segno <b className="pk-foul">Irregolare</b>: puoi farle, ma l&apos;arbitro ti vede. Prima ammonizione, poi multa di 5000 ₽, poi squalifica.</p>
      {fouls.length > 0 && <p>{fouls.length === 1 ? "Un'irregolarità" : `${fouls.length} irregolarità`}: {fouls.join(" · ")}.{fouls.length === 2 && " Alla prossima sei fuori."}</p>}
    </div>
  );
}

/** The stage while things are told one by one. */
function Staged({ play, b, rival, campaignId }) {
  const { frame, line } = play;
  const by = attacks(line);
  const card = (m, i, foe) => <Fighter key={m.id} m={m} news={line ? [line] : []} campaignId={campaignId} field={i || line ? [] : foe ? b.foe.field : b.me.field} title={i && foe ? "" : m.title} foe={foe} part={!!m.part} turn={line ? line.mon === m.id : b.ask?.mon === m.id} lunge={by === m.id} ail={line?.kind === "status" && line.mon === m.id} />;
  return (
    <div className="pk-sides">
      <div className={`pk-group foes ${frame.far.length > 1 ? "many" : ""}`}>
        {rival && <div className="pk-rival"><Face campaignId={campaignId} face={rival} name={b.foe.name} className="rival" /><strong>{b.foe.name}</strong></div>}
        {frame.far.map((m, i) => card(m, i, true))}
      </div>
      <div className={`pk-group ${frame.near.length > 1 ? "many" : ""}`}>{frame.near.map((m, i) => card(m, i, false))}</div>
    </div>
  );
}

/** What is happening, in large letters under the Pokémon. A tap goes on. */
function Line({ x, left, onNext, onSkip }) {
  return (
    <section className={`pk-line ${LOOKS[x.kind] ?? x.kind}`} aria-label="Cosa succede">
      <button type="button" className="pk-line-text" onClick={onNext}>
        <span className="sr-only" aria-live="polite">{x.text}</span>
        <span key={`${left}/${x.text}`} aria-hidden="true">{x.text.split(" ").map((w, i) => <i key={i} style={{ "--late": `${Math.min(i * 45, 1_600)}ms` }}>{w} </i>)}</span>
        <Dice key={left} rolled={x.dice} swap={x.swap} fresh plain={/^Iniziativa/.test(x.text)} />
        <b aria-hidden="true">▼</b>
      </button>
      <button type="button" onClick={onSkip}>Salta{left ? ` (${left})` : ""}</button>
    </section>
  );
}

/** One's own team: who fights, who waits in the Ball, who can no longer fight. */
function Roster({ b }) {
  if (b.me.mons.length < 2) return null;
  const state = (m) => (m.hp.now <= 0 ? ["down", "esausto, nella Ball"] : b.me.actives.includes(m.id) ? ["in", "in campo"] : ["", "nella Ball"]);
  const rank = { in: 0, "": 1, down: 2 };
  return (
    <ul className="pk-roster" aria-label="La tua squadra">
      {[...b.me.mons].sort((x, y) => rank[state(x)[0]] - rank[state(y)[0]]).map((m) => { const [k, text] = state(m); return <li key={m.id} className={k}><i className={`pk-dot ${k === "in" ? "open" : k}`} aria-hidden="true" /><strong>{m.name}</strong><small>{text}{k === "" ? ` · PS ${m.hp.now}/${m.hp.max}` : ""}</small></li>; })}
    </ul>
  );
}

/** `part`: of a companion too only the bar is seen, as of an opponent. */
function Fighter({ m: active, news, campaignId, field, title, caught = false, foe = false, part = foe, turn = false, aimed = false, lunge = false, ail = false }) {
  const before = useRef(null);
  const last = useRef(null);
  if (active) last.current = active;
  // Who has just fallen is still there, on the ground, until somebody takes its place.
  const fallen = !active && last.current && news.some((x) => x.kind === "faint" && x.mon === last.current.id);
  const m = active ?? (fallen ? { ...last.current, hp: part ? 0 : { ...last.current.hp, now: 0 }, badges: [] } : null);
  const hp = m ? (part ? m.hp : m.hp.now) : 0;
  const was = before.current;
  // What fell on it since the last choice, shown over it: how much, and the colour of the blow.
  const now = m ? blows(news, m.id) : null;
  const entered = m && was?.id !== m.id;
  useEffect(() => {
    before.current = m ? { id: m.id, hp } : null;
  }, [m, hp]);
  if (!m) return <div className={`pk-fighter-card card ${foe ? "foe" : ""}`}><span className="pk-stand gone">{caught ? <i className="pk-ball" aria-hidden="true" /> : <span />}</span><div><small className="muted">{title}</small><p className={caught ? "" : "muted"}>{caught ? <strong>Catturato!</strong> : "Nessuno in campo."}</p></div></div>;
  return (
    <div className={`pk-fighter-card card ${foe ? "foe" : ""} ${hp <= 0 ? "out" : ""} ${turn ? "turn" : ""} ${aimed ? "aimed" : ""}`}>
      <span key={`${m.id}/${hp}`} className={`pk-stand ${lunge ? "lunge" : ""} ${ail ? "ail" : ""} ${entered ? "in" : ""} ${now.lost ? "hit" : ""} ${hp <= 0 ? "out" : ""}`} style={now.type ? { "--type": TYPE_COLORS[now.type] } : undefined}>
        {m.human ? <span className="pk-person" aria-hidden="true">{m.name.slice(0, 1)}</span> : <PkImage campaignId={campaignId} sha={m.portrait} alt={m.name} type={m.types[0]} />}
        {now.lost > 0 && <><i aria-hidden="true" /><b aria-hidden="true">−{now.lost}</b></>}
        {!now.lost && now.healed > 0 && <b className="up" aria-hidden="true">+{now.healed}</b>}
      </span>
      <div>
        {title && <small className="muted">{title}</small>}
        <strong>{m.name}</strong>
        <span className="pk-types">{m.types.map((t) => <TypeTag key={t} type={t} />)}</span>
        {part ? <FoeBar p={m.hp} /> : <HpBar hp={m.hp} />}
        {!part && !m.human && <small>Volontà {m.will.now}/{m.will.max}{m.pain ? ` · il dolore toglie ${m.pain} ${m.pain === 1 ? "successo" : "successi"}` : ""}</small>}
        <span className="pk-acts" role="img" aria-label={`azioni usate: ${m.acts} su ${MAX_ACTIONS}`}>{Array.from({ length: MAX_ACTIONS }, (_, i) => <i key={i} className={i < m.acts ? "on" : ""} />)}</span>
        {(m.badges.length > 0 || field.length > 0 || m.guard) && (
          <span className="pk-badges">
            {m.badges.map((x) => <span key={x.text} className={x.kind}>{x.text}</span>)}
            {m.guard && <span className="good">difende {m.guard}</span>}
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

function Choices({ campaignId, b, mine, busy, send, aim, onAim, foes }) {
  const { ask } = b;
  const g = groupOptions(ask);
  // In the story giving up has its own button, always there.
  const exits = b.talk ? g.exits.filter((o) => o.type !== "leave") : g.exits;
  const [panel, setPanel] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const who = [...b.me.mons, b.me.human].find((m) => m && m.id === ask.mon) ?? mine;
  const modes = g.forms.flatMap((o) => o.modes);
  const [shapes, powers] = [modes.filter((x) => !x.power), modes.filter((x) => x.power)];
  const nameOf = (id) => b.me.mons.find((m) => m.id === id)?.name ?? b.names?.[id] ?? id;
  const aiming = ask.kind === "act" && foes.length > 1 && (g.balls.some((o) => o.foes) || g.moves.some((o) => o.targets?.some((t) => t.id === aim) && (o.max ?? 1) < 2));
  const tool = (k, name, list) => list.length > 0 && <button aria-expanded={panel === k} onClick={() => setPanel(panel === k ? null : k)}>{name}</button>;
  return (
    <section className="pk-choices">
      <h3>{ask.unruly ? `${who?.name} fa di testa sua` : TITLES[ask.kind](who)}</h3>
      {g.own.length > 0 && (
        <div className="pk-incoming">
          <p>{ask.lost ? `In questo round il tuo ordine si è perso: guidi ${ask.lost} Pokémon insieme, e tra tante voci non ti ha capito.` : "In questo round non ti ascolta."} Puoi lasciarlo fare, oppure pensarci tu: cambiarlo, usare uno strumento, lanciare una Ball, andartene.</p>
          <button className="primary" disabled={busy} onClick={() => send(choiceOf(g.own[0]))}>Lascialo fare</button>
        </div>
      )}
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
          {aiming && (
            <fieldset className="pk-aim">
              <legend>Contro chi</legend>
              {foes.map((f) => <button key={f.id} type="button" aria-pressed={f.id === aim} onClick={() => onAim(f.id)}>{f.name}</button>)}
            </fieldset>
          )}
          <div className="pk-moves">{g.moves.map((o) => <MoveButton key={`${o.type}-${o.move}`} o={o} busy={busy} send={send} aim={aim} nameOf={nameOf} campaignId={campaignId} />)}</div>
          <div className="row-actions pk-tools">
            {g.pace.map((o) => <button key={o.type} disabled={busy} onClick={() => send(choiceOf(o))}>{o.type === "hold" ? "Trattieni l'azione" : "Finisci il round"}</button>)}
            {tool("bench", "Cambia", g.switches)}
            {tool("balls", "Lancia una Ball", g.balls)}
            {tool("bag", "Strumenti", g.items)}
            {tool("extras", "Manovre", g.extras)}
            {tool("will", "Volontà", g.wills)}
            {shapes.length > 0 && <button aria-expanded={panel === "form"} onClick={() => setPanel(panel === "form" ? null : "form")}>Trasformazione</button>}
            {powers.length > 0 && <button className="pk-power" aria-expanded={panel === "power"} onClick={() => setPanel(panel === "power" ? null : "power")}>Poteri</button>}
            {tool("exit", b.talk ? "Fuga" : "Fuga o resa", exits)}
          </div>
          {g.pace.some((o) => o.type === "hold") && <p className="muted"><strong>Trattieni l&apos;azione:</strong> passi la mano e la usi dopo, appena l&apos;altro ha fatto la sua mossa. Se la trattenete tutti, il round finisce. Se stavi difendendo qualcuno, continui. <strong>Finisci il round:</strong> non attacca più fino al prossimo, ma può ancora difendersi.</p>}
        </>
      )}
      {panel === "bench" && <Bench list={g.switches} b={b} busy={busy} send={send} />}
      {panel === "balls" && (
        <>
          <p className="muted">Costa un&apos;azione dell&apos;allenatore. Più il Pokémon è indebolito, più è facile: metà PS, 1 PS, problemi di stato.</p>
          <div className="pk-moves">{g.balls.map((o) => { const f = o.foes?.find((x) => x.id === aim); return <BallButton key={o.item} o={{ ...o, ...f }} on={f && foes.length > 1 ? nameOf(f.id) : null} busy={busy} send={() => send(choiceOf(o, f ? { target: f.id } : {}))} />; })}</div>
        </>
      )}
      {panel === "bag" && <p className="muted">Curare costa un&apos;azione tua: tiri Acume + Medicina. Se ci riesci, il Pokémon che curi perde una sua azione. In un round si recuperano al massimo 3 PS, tranne con le cure complete.</p>}
      {panel === "bag" && g.items.map((o) => <ItemRow key={o.item} o={o} nameOf={nameOf} busy={busy} send={send} />)}
      {panel === "extras" && (
        <div className="pk-moves">
          {g.extras.flatMap((o) => (o.targets ?? [null]).map((t) => {
            const [name, what] = extraText(o, t ? nameOf(t) : "");
            return <button key={`${o.type}/${t}`} className="pk-choice" disabled={busy || !!o.why} onClick={() => send(choiceOf(o, t ? { target: t } : {}))}><strong>{name}</strong><small>{o.why ? capital(o.why) : what}</small></button>;
          }))}
        </div>
      )}
      {panel === "form" && (
        <>
          <p className="muted">Non costa azioni.</p>
          <div className="pk-moves">{shapes.map((x) => <button key={x.id} className="pk-choice" disabled={busy} onClick={() => send({ type: "form", mode: x.id })}><strong>{x.text}</strong></button>)}</div>
        </>
      )}
      {panel === "power" && (
        <>
          <p className="muted">Non costa azioni.{b.gear?.length > 0 && ` ${b.gear.map((x) => x.text).join(" · ")}.`}</p>
          {powerGroups(powers).map((x) => x.key === "tera" ? (
            <fieldset key={x.key} className="pk-aim pk-tera">
              <legend>Teracristal: 1 Volontà, una volta per lotta. Che tipo diventa?</legend>
              {x.list.map((p) => <button key={p.id} type="button" disabled={busy} style={{ "--type": TYPE_COLORS[p.type] }} onClick={() => send({ type: "form", mode: p.id })}>{p.title}</button>)}
            </fieldset>
          ) : (
            <div key={x.key} className="pk-moves">{x.list.map((p) => <button key={p.id} className="pk-choice" disabled={busy} onClick={() => send({ type: "form", mode: p.id })}><strong>{p.title}</strong>{p.text && <small>{p.text}</small>}</button>)}</div>
          ))}
        </>
      )}
      {panel === "will" && (
        <div className="pk-moves">{g.wills.map((o) => <button key={o.use} className="pk-choice" disabled={busy} onClick={() => send(choiceOf(o))}><strong>{WILLS[o.use][0]}</strong><small>{WILLS[o.use][1]}. Costa 1 punto Volontà.</small></button>)}</div>
      )}
      {panel === "exit" && (
        <div className="pk-moves">
          {exits.map((o) => (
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

/** Playing a part in a battle: words that go into the telling, ideas that are not moves, an opponent who would stop. */
function Talk({ t, busy, line, setLine, moving, onLine, propose, roll, forget, answer, giveUp }) {
  const [quitting, setQuitting] = useState(false);
  const quit = t.yield.wild ? "Ritirati" : "Arrenditi";
  const [open, setOpen] = useState(false);
  const [idea, setIdea] = useState("");
  const a = t.attempt;
  const put = async () => (await propose(idea.trim())) !== false && setIdea("");
  return (
    <section className="pk-talk" aria-label="Parole e azioni">
      {t.offer && (
        <div className="pk-incoming" role="status">
          <p><strong>L&apos;altra parte si offre di smettere.</strong> Se accettate, avete vinto.{t.offer.said && t.offer.waits.length > 0 && ` Tu hai accettato: si aspetta ${t.offer.waits.join(", ")}.`}</p>
          <div className="row-actions">
            {!t.offer.said && <button className="primary" disabled={busy} onClick={() => answer(true)}>Accetta la resa</button>}
            <button disabled={busy} onClick={() => answer(false)}>Continua a lottare</button>
          </div>
        </div>
      )}
      <form className="pk-say" onSubmit={(e) => { e.preventDefault(); if (line.trim()) onLine(); }}>
        <input aria-label="Che cosa dici o fai intanto" value={line} maxLength={200} disabled={!t.lines} placeholder={t.lines ? "Di' o fa' qualcosa: Resisti, ci sono io!" : "Per questo round hai già detto abbastanza"} onChange={(e) => setLine(e.target.value)} />
        <button type="submit" disabled={busy || !line.trim() || !t.lines}>Dillo</button>
        {!a || a.status === "no" ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Tenta qualcosa</button> : null}
        <button type="button" className="danger" aria-expanded={quitting} onClick={() => setQuitting(!quitting)}>{quit}</button>
      </form>
      {quitting && (
        <div className="pk-stakes" role="group" aria-label={quit}>
          <p><strong>{t.yield.wild ? "Vuoi ritirarti?" : "Vuoi arrenderti?"}</strong></p>
          <p>{t.yield.others.length ? `Richiami i tuoi Pokémon ed esci dalla lotta. ${t.yield.others.join(" e ")} ${t.yield.others.length > 1 ? "continuano" : "continua"} senza di te.` : "La lotta finisce subito e risulta persa. La storia va avanti da qui."}{line.trim() ? " Le parole che hai scritto sono le tue ultime." : ""}</p>
          {t.yield.why && <p className="muted">{capital(t.yield.why)}.</p>}
          <div className="row-actions">
            <button className="danger" disabled={busy || !!t.yield.why} onClick={giveUp}>{t.yield.wild ? "Sì, mi ritiro" : "Sì, mi arrendo"}</button>
            <button disabled={busy} onClick={() => setQuitting(false)}>Continua a lottare</button>
          </div>
        </div>
      )}
      {line.trim() && <p className="muted">Entra nel racconto, non cambia i dadi.{moving ? " Se scegli una mossa parte insieme a lei." : ""}</p>}
      {a?.status === "asking" ? <p className="pk-note" role="status">Il Master pensa a «{a.text}»… La lotta intanto va avanti.</p>
        : a?.status === "ready" ? (
          <div className="pk-stakes">
            <p><strong>{capital(a.purpose || a.text)}</strong></p>
            <p>{a.label}: {a.dice} {a.dice === 1 ? "dado" : "dadi"}, {a.need === 1 ? "serve 1 successo" : `servono ${a.need} successi`}{a.minus ? `, ${a.minus} ${a.minus === 1 ? "tolto" : "tolti"} dal dolore` : ""}. Costa un&apos;azione tua.</p>
            {a.foul && <p className="pk-why"><b className="pk-foul">Irregolare</b> {a.foul.replace(/^[^:]+: /, "")}. L&apos;arbitro ti vedrà, comunque vada.</p>}
            {t.why && <p className="muted">{capital(t.why)}.</p>}
            <div className="row-actions">
              <button className="primary" disabled={busy || !!t.why} onClick={roll}>Tira i dadi</button>
              <button disabled={busy} onClick={forget}>Lascia perdere</button>
            </div>
          </div>
        ) : (
          <>
            {a?.status === "no" && <p className="pk-note" role="status">«{a.text}»: {a.note ?? "il Master non ha risposto, riprova"}</p>}
            {open && (
              <form className="pk-say idea" onSubmit={(e) => { e.preventDefault(); if (idea.trim().length > 2) put(); }}>
                <textarea aria-label="Che cosa tenti" rows={2} value={idea} maxLength={300} placeholder="Lo provoco: «Tutto qui?», così se la prende con me" onChange={(e) => setIdea(e.target.value)} />
                <button type="submit" disabled={busy || idea.trim().length < 3}>Chiedi al Master</button>
                <p className="muted">Provocare, distrarre, incoraggiare, usare ciò che c&apos;è intorno, trattare. Il Master dice che tiro serve, poi decidi tu: che cosa ne viene si scopre dopo i dadi. Una volta a round.</p>
              </form>
            )}
          </>
        )}
    </section>
  );
}

/** While the others choose: what one's own will do, action by action. The server plays it when it can. */
function Ahead({ x, b, campaignId, busy, aim, onAim, foes, save }) {
  const [panel, setPanel] = useState(null);
  const g = groupOptions({ options: x.options });
  const name = b.me.mons.find((m) => m.id === x.mon)?.name ?? "";
  const nameOf = (id) => b.me.mons.find((m) => m.id === id)?.name ?? b.names?.[id] ?? id;
  const had = x.choices.map(unbooked);
  const send = (choice) => save([...had, choice]);
  const tool = (k, text, list) => list.length > 0 && <button aria-expanded={panel === k} onClick={() => setPanel(panel === k ? null : k)}>{text}</button>;
  return (
    <section className="pk-choices pk-ahead" aria-label={`Scegli in anticipo per ${name}`}>
      <h3>{aheadText(x, b.round, name)}</h3>
      {x.dropped && <p className="pk-note" role="status">La mossa prenotata non è partita: {x.dropped}. Scegli di nuovo.</p>}
      {had.length > 0 && (
        <>
          <ol className="pk-booked">{x.choices.map((c, i) => <li key={i}>{bookedText(c, nameOf)}</li>)}</ol>
          <div className="row-actions pk-tools">
            {had.length > 1 && <button disabled={busy} onClick={() => save(had.slice(0, -1))}>Togli l&apos;ultima</button>}
            <button disabled={busy} onClick={() => save([])}>Annulla la prenotazione</button>
          </div>
        </>
      )}
      {!had.length && <p className="muted">Non serve aspettare: parte da sola quando tocca a {name}, o subito se può. Se {name} viene ferito o il bersaglio non c&apos;è più, te lo richiedo.{b.reactions === "chiedi" && " Con «Quando viene attaccato» qui sotto puoi decidere anche come si difende da solo."}</p>}
      {x.options.length > 0 && (
        <>
          {had.length > 0 && <p className="muted">E poi? Puoi aggiungere un&apos;altra azione, che costa un successo in più, oppure finire il round.</p>}
          {foes.length > 1 && (
            <fieldset className="pk-aim">
              <legend>Contro chi</legend>
              {foes.map((f) => <button key={f.id} type="button" aria-pressed={f.id === aim} onClick={() => onAim(f.id)}>{f.name}</button>)}
            </fieldset>
          )}
          <div className="pk-moves">{g.moves.map((o) => <MoveButton key={`${o.type}-${o.move}`} o={o} busy={busy} send={send} aim={aim} nameOf={nameOf} campaignId={campaignId} />)}</div>
          <div className="row-actions pk-tools">
            {g.pace.map((o) => <button key={o.type} disabled={busy} onClick={() => send(choiceOf(o))}>{o.type === "hold" ? "Trattieni l'azione" : "Finisci il round"}</button>)}
            {tool("bench", "Cambia", g.switches)}
            {tool("extras", "Manovre", g.extras)}
          </div>
          {panel === "bench" && <Bench list={g.switches} b={b} busy={busy} send={send} />}
          {panel === "extras" && (
            <div className="pk-moves">{g.extras.flatMap((o) => (o.targets ?? []).map((t) => {
              const [title, what] = extraText(o, nameOf(t));
              return <button key={`${o.type}/${t}`} className="pk-choice" disabled={busy} onClick={() => send(choiceOf(o, { target: t }))}><strong>{title}</strong><small>{what}</small></button>;
            }))}</div>
          )}
        </>
      )}
    </section>
  );
}

function BallButton({ o, on = null, busy, send }) {
  return (
    <button className="pk-choice" disabled={busy} onClick={send}>
      <strong>{o.name}{on ? ` su ${on}` : ""} <small>×{o.qty}</small></strong>
      {o.need > 0 && <small>Lancio: {diceText(o.dice)}, {o.need === 1 ? "serve" : "servono"} {needText(o.need)}</small>}
      <small>{sealText(o)}</small>
    </button>
  );
}

/** Holding back (rulebook p. 77): useful to weaken somebody one wants to catch. */
const SOFT = [["half", "Metà danni"], ["clean", "Nessun effetto aggiunto su chi colpisce"], ["plain", "Niente dadi in più con un colpo critico"]];

function MoveButton({ o, busy, send, aim, nameOf, campaignId }) {
  const [mode, setMode] = useState(o.modes?.[0]?.id);
  const [hits, setHits] = useState(1);
  const way = aimOf(o, aim);
  const [own, setOwn] = useState(null);
  const [soft, setSoft] = useState([]);
  const at = own ?? way.at;
  // What is shown is for the one it goes at.
  const seen = way.targets.find((t) => t.id === at?.[0]) ?? o;
  const e = o.category === "supporto" ? { text: "" } : effect(seen.eff);
  // Only on those who already have a problem, and not when the added effects are held back.
  const foul = !!o.foul && !soft.includes("clean") && (!at || way.targets.some((t) => t.foul && at.includes(t.id)));
  const flip = (id) => setOwn(at.includes(id) ? at.filter((x) => x !== id) : [...at, id]);
  const name = o.type === "clash" ? `Contrasta con ${o.name}` : o.type === "ice" ? `Rompi il ghiaccio con ${o.name}` : o.name;
  return (
    <div className={`pk-choice move ${o.why ? "off" : ""} ${o.power ? "power" : ""}`}>
      <button disabled={busy || !!o.why || at?.length === 0} onClick={() => send(choiceOf(o, { ...(o.hits > 1 ? { hits } : {}), ...(at ? { at } : {}), ...(o.modes ? { mode } : {}), ...(soft.length ? { soft } : {}) }))}>
        <span className="pk-choice-head"><strong>{name}</strong>{foul && <b className="pk-foul">Irregolare</b>}<TypeTag type={o.move_type} /></span>
        <small>{o.type === "ice" ? `${diceText(o.dice)} di danno al ghiaccio` : rollText(o)}{seen.damage ? ` · danno circa ${diceText(seen.damage)}` : ""}{o.level ? ` · reazione ${o.level}` : ""}</small>
        {foul && <small className="pk-why">{o.foul}{o.category !== "supporto" ? ". Per evitarlo, sotto «Trattieni il colpo» togli gli effetti aggiunti" : ""}</small>}
        {o.random && <small>Colpisce uno a caso</small>}
        {e.text && !o.why && way.pick !== "many" && <small className={`pk-eff ${e.kind}`}>{e.text}</small>}
        {o.why && <small className="pk-why">{capital(o.why)}</small>}
        {o.coverage === "parziale" && <small className="pk-why">In parte da applicare a mano: {o.manual.join(". ")}</small>}
      </button>
      {way.pick === "one" && !o.why && way.targets.length > 1 && (
        <label className="pk-targets">Su chi
          <select value={at[0]} onChange={(ev) => setOwn([ev.target.value])}>{way.targets.map((t) => <option key={t.id} value={t.id}>{nameOf(t.id)}{t.ally ? " (con te)" : ""}</option>)}</select>
        </label>
      )}
      {way.pick === "many" && !o.why && way.targets.length > 1 && (
        <div className="pk-targets" role="group" aria-label={`Bersagli di ${o.name}`}>
          {way.targets.map((t) => (
            <label key={t.id} className="check">
              <input type="checkbox" checked={at.includes(t.id)} disabled={!at.includes(t.id) && at.length >= o.max} onChange={() => flip(t.id)} />
              <span>{nameOf(t.id)}{t.ally ? " (con te!)" : ""}{t.damage ? ` · ${diceText(t.damage)}` : ""}{o.category !== "supporto" && effect(t.eff).text ? ` · ${effect(t.eff).text.toLowerCase()}` : ""}</span>
            </label>
          ))}
        </div>
      )}
      {o.modes && !o.why && (
        <label className="pk-targets">Come
          <select value={mode} onChange={(ev) => setMode(ev.target.value)}>{o.modes.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}</select>
        </label>
      )}
      {o.hits > 1 && !o.why && (
        <label className="pk-hits">Colpi
          <select value={hits} onChange={(ev) => setHits(Number(ev.target.value))} aria-label={`Quanti colpi con ${o.name}`}>{Array.from({ length: o.hits }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        </label>
      )}
      {o.type === "move" && o.category !== "supporto" && !o.why && (
        <details className="pk-soft">
          <summary>Trattieni il colpo{soft.length ? ` (${soft.length})` : ""}</summary>
          {SOFT.map(([k, text]) => <label key={k} className="check"><input type="checkbox" checked={soft.includes(k)} onChange={() => setSoft(soft.includes(k) ? soft.filter((x) => x !== k) : [...soft, k])} /> {text}</label>)}
        </details>
      )}
      <MoveIcons list={o.keywords} campaignId={campaignId} effect={o.effect} />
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
  if (o.why) return <div className="pk-choice item off"><strong>{o.name}</strong><small>{o.effect}</small><small className="pk-why">{capital(o.why)}</small></div>;
  return (
    <div className="pk-choice item">
      <strong>{o.name}{o.foul && <> <b className="pk-foul">Irregolare</b></>}</strong>
      {o.foul && <small className="pk-why">{o.foul}</small>}
      <small>{o.effect} · {o.doses === null ? `ne hai ${o.qty}` : `${o.doses} ${o.doses === 1 ? "dose" : "dosi"} in tutto`}</small>
      {o.dice && <small>Prova: {diceText(o.dice)}, {o.need === 1 ? "serve" : "servono"} {needText(o.need)} · ci riesci {Math.round(chance(o.dice, o.need) * 100)}%</small>}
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
