import { useEffect, useMemo, useRef, useState } from "react";

import { capital, search, TYPES, money } from "./data.js";
import { cost, emptyDraft, emptyPokemon, left, missing, moveLimit, pokemonRoom, step, toRequest, trainerRoom } from "./create.js";
import { FacePicker } from "./faces.jsx";
import { AGES, GOALS, HINTS, label, NATURES } from "./labels.js";
import { MoveCard, PkImage, PointRow, TypeTag } from "./parts.jsx";
import { rankLabel } from "./settings.js";

const STEPS = ["Chi sei", "Attributi", "Abilità", "Il tuo Pokémon", "Com'è fatto", "Acquisti", "Riepilogo"];
const PAGE = 30;

/** The draft stays on this device, so that a closed page loses nothing. */
function useDraft(matchId, rank) {
  const key = `pk-draft:${matchId}`;
  const [draft, setDraft] = useState(() => {
    const fresh = emptyDraft(GOALS[rank] ?? []);
    try {
      const old = JSON.parse(localStorage.getItem(key));
      return old?.trainer ? { ...fresh, ...old } : fresh;
    } catch {
      return fresh;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      /* private browsing: the draft lives as long as the page */
    }
  }, [key, draft]);
  const forget = () => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* nothing was stored */
    }
  };
  return [draft, setDraft, forget];
}

