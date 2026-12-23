import { useEffect, useMemo, useRef, useState } from "react";

import { api } from "../api.js";
import { go } from "../router.js";

// Custom characters (Riccardo, 21/12/2026): the rulebook's creation, step by step. The server rolls the
// dice once and checks every total; this page only collects the choices and shows its preview.

const STEPS = ["Inizio", "Caratteristiche", "Occupazione", "Interessi", "Retroscena", "Riepilogo"];
const METHOD_LABEL = {
  roll: ["Tira i dadi", "Come nel manuale: i dadi decidono, una volta sola."],
  point_buy: ["Distribuisci i punti", "Un totale di punti da dividere come vuoi tra le caratteristiche."],
  fixed_set: ["Valori fissi", "Una serie di valori già pronta: scegli dove mettere ciascuno."],
};

const GENERIC = /\((speciali[sz]ations?|any|qualsiasi)\)/i;
const baseOf = (name) => name.replace(/\s*\(.*$/, "").trim();
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** The catalogue entry for an occupation skill: "Fighting" and "Art and Craft (any)" are generic ones. */
function catalogFor(skills, name) {
  return (
    skills.find((s) => norm(s.nome) === norm(name)) ??
    skills.find((s) => GENERIC.test(s.nome) && norm(baseOf(s.nome)) === norm(baseOf(name)))
  );
}
const specified = (name) => /\([^)]*\S[^)]*\)$/.test(name) && !GENERIC.test(name);
const needsSpec = (skills, name) => !specified(name) && (GENERIC.test(name) || !!(catalogFor(skills, name) && GENERIC.test(catalogFor(skills, name).nome)));
const label = (skills, name) => {
  const c = catalogFor(skills, name);
  if (!c?.nome_it) return name;
  const spec = name.match(/\(([^)]+)\)/)?.[1];
  return spec && !GENERIC.test(name) && GENERIC.test(c.nome) ? `${c.nome_it} (${spec})` : c.nome_it;
};

