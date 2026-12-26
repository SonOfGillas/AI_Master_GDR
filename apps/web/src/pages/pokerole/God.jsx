import { useEffect, useState } from "react";

/** Admin: whatever the Master got wrong, put right in one's own words. What it did is read here; the players see only what changed on the table. */
export default function God({ v, table, busy, admin, open, setOpen, done }) {
  const [text, setText] = useState("");
  const [god, setGod] = useState(null);
  const running = v.turn?.status === "running";
  useEffect(() => {
    // A server of before does not send it.
    if (open) table.storySecrets().then((d) => setGod(d.god ?? null), () => {});
  }, [open, table, done]);
  const submit = async () => {
    if (!text.trim() || busy || running) return;
    if (await admin({ do: "god", text: text.trim() })) setText("");
  };
  if (!open) return <button className="pk-god-open" onClick={() => setOpen(true)}>⚡ God mode</button>;
  const last = god?.last?.[0];
  const standing = [...(god?.rules ?? []).map((r) => ({ ...r, kind: "A ogni turno" })), ...(god?.course ?? []).map((r) => ({ ...r, kind: "Piano della storia" }))];
  return (
    <section className="composer god-mode pk-god" aria-label="God mode">
      <div className="pk-god-head"><strong>⚡ God mode</strong><button onClick={() => setOpen(false)}>Chiudi</button></div>
      <form className="pk-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <textarea
          rows={3} maxLength={4000} value={text} aria-label="Che cosa correggere"
          placeholder="Es.: Fumo ha 5 PS e non è avvelenato; il faro è spento, non acceso; torna a prima del temporale; d'ora in poi racconta più in breve…"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()}
        />
        <div className="row-actions"><button className="primary" disabled={busy || running || !text.trim()}>{running ? "Aspetta il Master…" : "Correggi"}</button></div>
      </form>
      <p className="muted">Cambia schede, Pokémon, oggetti, scena, lotte, memoria e piano, o riporta indietro la storia. Poi il Master riprende da lì. «Annulla l&apos;ultima giocata» toglie anche una correzione, tranne il ritorno indietro.</p>
      {last && (
        <div className="god-event">
          <div className="god-head"><strong>Ultima correzione</strong> <small className="muted">{last.instruction}</small></div>
          <div className="god-body">
            {last.answer && <p>{last.answer}</p>}
            {last.done?.length > 0 && <><strong>Fatto</strong><ul>{last.done.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
            {last.failed?.length > 0 && <><strong>Non applicato</strong><ul>{last.failed.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          </div>
        </div>
      )}
      {standing.length > 0 && (
        <ul className="pk-god-rules" aria-label="Indicazioni che valgono sempre">
          {standing.map((r) => <li key={`${r.kind}/${r.id}`}><span><small className="muted">{r.kind}</small> {r.text}</span><button onClick={() => setText(`Togli l'indicazione «${r.id}».`)}>Togli</button></li>)}
        </ul>
      )}
    </section>
  );
}