/** Guided creation of a trainer and their first Pokémon (docs/PIANO_POKEROLE.md, 3.2). */
export default function TrainerCreate({ matchId, campaignId, settings, table, fail, onCreated, onLeave, premade = false }) {
  const rank = settings.starting_rank;
  const [draft, setDraft, forget] = useDraft(matchId, rank);
  const [data, setData] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [saving, setSaving] = useState(false);
  const top = useRef(null);

  useEffect(() => {
    table.creation().then((d) => setData({ rules: d.rules, starters: d.starters.entries, shop: d.shop.entries }), fail);
  }, [table, fail]);
  // The chosen species with its moves; after a reload it comes back from the draft.
  useEffect(() => {
    if (!draft.species || chosen?.species.id === draft.species) return undefined;
    let live = true;
    table.starter(draft.species).then((c) => {
      if (!live) return;
      setChosen(c);
      setDraft((d) => (d.pokemon.moves.length || d.species !== c.species.id ? d : { ...d, pokemon: fromSuggestion(c) }));
    }, (err) => {
      if (!live) return;
      setDraft((d) => ({ ...d, species: null }));
      fail(err);
    });
    return () => {
      live = false;
    };
  }, [draft.species, chosen, table, fail, setDraft]);
  useEffect(() => {
    document.querySelector(".pk-steps .active")?.scrollIntoView?.({ block: "nearest", inline: "center" });
    top.current?.scrollIntoView?.({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [draft.step]);

  if (!data) return <p className="muted">Carico…</p>;
  if (!data.starters.length) return <><p>In questo gioco mancano ancora i Pokémon: chi lo gestisce deve prima caricare i dati.</p><button onClick={onLeave}>Indietro</button></>;

  const ready = chosen?.species.id === draft.species ? chosen : null;
  const problems = missing(draft, data.rules, rank, ready, data.shop);
  const at = draft.step;
  const goTo = (n) => setDraft((d) => ({ ...d, step: n }));
  const trainer = (patch) => setDraft((d) => ({ ...d, trainer: { ...d.trainer, ...patch } }));
  const pokemon = (patch) => setDraft((d) => ({ ...d, pokemon: { ...d.pokemon, ...patch } }));
  const ctx = { draft, setDraft, trainer, pokemon, data, rank, chosen: ready, campaignId, settings };
  const create = async () => {
    setSaving(true);
    try {
      let view = await table.create(toRequest(draft), draft.face);
      if (draft.face && !premade) view = await table.setFace(draft.face).catch(() => view);
      forget();
      onCreated(view);
    } catch (err) {
      fail(err);
      setSaving(false);
    }
  };
  const Body = [Who, Attributes, Skills, Choose, Growth, Shop, Summary][at];
  return (
    <div className="pk-create">
      <div className="row-actions">
        <button onClick={onLeave}>{premade ? "← Avventure" : "← Partita"}</button>
        <span className="muted">Rango {rankLabel(rank)}</span>
      </div>
      <ol className="pk-steps">
        {STEPS.map((s, i) => (
          <li key={s}><button aria-current={i === at ? "step" : undefined} className={i === at ? "active" : ""} onClick={() => goTo(i)}>{i + 1}. {s}{i < 6 && i !== at && !problems[i].length && (i !== 4 || ready) ? " ✓" : ""}</button></li>
        ))}
      </ol>
      <h2 ref={top} tabIndex={-1}>{STEPS[at]}</h2>
      <Body {...ctx} problems={problems} goTo={goTo} />
      <div className="pk-bar">
        <p role="status">{problems[at].join(" · ")}</p>
        <div className="row-actions">
          <button onClick={() => goTo(at - 1)} disabled={at === 0}>Indietro</button>
          {at < STEPS.length - 1
            ? <button className="primary" onClick={() => goTo(at + 1)}>Avanti</button>
            : <button className="primary" onClick={create} disabled={saving || problems.some((p) => p.length)}>{saving ? "Creo…" : "Crea l'allenatore"}</button>}
        </div>
      </div>
    </div>
  );
}

const fromSuggestion = ({ suggestion: { species: _, ...p } }) => p;

function NaturePicker({ value, onChange }) {
  return (
    <label className="pk-field"><span>Natura</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Scegli…</option>
        {Object.keys(NATURES).map((n) => <option key={n} value={n}>{capital(n)}</option>)}
      </select>
      <small>{value ? `${NATURES[value]}.` : "Il carattere: come reagisce alle cose."}</small>
    </label>
  );
}

function Who({ draft, setDraft, trainer, data, campaignId }) {
  const t = draft.trainer;
  const goal = (i, text) => trainer({ goals: t.goals.map((g, j) => (j === i ? text : g)) });
  return (
    <div className="pk-form">
      <label className="pk-field"><span>Nome</span><input value={t.name} onChange={(e) => trainer({ name: e.target.value })} maxLength={60} autoComplete="off" /></label>
      <label className="pk-field"><span>Idea</span>
        <input value={t.idea} onChange={(e) => trainer({ idea: e.target.value })} maxLength={120} placeholder="Per esempio: pescatore che sogna il mare aperto" />
        <small>Chi è, in poche parole: un lavoro, una passione, un sogno.</small>
      </label>
      <fieldset>
        <legend>Età</legend>
        <div className="pk-ages">
          {Object.entries(data.rules.ages).map(([k, a]) => (
            <label key={k} className={`card ${t.age === k ? "chosen" : ""}`}>
              <input type="radio" name="age" checked={t.age === k} onChange={() => trainer({ age: k })} />
              <span><strong>{AGES[k]}</strong><small className="muted">{a.attributes || a.social ? `+${a.attributes} attributi, +${a.social} sociali` : "Nessun punto in più"}</small></span>
            </label>
          ))}
        </div>
      </fieldset>
      <NaturePicker value={t.nature} onChange={(nature) => trainer({ nature })} />
      <FacePicker campaignId={campaignId} value={draft.face ?? null} name={t.name} onChange={(face) => setDraft((d) => ({ ...d, face }))} />
      <label className="pk-field"><span>Storia (facoltativa)</span><textarea rows={4} value={t.background} onChange={(e) => trainer({ background: e.target.value })} maxLength={2000} placeholder="Da dove viene, cosa cerca, chi ha lasciato a casa" /></label>
      <fieldset>
        <legend>Traguardi</legend>
        <p className="muted">Quando li raggiungi tutti, sali di rango. Puoi cambiarli.</p>
        {t.goals.map((g, i) => (
          <div key={i} className="pk-goal">
            <input value={g} onChange={(e) => goal(i, e.target.value)} maxLength={160} aria-label={`Traguardo ${i + 1}`} />
            <button type="button" onClick={() => trainer({ goals: t.goals.filter((_, j) => j !== i) })} aria-label={`Togli il traguardo ${i + 1}`}>×</button>
          </div>
        ))}
        {t.goals.length < 8 && <button type="button" onClick={() => trainer({ goals: [...t.goals, ""] })}>Aggiungi un traguardo</button>}
      </fieldset>
    </div>
  );
}

/** A group of traits sharing the same points. */
export function PointGroup({ title, kind, spent, start, onChange, keys }) {
  const n = left(kind, spent);
  return (
    <fieldset className="pk-points">
      <legend>{title}</legend>
      <p className={`pk-left ${n === 0 ? "done" : n < 0 ? "warn-text" : ""}`}>{n === 0 ? "Punti distribuiti" : n > 0 ? `${n === 1 ? "Resta 1 punto" : `Restano ${n} punti`}` : `${-n} di troppo`}</p>
      {(keys ?? [["", Object.keys(kind.room)]]).map(([name, list]) => (
        <div key={name}>
          {name && <h4>{name}</h4>}
          {list.map((k) => (
            <PointRow key={k} name={label(k)} hint={HINTS[k]} base={typeof start === "number" ? start : start[k]} spent={spent[k] ?? 0} room={kind.room[k]}
              canAdd={n > 0 && (spent[k] ?? 0) < kind.room[k]} onStep={(d) => onChange(step(kind, spent, k, d))} />
          ))}
        </div>
      ))}
    </fieldset>
  );
}

function Attributes({ draft, trainer, data, rank }) {
  const t = draft.trainer;
  const room = trainerRoom(data.rules, rank, t.age);
  const at = (k) => 1 + (t.attributes[k] ?? 0);
  return (
    <>
      <p>Avrai <strong>{data.rules.human.hp + at("vitalita")} PS</strong> e <strong>{at("percezione") + 3} punti Volontà</strong>.</p>
      <div className="pk-columns">
        <PointGroup title="Attributi" kind={room.attributes} spent={t.attributes} start={1} onChange={(attributes) => trainer({ attributes })} />
        <PointGroup title="Attributi sociali" kind={room.social} spent={t.social} start={1} onChange={(social) => trainer({ social })} />
      </div>
    </>
  );
}

function Skills({ draft, trainer, data, rank }) {
  const kind = trainerRoom(data.rules, rank, draft.trainer.age).skills;
  return (
    <>
      <p className="muted">Quando provi qualcosa tiri un attributo più un'abilità. Al tuo rango: al massimo {data.rules.ranks[rank].skill_limit} per abilità.</p>
      <PointGroup title="Abilità" kind={kind} spent={draft.trainer.skills} start={0} keys={Object.entries(data.rules.trainer_skills)} onChange={(skills) => trainer({ skills })} />
    </>
  );
}

function Choose({ draft, setDraft, data, chosen, campaignId, settings, goTo }) {
  const regions = useMemo(() => [...new Set(data.starters.map((s) => s.region))], [data.starters]);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  // The region of the story, when it is one of the rulebook's.
  const [region, setRegion] = useState(() => regions.find((r) => r.toLowerCase() === settings.region.trim().toLowerCase()) ?? "");
  const [shown, setShown] = useState(PAGE);
  const found = useMemo(() => search(data.starters, query, { types: type, region }), [data.starters, query, type, region]);
  useEffect(() => setShown(PAGE), [found]);
  const pick = (id) => {
    if (id !== draft.species) setDraft((d) => ({ ...d, species: id, pokemon: emptyPokemon() }));
  };
  return (
    <>
      {draft.species && (chosen ? (
        <div className="card pk-chosen">
          <PkImage campaignId={campaignId} sha={chosen.species.portrait} alt={chosen.species.full_name} type={chosen.species.types[0]} />
          <div>
            <h3>{chosen.species.full_name}</h3>
            <span className="pk-types">{chosen.species.types.map((t) => <TypeTag key={t} type={t} />)}</span>
            <p>{chosen.species.description}</p>
            <p className="muted">Conosce {chosen.moves.length} mosse al tuo rango. {chosen.abilities.map((a) => a.name).join(", ")}.</p>
            <button className="primary" onClick={() => goTo(4)}>Scelgo te</button>
          </div>
        </div>
      ) : <p className="muted">Carico il Pokémon…</p>)}
      <p className="muted">Questi sono i consigliati dal manuale per cominciare. Avrà il tuo stesso rango. Se ne vuoi un altro, chiedilo a chi gestisce il gioco.</p>
      <div className="pk-filters">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome o numero" aria-label="Cerca" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo"><option value="">Tutti i tipi</option>{TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select>
        <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Regione"><option value="">Tutte le regioni</option>{regions.map((r) => <option key={r} value={r}>{r}</option>)}</select>
        <span className="muted">{found.length} Pokémon</span>
      </div>
      <div className="pk-grid">
        {found.slice(0, shown).map((s) => (
          <button key={s.id} className={`card card-btn ${s.id === draft.species ? "chosen" : ""}`} aria-pressed={s.id === draft.species} onClick={() => { pick(s.id); document.querySelector(".pk-create h2")?.scrollIntoView(); }}>
            <PkImage campaignId={campaignId} sha={s.portrait} alt="" type={s.types[0]} />
            <span className="pk-name"><strong>{s.name}</strong></span>
            <span className="pk-types">{s.types.map((t) => <TypeTag key={t} type={t} />)}</span>
          </button>
        ))}
      </div>
      {found.length > shown && <button onClick={() => setShown(shown + PAGE)}>Mostra altri {Math.min(PAGE, found.length - shown)}</button>}
      {!found.length && <p className="muted">Nessun Pokémon con questi filtri.</p>}
    </>
  );
}

function Growth({ draft, pokemon, setDraft, data, rank, chosen, goTo }) {
  if (!chosen) return <><p>Prima scegli il tuo Pokémon.</p><button onClick={() => goTo(3)}>Scegli</button></>;
  const p = draft.pokemon;
  const s = chosen.species;
  const room = pokemonRoom(data.rules, rank, s);
  const limit = moveLimit(s, p, chosen.moves.length);
  const base = Object.fromEntries(Object.entries(s.attributes).map(([k, [v]]) => [k, v]));
  const toggle = (id) => pokemon({ moves: p.moves.includes(id) ? p.moves.filter((m) => m !== id) : [...p.moves, id] });
  return (
    <>
      <p>I punti di {s.name} sono già distribuiti: puoi andare avanti così, oppure cambiarli.</p>
      <div className="row-actions">
        <button onClick={() => pokemon({ ...fromSuggestion(chosen), nickname: p.nickname })}>Rimetti i consigliati</button>
        <button onClick={() => setDraft((d) => ({ ...d, pokemon: { ...emptyPokemon(), nickname: p.nickname, nature: p.nature } }))}>Parti da zero</button>
      </div>
      <div className="pk-form">
        <label className="pk-field"><span>Soprannome (facoltativo)</span><input value={p.nickname} onChange={(e) => pokemon({ nickname: e.target.value })} maxLength={40} autoComplete="off" /></label>
        <NaturePicker value={p.nature} onChange={(nature) => pokemon({ nature })} />
      </div>
      <h3>Mosse ({p.moves.length} su {limit})</h3>
      <p className="muted">Ne conosce al massimo Percezione + 3.</p>
      <div className="cards">
        {chosen.moves.map((m) => <MoveCard key={m.id} m={m} campaignId={campaignId} picked={p.moves.includes(m.id)} onPick={() => toggle(m.id)} disabled={!p.moves.includes(m.id) && p.moves.length >= limit} />)}
      </div>
      <div className="pk-columns">
        <PointGroup title="Attributi" kind={room.attributes} spent={p.attributes} start={base} onChange={(attributes) => pokemon({ attributes })} />
        <PointGroup title="Attributi sociali" kind={room.social} spent={p.social} start={1} onChange={(social) => pokemon({ social })} />
      </div>
      <PointGroup title="Abilità" kind={room.skills} spent={p.skills} start={0} keys={Object.entries(data.rules.pokemon_skills)} onChange={(skills) => pokemon({ skills })} />
    </>
  );
}

function Shop({ draft, setDraft, data }) {
  const [query, setQuery] = useState("");
  const rest = data.rules.money - cost(draft.purchases, data.shop);
  // What can never be bought at the start would only be in the way.
  const items = search(data.shop.filter((i) => i.price <= data.rules.money), query);
  const set = (id, qty) => setDraft((d) => {
    const { [id]: _, ...others } = d.purchases;
    return { ...d, purchases: qty > 0 ? { ...others, [id]: Math.min(qty, 50) } : others };
  });
  return (
    <>
      <p className={rest < 0 ? "warn-text" : ""}>Ti restano <strong>{money(rest)}</strong> su {money(data.rules.money)}. Quello che non spendi lo tieni.</p>
      <div className="pk-filters"><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca uno strumento" aria-label="Cerca uno strumento" /></div>
      <div className="pk-rows">
        {items.map((i) => {
          const n = draft.purchases[i.id] ?? 0;
          return (
            <div key={i.id} className={`card pk-item ${n ? "chosen" : ""}`}>
              <span className="pk-name"><strong>{i.name}</strong><small className="muted">{money(i.price)}{i.effect && ` · ${i.effect}`}</small><small>{i.description}</small></span>
              <span className="pk-qty">
                <button onClick={() => set(i.id, n - 1)} disabled={!n} aria-label={`Togli ${i.name}`}>−</button>
                <b>{n}</b>
                <button onClick={() => set(i.id, n + 1)} disabled={i.price > rest || n >= 50} aria-label={`Aggiungi ${i.name}`}>+</button>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Summary({ draft, data, chosen, campaignId, problems, goTo }) {
  const { trainer: t, pokemon: p } = draft;
  const bought = Object.entries(draft.purchases).map(([id, n]) => `${data.shop.find((i) => i.id === id)?.name ?? id} ×${n}`);
  const todo = problems.map((list, i) => [i, list]).filter(([, list]) => list.length);
  const list = (o) => Object.entries(o).map(([k, v]) => `${label(k)} ${v}`).join(", ");
  return (
    <div className="pk-entry">
      {todo.length > 0 && (
        <section>
          <h3>Manca ancora</h3>
          {todo.map(([i, l]) => <p key={i}><button className="link-btn" onClick={() => goTo(i)}>{STEPS[i]}</button>: {l.join("; ")}</p>)}
        </section>
      )}
      <section>
        <h3>{t.name || "Senza nome"}</h3>
        <p>{[t.idea, AGES[t.age], t.nature && `Natura ${capital(t.nature)}`].filter(Boolean).join(" · ")}</p>
        <p className="muted">Punti in più: {list({ ...t.attributes, ...t.social }) || "nessuno"}. Abilità: {list(t.skills) || "nessuna"}.</p>
      </section>
      {chosen && (
        <section className="pk-chosen">
          <PkImage campaignId={campaignId} sha={chosen.species.portrait} alt={chosen.species.full_name} type={chosen.species.types[0]} />
          <div>
            <h3>{p.nickname || chosen.species.full_name}</h3>
            <p>{[p.nickname && chosen.species.full_name, p.nature && `Natura ${capital(p.nature)}`].filter(Boolean).join(" · ")}</p>
            <p className="muted">Mosse: {p.moves.map((id) => chosen.moves.find((m) => m.id === id)?.name ?? id).join(", ") || "nessuna"}.</p>
          </div>
        </section>
      )}
      <section>
        <h3>Borsa</h3>
        <p>{bought.join(", ") || "Niente"}. Soldi: {money(data.rules.money - cost(draft.purchases, data.shop))}.</p>
      </section>
      <p className="muted">Finché la storia non comincia puoi cancellare l'allenatore e rifarlo.</p>
    </div>
  );
}
