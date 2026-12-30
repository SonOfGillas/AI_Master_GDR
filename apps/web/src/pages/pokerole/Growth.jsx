import { useCallback, useEffect, useState } from "react";

import { capital, search } from "./data.js";
import { bySource, freeRoom, fresh, gains, none, over, plus, tooMany, unspent } from "./growth.js";
import { GOALS } from "./labels.js";
import { MoveCard, PkImage, TypeTag } from "./parts.jsx";
import { rankLabel } from "./settings.js";
import { PointGroup } from "./TrainerCreate.jsx";
import "./growth.css";

const FEW = 6;
const points = (n) => (n === 1 ? "1 punto" : `${n} punti`);

/** From one form to the next. `live`: it happens now, once; otherwise the two stand side by side. */
export function EvolutionScene({ e, campaignId, live = false }) {
  const face = (x, name) => <PkImage campaignId={campaignId} sha={x.portrait} alt={x.name} type={x.types[0]} className={name} />;
  if (live) return <div className="pk-evolving" role="img" aria-label={`${e.name}: da ${e.from.name} a ${e.to.name}`}>{face(e.from, "old")}{face(e.to, "new")}<i /></div>;
  return (
    <div className="pk-evolved">
      <figure>{face(e.from)}<figcaption>{e.from.name}</figcaption></figure>
      <span aria-hidden="true">→</span>
      <figure>{face(e.to)}<figcaption><strong>{e.to.name}</strong></figcaption></figure>
    </div>
  );
}

/**
 * What a Pokémon can become (docs/PIANO_POKEROLE.md, 3.6): what its training points buy, with the price, and
 * where it cannot, the reason. `p` is its sheet. Every action answers with the page as it is then.
 */
export default function Growth({ p, table, campaignId, readOnly, onDone }) {
  const [g, setG] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [evolved, setEvolved] = useState(null);
  const load = useCallback(() => table.growth(p.id).then(setG, (err) => setNotice(err.message)), [table, p.id]);
  useEffect(() => {
    load();
  }, [load]);
  const grow = async (body, sure) => {
    if (busy || (sure && !window.confirm(sure))) return;
    setBusy(true);
    setNotice("");
    const before = { name: p.species.name, types: p.species.types, portrait: p.species.portrait };
    try {
      setG(await table.grow(p.id, body));
      const now = await onDone();
      if (body.do === "evolve" && now) setEvolved({ name: p.name, from: before, to: { name: now.species.name, types: now.species.types, portrait: now.species.portrait } });
    } catch (err) {
      setNotice(err.message);
      if (err.status === 409) await load();
    } finally {
      setBusy(false);
    }
  };
  if (!g) return <section className="pk-growth"><h3>Crescita</h3><p className="muted">{notice || "Carico…"}</p></section>;
  const ctx = { g, p, busy: busy || readOnly, grow, campaignId };
  return (
    <section className="pk-growth" id="crescita" aria-busy={busy}>
      <h3>Crescita</h3>
      <p className="pk-xp"><strong>{g.points}</strong> {g.points === 1 ? "Punto Allenamento" : "Punti Allenamento"}<small>Si guadagnano lottando, e con «Allenati» nella storia.</small></p>
      {g.gap > 0 && <p className="pk-alert">{g.gap === 1 ? `È più forte di te: in lotta ${p.name} ti ascolta solo se la sua Lealtà lo convince, round per round.` : `È troppo più forte di te: in lotta ${p.name} fa di testa sua, e non si allena.`} Sali di rango per farti ascoltare.</p>}
      {notice && <p className="pk-alert" role="alert">{notice}</p>}
      {evolved && (
        <div className="pk-grow-card shine" role="status">
          <EvolutionScene e={evolved} campaignId={campaignId} live />
          <p className="pk-late"><strong>{evolved.name} è diventato {evolved.to.name}!</strong></p>
          <button onClick={() => setEvolved(null)}>Continua</button>
        </div>
      )}
      <Ways {...ctx} />
      {g.rank && <RankUp key={`${g.rank.to}/${g.points}`} {...ctx} />}
      {!g.rank && <p className="muted">È al rango più alto.</p>}
      <Lessons {...ctx} table={table} campaignId={campaignId} />
      <Retrain key={`${g.retrain.free}/${g.points}`} {...ctx} />
    </section>
  );
}

