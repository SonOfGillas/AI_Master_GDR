import { SceneDocument } from "../SceneDocument.jsx";
import { useCallback, useEffect, useState } from "react";

import { api } from "../../api.js";
import { Agendas, Facts, Hooks, Plan, Relations, SessionPrep, Threads } from "../MemoryPanel.jsx";

const VIEWS = [["sessione", "Sessione"], ["piano", "Master plan"], ["scenario", "Scenario"], ["memoria", "Memoria"]];
const HINT = {
  sessione: "Le scene che il Master ha preparato, e quella in cui si trova il gruppo.",
  piano: "Dove va la storia: chi vuole che cosa, gli orologi del mondo, i colpi di scena, i fili degli allenatori.",
  scenario: "Tutta l'avventura, dall'inizio al finale. Resta uguale per tutta la partita.",
  memoria: "Che cosa ricorda il Master di ciò che è già successo, e quanto è costato fin qui.",
};

/** The Master's secrets, for the admin only: the same panels as Call of Cthulhu, on this story's plan. */
export default function Direction({ matchId, table, fail }) {
  const [view, setView] = useState("sessione");
  const [secrets, setSecrets] = useState(null);
  const load = useCallback(() => table.storySecrets().then(setSecrets, fail), [table, fail]);
  useEffect(() => {
    load();
  }, [load, view]);
  if (!secrets) return <p className="muted">Caricamento…</p>;
  if (!secrets.scenario) return <p className="muted">Qui trovi scenario, master plan e scene preparate. Nascono quando avvii la storia dalla pagina «Storia».</p>;
  const mem = api.memory(matchId);
  return (
    <section className="pk-direction">
      <p className="pk-note">Pagina piena di spoiler: la vede solo l&apos;admin.</p>
      <div className="row-actions" role="group" aria-label="Che cosa guardare">
        {VIEWS.map(([k, name]) => <button key={k} aria-pressed={view === k} className={view === k ? "primary" : ""} onClick={() => setView(k)}>{name}</button>)}
      </div>
      <p className="muted">{HINT[view]}</p>
      {view === "piano" && secrets.plan_error && <p className="danger-text">Ultimo aggiornamento non riuscito: {secrets.plan_error}</p>}
      {view === "sessione" && <Threads threads={secrets.threads} />}
      {view === "sessione" && <Agendas agendas={secrets.agendas} threads={secrets.threads} error={secrets.agendas_error} />}
      {view === "sessione" && <Hooks drift={secrets.drift} onDecide={(id, decision, how) => table.storyAdmin({ do: "hook", id, decision, how }).then(load, fail)} />}
      {view === "sessione" && <SessionPrep mem={mem} fail={fail} />}
      {view === "piano" && <Plan mem={mem} fail={fail} />}
      {view === "scenario" && <Scenario s={secrets.scenario} script={secrets.script} archive={secrets.archive} steadfast={secrets.steadfast ?? {}} onSteadfast={(name, on) => table.storyAdmin({ do: "steadfast", name, on }).then(load, fail)} />}
      {view === "memoria" && <Memory s={secrets} mem={mem} fail={fail} />}
    </section>
  );
}

function Scenario({ s, script, archive, steadfast, onSteadfast }) {
  return (
    <div className="pk-secrets">
      <h3>{s.titolo}</h3>
      <p>{s.premessa}</p>
      {script > 0 && <p className="muted">Viene dal testo che hai dato all&apos;avvio ({script.toLocaleString("it-IT")} caratteri): il Master lo rilegge quando prepara il piano e le scene{archive?.cards > 0 ? `, e a ogni turno ne riprende le pagine che servono tra ${archive.cards}` : ""}.</p>}
      {archive?.read.length > 0 && <details className="pk-log"><summary>Pagine rilette nell&apos;ultimo turno</summary><ul>{archive.read.map((x) => <li key={x}>{x}</li>)}</ul></details>}
      {s.verita && <p><strong>La verità.</strong> {s.verita}</p>}
      {s.capitoli.map((c, i) => (
        <details key={i} className="pk-log" open={i === 0}>
          <summary>{i + 1}. {c.titolo}</summary>
          {c.luogo && <p className="muted">{c.luogo}</p>}
          <p>{c.cosa_succede}</p>
          <Points title="Situazioni" xs={c.situazioni} /><Points title="Indizi" xs={c.indizi} /><Points title="Incontri" xs={c.incontri} />
          {c.passaggio && <p><strong>Si passa oltre quando</strong> {c.passaggio}</p>}
        </details>
      ))}
      {s.finale && <p><strong>Finale.</strong> {s.finale}</p>}
      {s.persone.length > 0 && (
        <div>
          <strong>Persone</strong>
          <p className="muted">Chi non si arrende mai lotta fino all&apos;ultimo Pokémon, qualunque cosa gli si dica. Puoi cambiarlo anche a lotta iniziata.</p>
          <ul>
            {s.persone.map((p) => (
              <li key={p.nome}>
                {p.nome}, {p.ruolo}. Vuole: {p.vuole}. Nasconde: {p.nasconde}
                <label className="check"><input type="checkbox" checked={!!steadfast[p.nome]} onChange={(e) => onSteadfast(p.nome, e.target.checked)} /> Non si arrende mai</label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Points title="Gruppi" xs={s.gruppi.map((g) => `${g.nome}. Vuole: ${g.vuole}. ${g.come}`)} />
      <Points title="Luoghi" xs={s.luoghi.map((l) => `${l.nome}. ${l.cosa_c_e} Segreto: ${l.segreto}`)} />
      <Points title="Palestre" xs={s.palestre.map((g) => `${g.luogo}, ${g.capo}, ${g.tipo}. ${g.prova}`)} />
      <Points title="Sorprese possibili" xs={s.sorprese} />
    </div>
  );
}

const Points = ({ title, xs }) => (xs.length ? <div><strong>{title}</strong><ul>{xs.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null);

/** The facts and the relations are kept as in Call of Cthulhu, and so are their pages. */
function Memory({ s, mem, fail }) {
  const [all, setAll] = useState(null);
  const view = mem.view;
  useEffect(() => {
    view().then(setAll, fail);
  }, [s, fail]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (f) => f().then(setAll, fail);
  const calls = s.usage.reduce((n, u) => n + u.calls, 0);
  const cents = s.usage.reduce((n, u) => n + (u.cost ?? 0), 0) * 100;
  return (
    <div className="pk-secrets">
      {s.memory.summary && <><h4>Riassunto</h4><p>{s.memory.summary}</p></>}
      {all ? (
        <>
          <h4>Fatti</h4>
          <p className="muted">Quelli di importanza 5 sono le svolte: il Master le ha davanti a ogni turno, finché non si concludono. Gli altri tornano quando c&apos;entrano con la scena.</p>
          <Facts view={all} run={run} mem={mem} />
          <h4>Relazioni</h4>
          <Relations view={all} run={run} mem={mem} />
        </>
      ) : <Points title="Fatti da ricordare" xs={s.memory.facts} />}
      <SceneDocument now={s.stage?.now ?? s.purposes ?? []} before={s.stage?.before ?? []} threads={s.threads} />
      {!s.memory.summary && !s.memory.facts.length && <p className="muted">Ancora niente: la storia è appena cominciata.</p>}
      <h4>Spesa</h4>
      <p>{calls ? `${calls} chiamate, ${cents.toFixed(2).replace(".", ",")} centesimi di dollaro.` : "Ancora nessuna."}</p>
    </div>
  );
}
