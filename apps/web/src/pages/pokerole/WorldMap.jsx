import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { api } from "../../api.js";
import { Face } from "./faces.jsx";
import { HABITATS, HIGH, layout, paint, SHEET, TILE, WIDE } from "./mapart.js";
import "./map.css";

const REFRESH_MS = 15_000;
const ZOOMS = [0.25, 0.35, 0.5, 0.75, 1, 1.5];

const sheets = new Map();
/** The tiles, asked for once. A game without them has a map in flat colours. */
function sheetOf(campaignId) {
  if (!sheets.has(campaignId)) {
    sheets.set(campaignId, api.pokerole(campaignId).iconUrl(SHEET).then((url) => new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = url;
    }), () => null));
  }
  return sheets.get(campaignId);
}

/** The map (docs/PIANO_POKEROLE.md, 15): the areas met so far, drawn like the old games. */
export default function WorldMap({ table, campaignId, trainers, fail }) {
  const [map, setMap] = useState(null);
  const [sheet, setSheet] = useState(undefined);
  const [picked, setPicked] = useState(null);
  const [zoom, setZoom] = useState(() => (window.innerWidth < 700 ? 2 : 3));
  const canvas = useRef(null);
  const frame = useRef(null);
  const drag = useRef(null);

  const load = useCallback(() => table.storyMap().then((next) => setMap((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))), [table]);
  useEffect(() => {
    load().catch(fail);
    const t = setInterval(() => document.visibilityState === "visible" && load().catch(() => {}), REFRESH_MS);
    return () => clearInterval(t);
  }, [load, fail]);
  useEffect(() => {
    let live = true;
    sheetOf(campaignId).then((s) => live && setSheet(s));
    return () => {
      live = false;
    };
  }, [campaignId]);

  const drawn = map?.areas.length > 0 && sheet !== undefined;
  // How much of the sea is in view. Measured with the scrollbars included: without them, a bar that comes and goes
  // changed the size of the map, which made the bar come and go, without end (flicker at full screen).
  const [view, setView] = useState([0, 0]);
  useLayoutEffect(() => {
    if (!drawn) return undefined;
    const see = new ResizeObserver(() => {
      const f = frame.current;
      if (!f) return;
      const now = [f.offsetWidth - 2 * f.clientLeft, f.offsetHeight - 2 * f.clientTop];
      setView((old) => (old[0] === now[0] && old[1] === now[1] ? old : now));
    });
    see.observe(frame.current);
    return () => see.disconnect();
  }, [drawn]);
  const scale = ZOOMS[zoom];
  const [roomX, roomY] = view.map((px) => Math.floor(px / TILE / scale));
  // Before the browser shows the page: a canvas that changes size is empty until it is drawn again.
  useLayoutEffect(() => {
    if (drawn) paint(canvas.current, map, sheet, [roomX, roomY]);
  }, [drawn, map, sheet, roomX, roomY]);

  const plan = drawn ? layout(map.areas, [roomX, roomY]) : null;
  const shown = drawn ? (map.areas.find((a) => a.id === (picked ?? map.here)) ?? map.areas[0]) : null;
  const middle = (a) => { const p = plan.at(a); return { x: (p.x + WIDE / 2) * TILE * scale, y: (p.y + HIGH / 2) * TILE * scale }; };
  // The area looked at stays in the middle, also when one comes closer.
  useLayoutEffect(() => {
    if (!shown || !frame.current) return;
    const m = middle(shown);
    frame.current.scrollTo({ left: m.x - frame.current.clientWidth / 2, top: m.y - frame.current.clientHeight / 2 });
  }, [drawn, shown?.id, scale, roomX, roomY]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!map || sheet === undefined) return <p className="muted">Caricamento…</p>;
  if (!drawn) return <div className="pk-map"><h2>Mappa</h2><p className="muted">La mappa si disegna giocando: compare con la prima scena della storia, e cresce con ogni posto nuovo.</p></div>;

  const mouse = {
    onPointerDown: (e) => { if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, y: e.clientY, left: frame.current.scrollLeft, top: frame.current.scrollTop }; },
    onPointerMove: (e) => { const d = drag.current; if (d) frame.current.scrollTo({ left: d.left - e.clientX + d.x, top: d.top - e.clientY + d.y }); },
    onPointerUp: () => { drag.current = null; },
    onPointerLeave: () => { drag.current = null; },
  };
  return (
    <div className="pk-map">
      <div className="pk-map-frame" ref={frame} {...mouse}>
        <div className="pk-map-world" style={{ width: plan.w * TILE * scale, height: plan.h * TILE * scale }}>
          <canvas ref={canvas} aria-hidden="true" />
          {map.areas.map((a) => {
            const m = middle(a);
            const here = a.id === map.here;
            return (
              <button key={a.id} className={`pk-map-area ${here ? "here" : ""} ${a.seen ? "" : "unseen"} ${a.road ? "road" : ""}`} aria-pressed={a.id === shown.id} aria-label={`${a.name}${here ? ", siete qui" : a.seen ? "" : ", mai visitata"}`}
                onClick={() => setPicked(a.id)} style={{ left: m.x, top: m.y, width: WIDE * TILE * scale, height: HIGH * TILE * scale }}>
                {here && <span className="pk-map-party">{trainers.slice(0, 4).map((t) => <Face key={t.id} campaignId={campaignId} face={t.face} name={t.name} />)}</span>}
                {!a.seen && <b aria-hidden="true">?</b>}
                <span className="pk-map-name">{a.name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="row-actions pk-map-tools">
        <button onClick={() => setZoom(zoom - 1)} disabled={zoom === 0} aria-label="Allontana">−</button>
        <button onClick={() => setZoom(zoom + 1)} disabled={zoom === ZOOMS.length - 1} aria-label="Avvicina">+</button>
        {map.here !== null && shown.id !== map.here && <button onClick={() => setPicked(null)}>Dove siamo</button>}
      </div>
      <Missions list={map.missions ?? []} />
      <AreaCard a={shown} map={map} campaignId={campaignId} onPick={setPicked} />
    </div>
  );
}

const STATE = { presa: "In corso", compiuta: "Compiuta", fallita: "Fallita" };
function Missions({ list }) {
  if (!list.length) return null;
  const open = list.filter((m) => m.state === "presa");
  const over = list.filter((m) => m.state !== "presa");
  const row = (m) => <li key={`${m.road}/${m.title}`} className={m.state}><strong>{m.title}</strong> <span className="chip">{STATE[m.state]}</span><p>{m.ask}</p><small className="muted">{m.who} · {m.road}</small></li>;
  return (
    <section className="pk-map-card pk-missions" aria-label="Missioni">
      <h2>Missioni</h2>
      {open.length > 0 ? <ul>{open.map(row)}</ul> : <p className="muted">Nessuna missione in corso.</p>}
      {over.length > 0 && <details><summary>Finite ({over.length})</summary><ul>{over.map(row)}</ul></details>}
    </section>
  );
}

function AreaCard({ a, map, campaignId, onPick }) {
  const here = a.id === map.here;
  const near = map.links.flatMap(([x, y]) => (x === a.id ? [y] : y === a.id ? [x] : [])).flatMap((id) => map.areas.find((o) => o.id === id) ?? []);
  const found = [a.center && "Centro Pokémon", a.shop && "Negozio", a.gym && "Palestra"].filter(Boolean);
  return (
    <section className="pk-map-card" aria-live="polite" aria-label={a.name}>
      <h2>{a.name}</h2>
      <p className="muted">{[a.road ? `Strada, ${HABITATS[a.habitat].toLowerCase()}` : HABITATS[a.habitat], here ? `siete qui${map.place && map.place !== a.name ? `: ${map.place}` : ""}` : a.seen ? "" : "ne avete solo sentito parlare", a.day ? `prima visita il giorno ${a.day}` : ""].filter(Boolean).join(" · ")}</p>
      {found.length > 0 && <p><strong>C&apos;è:</strong> {found.join(", ")}</p>}
      {a.spots.length > 0 && <p><strong>Posti visti:</strong> {a.spots.join(", ")}</p>}
      {(a.wild.length > 0 || a.road?.unknown > 0) && <p><strong>Pokémon selvatici incontrati:</strong> {a.wild.join(", ") || "nessuno"}{a.road?.unknown > 0 && ` · ${a.road.unknown === 1 ? "un'altra specie" : `altre ${a.road.unknown} specie`} da scoprire`}</p>}
      {a.road?.secret && <p><strong>Segreto scoperto, {a.road.secret.title}:</strong> {a.road.secret.what}</p>}
      {a.people.length > 0 && <ul className="pk-people" aria-label="Persone incontrate qui">{a.people.map((p) => <li key={p.name}><Face campaignId={campaignId} face={p.key ? p : null} name={p.name} /><span>{p.name}</span></li>)}</ul>}
      {near.length > 0 && <div className="row-actions"><span className="muted">Collegata a</span>{near.map((o) => <button key={o.id} onClick={() => onPick(o.id)}>{o.name}</button>)}</div>}
    </section>
  );
}