function Ways({ g, p, busy, grow, campaignId }) {
  return (
    <>
      {g.evolve.map((w) => (
        <div key={w.form} className={`pk-grow-card pk-way ${w.ok ? "shine" : ""}`}>
          {w.name
            ? <PkImage campaignId={campaignId} sha={w.portrait} alt={w.name} type={w.types[0]} />
            : <span className="pk-image unknown" role="img" aria-label="Una forma mai vista">?</span>}
          <div>
            <h4>{w.name ? `Si evolve in ${w.name}` : "Si evolve in qualcuno che non hai mai visto"}</h4>
            {w.name && <span className="pk-types">{w.types.map((t) => <TypeTag key={t} type={t} />)}</span>}
            <ul className="pk-needs">
              {w.needs.map((n, i) => <li key={i} className={n.ok ? "ok" : ""}><span aria-label={n.ok ? "fatto" : "manca"}>{n.ok ? "✓" : "○"}</span> {capital(n.text)}{n.hint && <small className="muted">{n.hint}</small>}</li>)}
            </ul>
            {w.ok && <button className="primary" disabled={busy} onClick={() => grow({ do: "evolve", form: w.form }, `${p.name} si evolve?${w.cost ? ` Costa ${points(w.cost)}.` : ""}${w.uses ? ` Usa: ${w.uses}.` : ""} Non si torna indietro.`)}>Fai evolvere {p.name}</button>}
          </div>
        </div>
      ))}
    </>
  );
}

/** Points to give out, already given: one confirms, or changes them. `start`: the values without them. */
function Spread({ kinds, spent, start, onChange, open }) {
  const from = (k) => Object.fromEntries(Object.keys(kinds[k].room).map((name) => [name, start[k][name] ?? 0]));
  if (!open) {
    const rows = [["Attributi", spent.attributes], ["Attributi sociali", spent.social], ["Abilità", spent.skills]].filter(([, x]) => Object.keys(x).length);
    return rows.length ? <dl className="pk-stats wide">{rows.map(([name, x]) => <div key={name}><dt>{name}</dt><dd>{gains(x)}</dd></div>)}</dl> : null;
  }
  return (
    <>
      <div className="pk-columns">
        <PointGroup title="Attributi" kind={kinds.attributes} spent={spent.attributes} start={from("attributes")} onChange={(attributes) => onChange({ ...spent, attributes })} />
        <PointGroup title="Attributi sociali" kind={kinds.social} spent={spent.social} start={from("social")} onChange={(social) => onChange({ ...spent, social })} />
      </div>
      <PointGroup title="Abilità" kind={kinds.skills} spent={spent.skills} start={from("skills")} onChange={(skills) => onChange({ ...spent, skills })} />
    </>
  );
}

function RankUp({ g, p, busy, grow, campaignId }) {
  const r = g.rank;
  const kinds = fresh(r, g.spent);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(() => over(r.suggestion, g.spent));
  const [picked, setPicked] = useState(r.suggestion.learn);
  if (r.why) {
    return <div className="pk-grow-card"><h4>Rango {rankLabel(r.to)}</h4><p className="muted">Costa {points(r.cost)}. {capital(r.why)}.</p></div>;
  }
  const spread = plus(g.spent, more);
  const room = freeRoom(g, spread);
  const cards = r.free.flatMap((id) => g.lessons.find((l) => l.id === id) ?? []);
  const problems = [...unspent(kinds, more), ...(picked.length < room ? [`Mosse: ne può imparare ancora ${room - picked.length === 1 ? "una" : room - picked.length}, gratis`] : picked.length > room ? [`Mosse: ${picked.length - room === 1 ? "una" : picked.length - room} di troppo`] : [])];
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="pk-grow-card shine">
      <h4>Può salire al rango {rankLabel(r.to)}</h4>
      <p>{open ? "Distribuisci i punti nuovi. Quelli che ha già restano." : "I punti nuovi sono già distribuiti: conferma così, oppure scegli tu."}</p>
      <Spread kinds={kinds} spent={more} start={p.stats} onChange={setMore} open={open} />
      {room > 0 && <p><strong>Impara gratis {room === 1 ? "una mossa" : `${room} mosse`}:</strong> {picked.map((id) => cards.find((c) => c.id === id)?.name ?? id).join(", ") || "da scegliere"}.</p>}
      {open && room > 0 && <div className="cards">{cards.map((m) => <MoveCard key={m.id} m={m} campaignId={campaignId} picked={picked.includes(m.id)} onPick={() => toggle(m.id)} disabled={!picked.includes(m.id) && picked.length >= room} />)}</div>}
      {problems.length > 0 && <p className="warn-text" role="status">{problems.join(" · ")}</p>}
      <div className="row-actions">
        <button className="primary" disabled={busy || problems.length > 0} onClick={() => grow({ do: "raise", spread, learn: picked })}>Sali di rango ({points(r.cost)})</button>
        <button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Chiudi" : "Scelgo io"}</button>
      </div>
    </div>
  );
}