/** Base value of a skill: a number, or "DEX/2", "EDU", "INT*2" over the characteristics. */
function baseValue(skills, name, chars) {
  const b = catalogFor(skills, name)?.base;
  if (b == null) return null;
  if (/^\d+$/.test(b)) return Number(b);
  const m = b.trim().match(/^([A-Za-z]+)\s*(?:([/*])\s*(\d+))?$/);
  const v = m && chars?.[m[1].toLowerCase()];
  if (typeof v !== "number") return null;
  return m[2] === "/" ? Math.floor(v / Number(m[3])) : m[2] === "*" ? v * Number(m[3]) : v;
}

export default function CreateCharacterPage({ campaignId, matchId = null, fail }) {
  // From a match one goes back to it, to sit down with the new character.
  const back = matchId ? `/match/${matchId}` : `/campaign/${campaignId}`;
  const [info, setInfo] = useState(null);
  const [step, setStep] = useState(0);
  const [ch, setCh] = useState({ occupation_points: {}, personal_points: {}, texts: {}, age_deduct: {}, characteristics: {} });
  const [slots, setSlots] = useState({}); // occupation slot id -> chosen skill name
  const [extra, setExtra] = useState([]); // specializations added for personal interests
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [start, setStart] = useState({ method: "", age: 25 });

  const load = async () => {
    try {
      const i = await api.creation(campaignId);
      setInfo(i);
      if (i.draft && step === 0) setStep(1);
    } catch (err) {
      fail(err);
    }
  };
  useEffect(() => {
    load();
  }, [campaignId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rules = info?.rules;
  const skills = info?.skills ?? [];
  const occ = rules?.occupations.find((o) => o.name === ch.occupation);

  // The occupation skills the player took, from its slots; a generic one counts once it has a specialization.
  const occupationSkills = useMemo(() => {
    if (!occ) return [];
    const out = [];
    occ.skills.forEach((s, i) => {
      const id = `${occ.name}|${i}`;
      if (typeof s === "string") out.push(needsSpec(skills, s) ? slots[id] : s);
      else for (let k = 0; k < ("choose" in s ? s.choose : s.any); k++) out.push(slots[`${id}.${k}`]);
    });
    return out.filter((v) => v && !(needsSpec(skills, v) && !specified(v)));
  }, [slots, occ, skills]);

  const choices = useMemo(() => ({ ...ch, occupation_skills: occupationSkills }), [ch, occupationSkills]);

  // Server preview, a moment after each change.
  const timer = useRef(null);
  useEffect(() => {
    if (!info?.draft) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        setPreview(await api.creationPreview(campaignId, choices));
      } catch (err) {
        fail(err);
      }
    }, 350);
    return () => clearTimeout(timer.current);
  }, [choices, info?.draft, campaignId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!info) return <div className="empty-state"><p>Caricamento…</p></div>;
  if (done) {
    return (
      <div className="panel create-page">
        <div className="empty-state">
          <h2>{done.name} è pronto</h2>
          <p>Lo trovi tra i personaggi liberi di ogni partita di questa campagna. Solo tu puoi giocarlo.</p>
          <button className="primary" onClick={() => go(back)}>{matchId ? "Torna alla partita" : "Torna alla campagna"}</button>
        </div>
      </div>
    );
  }
  if (!info.ready) {
    return (
      <div className="panel create-page">
        <div className="empty-state">
          <h2>Creazione non ancora disponibile</h2>
          <p>Per questa campagna mancano le regole di creazione dei personaggi. Chiedi all'admin.</p>
          <button onClick={() => go(back)}>{matchId ? "Torna alla partita" : "Torna alla campagna"}</button>
        </div>
      </div>
    );
  }

  const set = (patch) => setCh((c) => ({ ...c, ...patch }));
  const setIn = (key, name, value) => setCh((c) => {
    const bag = { ...(c[key] ?? {}) };
    const n = Number.parseInt(value, 10);
    if (!value || Number.isNaN(n) || n === 0) delete bag[name];
    else bag[name] = n;
    return { ...c, [key]: bag };
  });
  const charLabel = (k) => rules.characteristics.find((c) => c.key === k)?.label ?? k;
  const draft = info.draft;
  const chars = preview?.characteristics;

  const begin = async () => {
    setBusy(true);
    try {
      await api.creationStart(campaignId, start.method, rules.age ? Number(start.age) : null);
      await load();
      setStep(1);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      const res = await api.creationCreate(campaignId, choices);
      setDone(res.character);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const issues = preview?.issues ?? [];

  return (
    <div className="panel create-page">
      <div className="panel-head">
        <div>
          <h2>Crea un personaggio</h2>
          <p>Segui i passi del manuale. I dadi li tira il server, una volta sola: ricaricare la pagina non li ritira.</p>
        </div>
        <div className="head-actions">
          <button onClick={() => go(back)}>{matchId ? "Torna alla partita" : "Torna alla campagna"}</button>
        </div>
      </div>

      <nav className="create-steps" aria-label="Passi">
        {STEPS.map((s, i) => (
          <button key={s} className={i === step ? "active" : ""} disabled={i > 0 && !draft} onClick={() => setStep(i)}>
            <span>{i + 1}</span> {s}
          </button>
        ))}
      </nav>

      {step === 0 && (
        <section className="card create-card">
          {draft ? (
            <p>Hai già cominciato: metodo «{METHOD_LABEL[draft.method][0]}»{draft.age !== null && <>, età {draft.age}</>}. Vai avanti dal passo 2.</p>
          ) : (
            <>
              <h3>Età e metodo</h3>
              <p className="muted">Si decidono prima di tirare e poi non si cambiano più.</p>
              {rules.age && (
                <label className="field-row">
                  <span>Età</span>
                  <input type="number" min={rules.age.min} max={rules.age.max} value={start.age} onChange={(e) => setStart({ ...start, age: e.target.value })} />
                  <small className="muted">Da {rules.age.min} a {rules.age.max}. L'età cambia alcune caratteristiche, come dice il manuale.</small>
                </label>
              )}
              <div className="method-list">
                {Object.entries(METHOD_LABEL).filter(([m]) => (m === "roll" ? rules.methods.roll : rules.methods[m])).map(([m, [t, d]]) => (
                  <label key={m} className={`method ${start.method === m ? "chosen" : ""}`}>
                    <input type="radio" name="method" checked={start.method === m} onChange={() => setStart({ ...start, method: m })} />
                    <strong>{t}</strong>
                    <span className="muted">{d}{m === "point_buy" && ` ${rules.methods.point_buy.total} punti, ogni valore da ${rules.methods.point_buy.min} a ${rules.methods.point_buy.max}.`}{m === "fixed_set" && ` ${rules.methods.fixed_set.join(", ")}.`}</span>
                  </label>
                ))}
              </div>
              <button className="primary" disabled={!start.method || busy} onClick={begin}>{start.method === "roll" ? "Tira i dadi" : "Comincia"}</button>
            </>
          )}
        </section>
      )}

      {step === 1 && draft && (
        <section className="card create-card">
          <h3>Caratteristiche</h3>
          {draft.method === "roll" && <p className="muted">I tuoi tiri. Un valore basso non è una condanna: dà carattere al personaggio.</p>}
          {draft.method === "point_buy" && (
            <p className="muted">Punti usati: {rules.characteristics.reduce((a, c) => a + (ch.characteristics[c.key] ?? 0), 0)} su {rules.methods.point_buy.total}.</p>
          )}
          {draft.method === "fixed_set" && <p className="muted">Usa ogni valore una volta: {rules.methods.fixed_set.join(", ")}.</p>}
          <div className="char-grid">
            {rules.characteristics.map((c) => (
              <div key={c.key} className="char-box">
                <strong>{c.label}</strong>
                {draft.method === "roll" ? (
                  <span className="char-roll">{draft.rolls[c.key].value}<small className="muted"> ({draft.rolls[c.key].dice.join("+")}{c.times > 1 ? ` ×${c.times}` : ""})</small></span>
                ) : draft.method === "point_buy" ? (
                  <input type="number" min={rules.methods.point_buy.min} max={rules.methods.point_buy.max} step={5} value={ch.characteristics[c.key] ?? ""}
                    onChange={(e) => set({ characteristics: { ...ch.characteristics, [c.key]: Number.parseInt(e.target.value, 10) || undefined } })} />
                ) : (
                  <select value={ch.characteristics[c.key] ?? ""} onChange={(e) => set({ characteristics: { ...ch.characteristics, [c.key]: Number(e.target.value) || undefined } })}>
                    <option value="">—</option>
                    {[...new Set(rules.methods.fixed_set)].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                )}
                {chars && chars[c.key] !== (draft.method === "roll" ? draft.rolls[c.key].value : ch.characteristics[c.key]) && (
                  <small className="muted">con l'età: {chars[c.key]}</small>
                )}
              </div>
            ))}
          </div>
          <AgeBox rules={rules} draft={draft} ch={ch} set={set} charLabel={charLabel} />
          {draft.luck && <p>Fortuna: <strong>{draft.luck.value}</strong>{draft.luck.rolls.length > 1 && <span className="muted"> (tirata {draft.luck.rolls.length} volte: {draft.luck.rolls.join(", ")}, si tiene la migliore)</span>}</p>}
          <StepNav step={step} setStep={setStep} />
        </section>
      )}

      {step === 2 && draft && (
        <section className="card create-card">
          <h3>Occupazione</h3>
          <label className="field-row">
            <span>Occupazione</span>
            <select value={ch.occupation ?? ""} onChange={(e) => set({ occupation: e.target.value || undefined, occupation_points: {} })}>
              <option value="">— scegli —</option>
              {rules.occupations.map((o) => <option key={o.name} value={o.name}>{o.name_it ? `${o.name_it} (${o.name})` : o.name}</option>)}
            </select>
          </label>
          {occ && (
            <>
              <p className="muted">
                {occ.note && <>{occ.note} · </>}{label(skills, rules.credit_skill)} da {occ.credit[0]} a {occ.credit[1]} · punti dell'occupazione: <strong>{preview?.occupation?.total ?? "…"}</strong> ({occ.points})
              </p>
              <OccupationSlots occ={occ} skills={skills} slots={slots} setSlots={setSlots} excluded={rules.personal.excluded} />
              <h4>Distribuisci i punti dell'occupazione</h4>
              <PointsTable
                names={[...occupationSkills, rules.credit_skill]}
                bag={ch.occupation_points}
                onChange={(n, v) => setIn("occupation_points", n, v)}
                skills={skills}
                chars={chars}
                preview={preview}
                budget={preview?.occupation}
              />
            </>
          )}
          <StepNav step={step} setStep={setStep} />
        </section>
      )}

      {step === 3 && draft && (
        <section className="card create-card">
          <h3>Interessi personali</h3>
          <p className="muted">Punti da mettere su qualsiasi abilità, anche su quelle dell'occupazione{rules.personal.excluded.length ? `, tranne ${rules.personal.excluded.map((e) => label(skills, e)).join(", ")}` : ""}. I punti non usati si perdono.</p>
          <PointsTable
            names={[
              ...skills.filter((s) => !GENERIC.test(s.nome) && !rules.personal.excluded.some((e) => norm(e) === norm(s.nome)) && norm(s.nome) !== norm(rules.credit_skill)).map((s) => s.nome),
              ...occupationSkills.filter((n) => GENERIC.test(catalogFor(skills, n)?.nome ?? "")),
              ...extra,
              rules.credit_skill,
            ].filter((n, i, a) => a.findIndex((x) => norm(x) === norm(n)) === i)}
            bag={ch.personal_points}
            onChange={(n, v) => setIn("personal_points", n, v)}
            skills={skills}
            chars={chars}
            preview={preview}
            budget={preview?.personal}
          />
          <AddSpecialization skills={skills} excluded={rules.personal.excluded} onAdd={(n) => setExtra((x) => (x.includes(n) ? x : [...x, n]))} />
          <StepNav step={step} setStep={setStep} />
        </section>
      )}

      {step === 4 && draft && (
        <section className="card create-card">
          <h3>Chi è</h3>
          <label className="field-row"><span>Nome</span><input value={ch.name ?? ""} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></label>
          {info.template.concept_field && (
            <label className="field-row"><span>In una riga</span><input value={ch.concept ?? ""} maxLength={80} placeholder={occ ? occ.name_it ?? occ.name : "Giornalista curioso, ex soldato…"} onChange={(e) => set({ concept: e.target.value })} /></label>
          )}
          {info.template.groups.filter((g) => rules.text_groups.includes(g.key)).map((g) => (
            <div key={g.key}>
              <h4>{g.label}</h4>
              {g.fields.filter((f) => f.type === "text" || f.type === "longtext").map((f) => {
                const path = `${g.key}.${f.key}`;
                const v = ch.texts?.[path] ?? "";
                const on = (e) => set({ texts: { ...ch.texts, [path]: e.target.value } });
                return (
                  <label key={path} className="field-row">
                    <span>{f.label}</span>
                    {f.type === "longtext" ? <textarea rows={2} maxLength={2000} value={v} onChange={on} /> : <input maxLength={200} value={v} onChange={on} />}
                  </label>
                );
              })}
            </div>
          ))}
          <StepNav step={step} setStep={setStep} />
        </section>
      )}

      {step === 5 && draft && (
        <section className="card create-card">
          <h3>Riepilogo</h3>
          {issues.length > 0 ? (
            <div className="create-issues">
              <strong>Da sistemare prima di salvare:</strong>
              <ul>{issues.map((i) => <li key={i}>{i}</li>)}</ul>
            </div>
          ) : (
            <p>Tutto torna. Ecco la scheda che vedrà il Master.</p>
          )}
          {preview?.render && <pre className="create-render">{preview.render}</pre>}
          <button className="primary" disabled={busy || issues.length > 0 || !preview} onClick={create}>Crea il personaggio</button>
        </section>
      )}

      {draft && step > 0 && step < 5 && (
        <div className="create-status">
          {preview?.occupation && <span>Occupazione: {preview.occupation.spent}/{preview.occupation.total}</span>}
          {preview && <span>Interessi: {preview.personal.spent}/{preview.personal.total}</span>}
          <span className={issues.length ? "danger-text" : ""}>{issues.length ? `${issues.length} cose da sistemare` : "tutto a posto"}</span>
        </div>
      )}
    </div>
  );
}

function StepNav({ step, setStep }) {
  return (
    <div className="card-actions">
      {step > 1 && <button onClick={() => setStep(step - 1)}>Indietro</button>}
      <button className="primary" onClick={() => setStep(step + 1)}>Avanti</button>
    </div>
  );
}

function AgeBox({ rules, draft, ch, set, charLabel }) {
  const b = rules.age?.brackets.find((x) => draft.age >= x.from && draft.age <= x.to);
  if (!b) return null;
  const used = Object.values(ch.age_deduct ?? {}).reduce((a, v) => a + (v || 0), 0);
  return (
    <div className="age-box">
      <h4>Età {draft.age}</h4>
      {b.deduct && (
        <>
          <p className="muted">Togli {b.deduct.points} punti in tutto tra {b.deduct.among.map(charLabel).join(", ")} (ora {used}).</p>
          <div className="char-grid">
            {b.deduct.among.map((k) => (
              <label key={k} className="char-box">
                <strong>−{charLabel(k)}</strong>
                <input type="number" min={0} step={5} value={ch.age_deduct?.[k] ?? ""}
                  onChange={(e) => set({ age_deduct: { ...ch.age_deduct, [k]: Number.parseInt(e.target.value, 10) || 0 } })} />
              </label>
            ))}
          </div>
        </>
      )}
      {b.reduce.length > 0 && <p className="muted">Inoltre: {b.reduce.map((r) => `${charLabel(r.key)} −${r.points}`).join(", ")}.</p>}
      {b.improve && draft.improve.length > 0 && (
        <p className="muted">
          Prove di miglioramento di {charLabel(b.improve.key)} (se il d100 supera il valore, +{b.improve.gain}):{" "}
          {draft.improve.map((x, i) => <span key={i}>d100 {x.d100} (+{x.gain}){i < draft.improve.length - 1 ? ", " : ""}</span>)}.
        </p>
      )}
    </div>
  );
}

/** The occupation's skills: fixed ones (a specialization where needed), choices, free picks. */
function OccupationSlots({ occ, skills, slots, setSlots, excluded }) {
  const put = (id, v) => setSlots((s) => ({ ...s, [id]: v }));
  const specInput = (id, generic) => {
    const cur = slots[id] ?? "";
    const spec = cur.match(/\(([^)]*)\)$/)?.[1] ?? "";
    return (
      <input className="spec-input" placeholder="specializzazione" value={GENERIC.test(cur) ? "" : spec}
        onChange={(e) => put(id, `${baseOf(generic)} (${e.target.value})`)} />
    );
  };
  return (
    <div className="occ-slots">
      {occ.skills.map((s, i) => {
        const id = `${occ.name}|${i}`;
        if (typeof s === "string") {
          if (needsSpec(skills, s)) return <div key={id} className="occ-slot"><span>{label(skills, s)}</span>{specInput(id, s)}</div>;
          return <div key={id} className="occ-slot"><span>{label(skills, s)}</span></div>;
        }
        if ("choose" in s) {
          return (
            <div key={id} className="occ-slot">
              <span className="muted">{s.choose === 1 ? "Una a scelta tra:" : `${s.choose} a scelta tra:`}</span>
              <div className="occ-options">
                {Array.from({ length: s.choose }, (_, k) => {
                  const sid = `${id}.${k}`;
                  const cur = slots[sid] ?? "";
                  const pick = s.of.find((o) => cur && (norm(o) === norm(cur) || norm(baseOf(o)) === norm(baseOf(cur))));
                  return (
                    <span key={sid} className="occ-pick">
                      <select value={pick ?? ""} onChange={(e) => put(sid, e.target.value)}>
                        <option value="">—</option>
                        {s.of.map((o) => <option key={o} value={o}>{label(skills, o)}</option>)}
                      </select>
                      {pick && needsSpec(skills, pick) && specInput(sid, pick)}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        }
        return (
          <div key={id} className="occ-slot">
            <span className="muted">{s.any === 1 ? "Un'abilità a piacere:" : `${s.any} abilità a piacere:`}</span>
            <div className="occ-options">
              {Array.from({ length: s.any }, (_, k) => {
                const sid = `${id}.${k}`;
                const cur = slots[sid] ?? "";
                const pick = skills.find((x) => cur && (norm(x.nome) === norm(cur) || (GENERIC.test(x.nome) && norm(baseOf(x.nome)) === norm(baseOf(cur)))));
                return (
                  <span key={sid} className="occ-pick">
                    <select value={pick?.nome ?? ""} onChange={(e) => put(sid, e.target.value)}>
                      <option value="">—</option>
                      {skills.filter((x) => !excluded.some((e) => norm(e) === norm(x.nome))).map((x) => <option key={x.nome} value={x.nome}>{x.nome_it ?? x.nome}</option>)}
                    </select>
                    {pick && GENERIC.test(pick.nome) && specInput(sid, pick.nome)}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PointsTable({ names, bag, onChange, skills, chars, preview, budget }) {
  return (
    <div className="points-table">
      {budget && <p className="points-left">Punti rimasti: <strong className={budget.total - budget.spent < 0 ? "danger-text" : ""}>{budget.total - budget.spent}</strong> su {budget.total}</p>}
      {names.map((n) => {
        const base = baseValue(skills, n, chars);
        const final = preview?.skills.find((s) => norm(s.name) === norm(n))?.value;
        return (
          <label key={n} className="points-row">
            <span>{label(skills, n)}</span>
            <small className="muted">base {base ?? "—"}</small>
            <input type="number" min={0} step={5} value={bag[n] ?? ""} onChange={(e) => onChange(n, e.target.value)} />
            <strong>{final ?? base ?? ""}</strong>
          </label>
        );
      })}
    </div>
  );
}

function AddSpecialization({ skills, excluded, onAdd }) {
  const generic = skills.filter((s) => GENERIC.test(s.nome) && !excluded.some((e) => norm(e) === norm(s.nome)));
  const [which, setWhich] = useState("");
  const [spec, setSpec] = useState("");
  if (!generic.length) return null;
  return (
    <div className="form-row add-spec">
      <select value={which} onChange={(e) => setWhich(e.target.value)}>
        <option value="">Aggiungi una specializzazione…</option>
        {generic.map((s) => <option key={s.nome} value={s.nome}>{s.nome_it ?? s.nome}</option>)}
      </select>
      <input placeholder="quale (es. Fotografia, Latino)" value={spec} onChange={(e) => setSpec(e.target.value)} />
      <button disabled={!which || !spec.trim()} onClick={() => { onAdd(`${baseOf(which)} (${spec.trim()})`); setSpec(""); }}>Aggiungi</button>
    </div>
  );
}
