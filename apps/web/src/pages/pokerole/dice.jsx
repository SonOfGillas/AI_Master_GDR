import { Fragment } from "react";

import "./dice.css";

// Six-sided dice with their pips. `fresh`: they have just been rolled, so they tumble and stop one after the
// other; everywhere else (a page opened again, the diary) they are already still.

const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
/** How the cube has to be turned for each face to be in front. */
const TURN = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const FLIGHT_MS = 850;
const NEXT_MS = 90;
export const AGAIN_MS = 500;
/** When the last one has stopped. */
export const landing = (n, wait = 0) => wait + FLIGHT_MS + NEXT_MS * Math.min(n - 1, 11);

const Face = ({ n }) => <span className={`pk-face-${n}`}>{PIPS[n].map((p) => <b key={p} style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />)}</span>;

/** `plain`: only the number counts, no die is a success. `swap`: the die that had failed and was rolled again,
 * { at, was }: the old face stays beside it, crossed out. */
export function Dice({ rolled, fresh = false, big = false, swap = null, wait = 0, text = "", plain = false }) {
  if (!rolled?.length) return null;
  return (
    <span className={`pk-dice ${big ? "big" : ""} ${fresh ? "fresh" : ""}`} role="img" aria-label={text || `dadi: ${rolled.join(", ")}${swap ? `; ritirato un ${swap.was}, ora ${rolled[swap.at]}` : ""}`}>
      {rolled.map((n, i) => {
        const die = (n, late, look) => (
          <i className={`${n >= 4 && !plain ? "ok" : ""} ${look}`} style={{ "--late": `${late}ms`, "--rx": `${TURN[n][0]}deg`, "--ry": `${TURN[n][1]}deg`, "--spin": `${i % 2 ? -540 : 540}deg` }}>
            {big ? <span className="cube">{[1, 2, 3, 4, 5, 6].map((f) => <Face key={f} n={f} />)}</span> : <Face n={n} />}
          </i>
        );
        const first = wait + NEXT_MS * Math.min(i, 11);
        if (swap?.at !== i) return <Fragment key={i}>{die(n, first, "")}</Fragment>;
        // The others have stopped by then: this one alone goes again.
        const second = wait + NEXT_MS * Math.min(rolled.length, 11) + AGAIN_MS;
        return <span key={i} className="pk-swap" style={{ "--then": `${second}ms` }} title={`Dado ritirato: da ${swap.was} a ${n}`}>{die(swap.was, first, "was")}<em aria-hidden="true">→</em>{die(n, second, "again")}</span>;
      })}
    </span>
  );
}