function Lessons({ g, p, busy, grow, table, campaignId }) {
  const [out, setOut] = useState("");
  const [machine, setMachine] = useState(null);
  const [said, setSaid] = useState("");
  const full = g.moves.known.length >= g.moves.limit;
  const nameOf = (id) => p.moves.find((m) => m.id === id)?.name ?? id;
  const groups = bySource(g.lessons);
  const open = async (item) => {
    if (machine?.item === item) return setMachine(null);
    try {
      const m = await table.growth(p.id, item);
      setSaid("");
      return setMachine({ item, ...m });
    } catch (err) {
      return setSaid(err.message);
    }
  };
  const learn = (l) => {
    // What is lost for good is said before, not after.
    const loses = [...new Set([out, l.source === "limiti" ? g.moves.beyond : null].filter(Boolean))].map(nameOf);
    const gone = machine?.machine?.once && l.item ? machine.machine.name : null;
    const sure = loses.length || gone ? `${p.name} impara ${l.name} (${points(l.cost)})${loses.length ? ` e dimentica ${loses.join(" e ")}` : ""}${gone ? `. ${gone} si consuma` : ""}. Va bene?` : null;
    return grow({ do: "learn", move: l.id, forget: out || null, machine: l.item ?? null }, sure).then(() => { setOut(""); setMachine(null); });
  };
  return (
    <details className="pk-grow-card pk-fold">
      <summary><h4>Impara una mossa</h4><small className="muted">Ne conosce {g.moves.known.length} su {g.moves.limit}</small></summary>
      <div className="pk-fold-body">
      {(full || g.moves.known.length > 1) && (
        <label className="pk-field"><span>{full ? "È al completo: quale dimentica?" : "Dimenticarne una (facoltativo)"}</span>
          <select value={out} onChange={(e) => setOut(e.target.value)}>
            <option value="">{full ? "Scegli una mossa…" : "Nessuna"}</option>
            {g.moves.known.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
          </select>
        </label>
      )}
      {out && g.moves.known.length > 1 && <button className="danger-text" disabled={busy} onClick={() => grow({ do: "forget", move: out }, `${p.name} dimentica ${nameOf(out)}, senza impararne un'altra?`).then(() => setOut(""))}>Dimentica soltanto {nameOf(out)}</button>}
      {groups.map((x) => x.closed
        ? <p key={x.source} className="muted">{x.title}: può imparare una mossa di un rango più alto. {capital(x.closed)}.</p>
        : <MoveList key={x.source} title={x.title} hint={HINTS[x.source]} list={x.lessons} campaignId={campaignId} busy={busy} choose={full && !out && !(x.source === "limiti" && g.moves.beyond)} onLearn={learn} />)}
      {g.machines.length > 0 && (
        <>
          <h4>Con una macchina</h4>
          <div className="row-actions">{g.machines.map((m) => <button key={m.item} aria-expanded={machine?.item === m.item} onClick={() => open(m.item)}>{m.name}{m.once ? " (una volta sola)" : ""}</button>)}</div>
          {said && <p className="warn-text">{said}</p>}
          {machine?.machine && !machine.machine.once && <p className="muted">{machine.machine.open ? "Una MT insegna sempre la stessa mossa: quella che scegli la prima volta." : ""}{machine.machine.bound?.length ? ` ${machine.machine.open ? "Un'altra che hai insegna" : "Questa MT insegna"} ${machine.machine.bound.join(", ")}.` : ""}</p>}
          {machine && <MoveList key={machine.item} list={machine.lessons} campaignId={campaignId} busy={busy} choose={full && !out} onLearn={learn} />}
        </>
      )}
      {!groups.length && !g.machines.length && <p className="muted">Conosce già tutto quello che può imparare.</p>}
      </div>
    </details>
  );
}

const HINTS = { limiti: "Mosse di un rango più alto del suo. Ne può tenere una sola per volta.", passato: "Le sapeva la forma di prima, la sua di adesso no." };

/** `choose`: one of those it knows has to be picked first, to make room. */
function MoveList({ title, hint, list, campaignId, busy, choose, onLearn }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const found = search(list, query);
  const shown = all ? found : found.slice(0, FEW);
  return (
    <>
      {title && <h4>{title}</h4>}
      {hint && <p className="muted">{hint}</p>}
      {list.length > 12 && <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca una mossa" aria-label="Cerca una mossa" />}
      {!found.length && <p className="muted">Nessuna mossa.</p>}
      <div className="cards">
        {shown.map((m) => (
          <MoveCard key={m.id} m={m} campaignId={campaignId}>
            {m.why ? <p className="muted">{capital(m.why)}.</p> : <button type="button" disabled={busy || choose} onClick={() => onLearn(m)}>{choose ? "Prima scegli quale dimentica" : `Impara (${points(m.cost)})`}</button>}
          </MoveCard>
        ))}
      </div>
      {found.length > shown.length && <button onClick={() => setAll(true)}>Mostra altre {found.length - shown.length}</button>}
    </>
  );
}

function Retrain({ g, p, busy, grow }) {
  const r = g.retrain;
  const [spread, setSpread] = useState(r.free ? r.suggestion : g.spent);
  const [drop, setDrop] = useState([]);
  const kinds = { attributes: { points: r.points.attributes, room: r.room.attributes }, social: { points: r.points.social, room: r.room.social }, skills: { points: r.points.skills, room: r.room.skills } };
  const base = (k) => Object.fromEntries(Object.entries(p.stats[k]).map(([name, n]) => [name, n - (g.spent[k][name] ?? 0)]));
  const due = tooMany(g, spread);
  const enough = g.points >= r.cost;
  const problems = [...unspent(kinds, spread), ...(due > drop.length ? [`Con questa Percezione deve dimenticare ${due === 1 ? "una mossa" : `${due} mosse`}`] : [])];
  return (
    <details className="pk-grow-card pk-fold" open={r.free || undefined}>
      <summary><h4>Rifai i punti</h4><small className="muted">{r.free ? "Gratis, una volta, dopo l'evoluzione" : `Costa ${points(r.cost)}`}</small></summary>
      {!enough ? <p className="muted">Ne ha {g.points}. Con un nuovo allenamento distribuisce da capo tutti i suoi punti.</p> : (
        <div className="pk-fold-body">
          <p>Tutti i suoi punti si possono spostare. Le mosse restano.</p>
          <div className="row-actions">
            <button onClick={() => setSpread(r.suggestion)}>Metti i consigliati</button>
            <button onClick={() => setSpread(g.spent)}>Come adesso</button>
            <button onClick={() => setSpread(none())}>Da zero</button>
          </div>
          <Spread kinds={kinds} spent={spread} start={{ attributes: base("attributes"), social: base("social"), skills: base("skills") }} onChange={setSpread} open />
          {due > 0 && (
            <div className="chips" role="group" aria-label="Mosse da dimenticare">
              {g.moves.known.map((id) => <button key={id} type="button" className={`chip ${drop.includes(id) ? "chosen" : ""}`} aria-pressed={drop.includes(id)} onClick={() => setDrop(drop.includes(id) ? drop.filter((x) => x !== id) : [...drop, id])}>{p.moves.find((m) => m.id === id)?.name ?? id}</button>)}
            </div>
          )}
          {problems.length > 0 && <p className="warn-text" role="status">{problems.join(" · ")}</p>}
          <button className="primary" disabled={busy || problems.length > 0} onClick={() => grow({ do: "retrain", spread, forget: due > 0 ? drop : [] }, r.free ? null : `Distribuisci così i punti di ${p.name}? Costa ${points(r.cost)}.`)}>Conferma{r.free ? "" : ` (${points(r.cost)})`}</button>
        </div>
      )}
    </details>
  );
}

// ---------- the trainer ----------

const GOALS_MAX = 8;
const NEEDED = 3;

/** A goal the Master proposes from what this player has done: theirs to take or leave. */
export function GoalOffer({ offer, full, busy, onAnswer }) {
  return (
    <section className="pk-ask pk-goal-offer" aria-label="Un nuovo traguardo">
      <p><small className="muted">Il Master ti propone un traguardo</small><strong>{offer.text}</strong></p>
      {offer.why && <p className="muted">{offer.why}</p>}
      <div className="row-actions">
        <button className="primary" disabled={busy || full} onClick={() => onAnswer(true)}>Accetto</button>
        <button disabled={busy} onClick={() => onAnswer(false)}>No, grazie</button>
      </div>
      <small className="muted">{full ? `Hai già ${GOALS_MAX} traguardi: per accettarlo devi prima raggiungerli e salire di rango.` : "Conta per salire di rango, al posto di uno qualunque dei tuoi: accettarlo non allunga la strada."}</small>
    </section>
  );
}

/** Below the trainer's goals: a new one, those the story suggests, and the new rank once all are reached. */
export function TrainerGrowth({ me, table, run, refresh }) {
  const [t, setT] = useState(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const state = `${me.rank}/${me.goals.length}/${me.goals_done.length}`;
  useEffect(() => {
    table.trainerGrowth().then(setT, () => {});
  }, [table, state]);
  const add = (goal) => run((x) => x.addGoal(goal)).then((ok) => ok && setText(""));
  const ideas = (t?.ideas ?? []).filter((i) => !me.goals.includes(i));
  const missing = me.goals.length > me.goals_done.length;
  return (
    <div className="pk-growth">
      {me.goal_offer && <GoalOffer offer={me.goal_offer} full={me.goals.length >= GOALS_MAX} onAnswer={(yes) => run((x) => x.answerGoal(me.goal_offer.text, yes))} />}
      {me.goals.length < GOALS_MAX && (
        <form className="pk-goal-add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(text.trim()); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={160} placeholder="Un nuovo traguardo" aria-label="Un nuovo traguardo" />
          <button disabled={!text.trim()}>Aggiungi</button>
        </form>
      )}
      {ideas.length > 0 && me.goals.length < GOALS_MAX && (
        <>
          <p className="muted">Dalla storia, se ti piacciono:</p>
          <div className="chips">{ideas.map((i) => <button key={i} type="button" className="chip" onClick={() => add(i)}>+ {i}</button>)}</div>
        </>
      )}
      {t?.step && (t.step.why
        ? <p className="muted">Per salire al rango {rankLabel(t.step.to)}: {t.step.why}.{missing ? " Spunta un traguardo quando l'hai raggiunto." : ""}</p>
        : (
          <div className="pk-grow-card shine">
            <h4>Puoi salire al rango {rankLabel(t.step.to)}</h4>
            {open ? <Promotion me={me} t={t} table={table} onClose={() => setOpen(false)} onDone={refresh} /> : <button className="primary" onClick={() => setOpen(true)}>Sali di rango</button>}
          </div>
        ))}
      {t?.past_goals.length > 0 && <details className="pk-log"><summary>Traguardi dei ranghi passati ({t.past_goals.length})</summary><ul>{t.past_goals.map((g, i) => <li key={i}>{g}</li>)}</ul></details>}
    </div>
  );
}

function Promotion({ me, t, table, onClose, onDone }) {
  const kinds = fresh(t.step, t.spent);
  const [more, setMore] = useState(none);
  const [goals, setGoals] = useState(() => {
    // Those left behind come first: one may still care about them, or cross them out.
    const kept = t.unreached ?? [];
    const list = [...new Set([...kept, ...(t.ideas ?? []), ...(GOALS[t.step.to] ?? [])])].slice(0, Math.max(NEEDED, kept.length));
    return [...list, ...Array.from({ length: NEEDED - list.length }, () => "")];
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const written = goals.map((g) => g.trim()).filter(Boolean);
  const problems = [...unspent(kinds, more), ...(written.length < NEEDED ? [`Scrivi almeno ${NEEDED} traguardi`] : [])];
  const go = async () => {
    setBusy(true);
    setNotice("");
    try {
      await table.promote({ spread: plus(t.spent, more), goals: written });
      await onDone();
      onClose();
    } catch (err) {
      setNotice(err.message);
      setBusy(false);
    }
  };
  return (
    <>
      <p>Distribuisci i punti nuovi: quelli che hai già restano.</p>
      <Spread kinds={kinds} spent={more} start={me.stats} onChange={setMore} open />
      <fieldset className="pk-points">
        <legend>Nuovi traguardi</legend>
        <p className="muted">Almeno {NEEDED}, adatti al nuovo rango: puoi cambiarli. Quando li raggiungi tutti, sali ancora.</p>
        {goals.map((g, i) => <input key={i} value={g} maxLength={160} aria-label={`Traguardo ${i + 1}`} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? e.target.value : x)))} />)}
        {goals.length < GOALS_MAX && <button type="button" onClick={() => setGoals([...goals, ""])}>Aggiungi un traguardo</button>}
      </fieldset>
      {notice && <p className="pk-alert" role="alert">{notice}</p>}
      {problems.length > 0 && <p className="warn-text" role="status">{problems.join(" · ")}</p>}
      <div className="row-actions">
        <button className="primary" disabled={busy || problems.length > 0} onClick={go}>Sali al rango {rankLabel(t.step.to)}</button>
        <button onClick={onClose}>Non ora</button>
      </div>
    </>
  );
}

