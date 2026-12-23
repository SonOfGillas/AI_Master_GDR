import { useEffect, useRef, useState } from "react";

import { api } from "../../api.js";
import { capital, TYPE_COLORS } from "./data.js";

export const TypeTag = ({ type }) => <span className="pk-type" style={{ background: TYPE_COLORS[type] ?? "#555" }}>{capital(type)}</span>;

/** Starting value filled, up to the limit empty. */
export const Dots = ({ value, limit }) => (
  <span className="pk-dots" role="img" aria-label={`${value}, limite ${limit}`}>
    {Array.from({ length: limit }, (_, i) => <i key={i} className={i < value ? "on" : ""} />)}
  </span>
);

/**
 * A picture of the private archive, asked for only when it comes into view. With no picture, a shape in
 * the colour of the type (docs/PIANO_POKEROLE.md, 6.3).
 */
export function PkImage({ campaignId, sha, alt, type, className = "" }) {
  const box = useRef(null);
  const [near, setNear] = useState(false);
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (near || !box.current) return undefined;
    const o = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "300px" });
    o.observe(box.current);
    return () => o.disconnect();
  }, [near]);
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!near || !sha) return undefined;
    let live = true;
    let made = null;
    api.pokerole(campaignId).imageUrl(sha).then((u) => {
      made = u;
      if (live) setUrl(u);
      else URL.revokeObjectURL(u);
    }, () => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [near, campaignId, sha]);
  return (
    <span ref={box} className={`pk-image ${className}`}>
      {url && <img src={url} alt={alt} />}
      {(!sha || failed) && (
        <svg viewBox="0 0 40 40" role="img" aria-label={`${alt}: immagine mancante`}>
          <path fill={TYPE_COLORS[type] ?? "#777"} d="M10 6l5 6h10l5-6 2 11c3 3 4 7 3 11-2 6-8 8-15 8S7 34 5 28c-1-4 0-8 3-11z" />
        </svg>
      )}
    </span>
  );
}
