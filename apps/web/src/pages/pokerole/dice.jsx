import "./dice.css";

// Six-sided dice with their pips. `fresh`: they have just been rolled, so they tumble and stop one after the
// other; everywhere else (a page opened again, the diary) they are already still.

const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
/** How the cube has to be turned for each face to be in front. */
const TURN = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const FLIGHT_MS = 850;
const NEXT_MS = 90;
/** When the last one has stopped. */
export const landing = (n, wait = 0) => wait + FLIGHT_MS + NEXT_MS * Math.min(n - 1, 11);

const Face = ({ n }) => <span className={`pk-face-${n}`}>{PIPS[n].map((p) => <b key={p} style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />)}</span>;

/** `plain`: only the number counts, no die is a success. `again`: how many at the end were rolled again, in place of a failed one. */
export function Dice({ rolled, fresh = false, big = false, again = 0, wait = 0, text = "", plain = false }) {
  if (!rolled?.length) return null;
  return (
    <span className={`pk-dice ${big ? "big" : ""} ${fresh ? "fresh" : ""}`} role="img" aria-label={text || `dadi: ${rolled.join(", ")}`}>
      {rolled.map((n, i) => {
        const late = i >= rolled.length - again;
        const delay = `${wait + NEXT_MS * Math.min(i, 11) + (late ? 500 : 0)}ms`;
        return (
          <i key={i} className={`${n >= 4 && !plain ? "ok" : ""} ${late ? "again" : ""}`} title={late ? "Ritirato tentando la sorte" : undefined} style={{ "--late": delay, "--rx": `${TURN[n][0]}deg`, "--ry": `${TURN[n][1]}deg`, "--spin": `${i % 2 ? -540 : 540}deg` }}>
            {big ? <span className="cube">{[1, 2, 3, 4, 5, 6].map((f) => <Face key={f} n={f} />)}</span> : <Face n={n} />}
          </i>
        );
      })}
    </span>
  );
}
