// The map drawn like the ones of the old games: where each piece goes, from the areas of the server (map.ts).
// The pictures are not here: they are one sheet of tiles that lives in the game's private data (icon SHEET), laid
// out as below. Without it the map is drawn in flat colours.

export const SHEET = "mappa_tessere";
export const TILE = 16;
/** An area, in tiles, and the sea around everything. */
export const [WIDE, HIGH, MARGIN] = [18, 13, 3];
/** The road crosses the middle of an area: two tiles wide. */
const [MX, MY] = [8, 6];

export const HABITATS = { citta: "Città", pianura: "Pianura", foresta: "Foresta", montagna: "Montagna", grotta: "Grotta", deserto: "Deserto", vulcano: "Vulcano", acqua: "Acqua", ghiaccio: "Ghiacci" };
export const COLOURS = { citta: "#9fb0c8", pianura: "#73cda4", foresta: "#3f8f4c", montagna: "#a98873", grotta: "#6f6072", deserto: "#eee48b", vulcano: "#7c4038", acqua: "#4c86d8", ghiaccio: "#e9f1fb" };

// Rows of the sheet with a ground and its edges: nine pieces, then the four inside corners.
const GROUND = { road: 0, tan: 1, snow: 2, ash: 3, shore: 4 };
const UNDER = { deserto: "road", montagna: "tan", grotta: "tan", ghiaccio: "snow", vulcano: "ash" };
// [column, row, width, height] in tiles.
const S = {
  grass: [1, 5, 1, 1], tufts: [0, 5, 1, 1], sea: [2, 5, 1, 1], tall: [3, 5, 1, 1], flower: [4, 5, 1, 1], boulder: [5, 5, 1, 1], cinder: [6, 5, 1, 1], reef: [7, 5, 1, 1],
  deckDown: [8, 5, 2, 1], deckAcross: [13, 0, 1, 2], tree: [14, 2, 2, 3], firtree: [14, 5, 2, 3],
  center: [0, 6, 5, 5], shop: [5, 7, 4, 4], gym: [0, 11, 7, 5], red: [9, 6, 5, 5], dark: [7, 11, 5, 4], wood: [12, 11, 4, 4], rock: [0, 16, 5, 4], cave: [8, 15, 7, 5], volcano: [0, 20, 7, 5],
};
/** The same area is always drawn the same way. */
function dice(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** What stands in an area: [piece, x, y] in tiles from its corner, the road left free. */
export function standing(a) {
  const r = dice(a.id + 7);
  const out = [];
  const put = (piece, x, y) => out.push([piece, x, y]);
  const some = (piece, spots, chance) => spots.forEach(([x, y]) => r() < chance && put(piece, x, y));
  const low = [[1, 9], [3, 10], [5, 9], [6, 11], [11, 9], [13, 11], [15, 9], [16, 11]];
  const high = [[1, 2], [3, 4], [5, 1], [6, 3], [11, 4], [12, 2], [14, 3], [16, 1]];
  const woods = (piece, chance) => [1, 3].forEach((y) => [1, 3, 5, 11, 13, 15].forEach((x) => r() < chance && put(piece, x, y)));
  const woodsBelow = (piece, chance) => [8, 10].forEach((y) => [1, 3, 5, 11, 13, 15].forEach((x) => r() < chance && put(piece, x, y)));
  const meadow = (x0, y0, w, h, chance = 1) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (r() < chance) put("tall", x, y); };
  switch (a.habitat) {
    case "citta":
      put(a.gym ? "gym" : "red", a.gym ? 1 : 2, 1);
      if (a.center) put("center", 11, 1);
      else put("dark", 11, 2);
      if (a.shop) put("shop", 3, 8);
      else put("wood", 3, 8);
      if (r() < 0.6) put("dark", 11, 8);
      else [[11, 9], [12, 9], [13, 9], [14, 9], [11, 11], [12, 11], [13, 11], [14, 11]].forEach(([x, y]) => put("flower", x, y));
      put("tree", 16, 8);
      put("tree", 1, 9);
      break;
    case "foresta": woods("tree", 0.9); woodsBelow("tree", 0.9); break;
    case "montagna": put("rock", 1, 1); put("rock", 11, 1); put("rock", 2, 8); some("boulder", low.slice(4), 0.6); break;
    case "grotta": put("cave", 10, 1); put("rock", 1, 1); some("boulder", low, 0.4); break;
    case "deserto": some("boulder", [...low, ...high], 0.3); break;
    case "vulcano": put("volcano", 1, 1); some("cinder", [...low, ...high.slice(4)], 0.5); break;
    case "ghiaccio": woods("firtree", 0.45); woodsBelow("firtree", 0.4); some("boulder", low, 0.15); break;
    case "acqua": some("reef", [[1, 1], [4, 2], [14, 1], [16, 3], [2, 10], [5, 11], [13, 11], [16, 9]], 0.55); break;
    default:
      // The tall grass of the roads is on both sides.
      if (a.road) meadow(1, 1, 6, 4, 0.95);
      if (r() < 0.5) meadow(1, 1, 6, 4, a.road ? 0 : 0.95); else meadow(11, 1, 6, 4, 0.95);
      if (r() < 0.5) meadow(11, 9, 6, 3, 0.95); else meadow(1, 9, 6, 3, 0.95);
      some("flower", [...low, ...high], 0.25);
      [[1, 1], [15, 1], [1, 9], [15, 9]].forEach(([x, y]) => r() < 0.5 && put("tree", x, y));
  }
  // A Center or a shop on the road is seen as well.
  if (a.habitat !== "citta") {
    // Below, where a cave has its mouth above.
    if (a.center) clear(out, 11, 8, 5, 5).push(["center", 11, 8]);
    if (a.gym) clear(out, 1, 1, 7, 5).push(["gym", 1, 1]);
    if (a.shop) clear(out, 3, 8, 4, 4).push(["shop", 3, 8]);
  }
  // Whoever stands lower is in front.
  return out.sort((p, q) => p[2] + S[p[0]][3] - (q[2] + S[q[0]][3]));
}
function clear(list, x, y, w, h) {
  for (let i = list.length - 1; i >= 0; i--) {
    const [piece, px, py] = list[i];
    if (px < x + w && px + S[piece][2] > x && py < y + h && py + S[piece][3] > y) list.splice(i, 1);
  }
  return list;
}

const isle = (a) => /\bisol[ae]\b/i.test(a.name ?? "");

/** The size of the map in tiles, and where each area begins. `room`: how many tiles the window shows, all sea around,
 * and never one more than that: it would call for scrollbars. */
export function layout(areas, room = [0, 0]) {
  const xs = areas.map((a) => a.x);
  const ys = areas.map((a) => a.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [(Math.max(...xs) - x0 + 1) * WIDE, (Math.max(...ys) - y0 + 1) * HIGH];
  const [mx, my] = [Math.max(MARGIN, Math.floor((room[0] - w) / 2)), Math.max(MARGIN, Math.floor((room[1] - h) / 2))];
  const at = (a) => ({ x: (a.x - x0) * WIDE + mx, y: (a.y - y0) * HIGH + my });
  return { w: Math.max(w + MARGIN * 2, room[0]), h: Math.max(h + MARGIN * 2, room[1]), at };
}

/** Everything to draw, back to front: pieces of the sheet as [sx, sy, sw, sh, dx, dy] in pixels. */
export function drawing({ areas, links }, room) {
  const { w, h, at } = layout(areas, room);
  const grid = () => new Uint8Array(w * h);
  const [land, road] = [grid(), grid()];
  const under = { road, tan: grid(), snow: grid(), ash: grid() };
  // The planks: 1 and 2 are the two halves of a deck going down, 3 and 4 of one going across.
  const deck = grid();
  const fill = (g, x, y, ww, hh, v = 1) => { for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) if (i >= 0 && j >= 0 && i < w && j < h) g[j * w + i] = v; };
  const byId = new Map(areas.map((a) => [a.id, a]));
  const taken = new Set(areas.map((a) => `${a.x},${a.y}`));
  for (const a of areas) {
    const p = at(a);
    if (a.habitat === "acqua" && a.road) {
      // A way over the sea: only the planks.
      for (const half of [0, 1]) fill(deck, p.x + MX - 1, p.y + MY + half, 4, 1, 3 + half);
      fill(road, p.x + MX - 1, p.y + MY, 4, 2);
    } else if (a.habitat === "acqua") {
      // A little island to stand on.
      fill(land, p.x + MX - 3, p.y + MY - 2, 8, 6);
      fill(road, p.x + MX - 2, p.y + MY - 1, 6, 4);
    } else {
      // An island has the sea all around, even beside another area.
      const shore = isle(a) ? 1 : 0;
      fill(land, p.x + shore, p.y + shore, WIDE - shore * 2, HIGH - shore * 2);
      fill(road, p.x + MX - 1, p.y + MY, 4, 2);
    }
  }
  for (const [i, j] of links) {
    const [a, b] = [byId.get(i), byId.get(j)];
    if (!a || !b) continue;
    // Across, then down; or the other way round, when that corner is free.
    const flip = a.x !== b.x && a.y !== b.y && taken.has(`${b.x},${a.y}`) && !taken.has(`${a.x},${b.y}`);
    const [from, to] = flip ? [b, a] : [a, b];
    const [p, q] = [at(from), at(to)];
    fill(road, Math.min(p.x, q.x) + MX, p.y + MY, Math.abs(p.x - q.x) + 2, 2);
    fill(road, q.x + MX, Math.min(p.y, q.y) + MY, 2, Math.abs(p.y - q.y) + 2);
    // Between two areas on dry land the way is dry too; bridges are for the water.
    if ([a, b].every((x) => x.habitat !== "acqua" && !isle(x))) {
      fill(land, Math.min(p.x, q.x) + MX - 3, p.y + MY - 3, Math.abs(p.x - q.x) + 8, 8);
      fill(land, q.x + MX - 3, Math.min(p.y, q.y) + MY - 3, 8, Math.abs(p.y - q.y) + 8);
    }
    for (const half of [0, 1]) {
      fill(deck, q.x + MX + half, Math.min(p.y, q.y) + MY + (p.y < q.y ? 2 : 0), 1, Math.abs(p.y - q.y), 1 + half);
      if (p.x !== q.x) fill(deck, Math.min(p.x, q.x) + MX, p.y + MY + half, Math.abs(p.x - q.x) + 2, 1, 3 + half);
    }
  }
  for (const a of areas) {
    const kind = UNDER[a.habitat];
    if (!kind) continue;
    const p = at(a);
    fill(under[kind], p.x + 1, p.y + 1, WIDE - 2, HIGH - 2);
    // Its own ground is good to walk on: the road stops at its edge.
    if (kind !== "road") fill(road, p.x + 1, p.y + 1, WIDE - 2, HIGH - 2, 0);
  }
  const ops = [];
  const T = TILE;
  const tile = (c, r, x, y) => ops.push([c * T, r * T, T, T, x * T, y * T]);
  const stamp = (piece, x, y) => { const [c, r, ww, hh] = S[piece]; ops.push([c * T, r * T, ww * T, hh * T, x * T, y * T]); };
  /** One tile of a ground, in four quarters: each looks at its own three neighbours. */
  const edged = (row, x, y, inside) => {
    for (const dy of [0, 1]) for (const dx of [0, 1]) {
      const [sx, sy] = [dx ? 1 : -1, dy ? 1 : -1];
      const [side, over, corner] = [inside(x + sx, y), inside(x, y + sy), inside(x + sx, y + sy)];
      const c = side && over && !corner ? 9 + dy * 2 + dx : (over ? 1 : 1 + sy) * 3 + (side ? 1 : 1 + sx);
      ops.push([c * T + dx * 8, row * T + dy * 8, 8, 8, x * T + dx * 8, y * T + dy * 8]);
    }
  };
  const has = (g, outside = 0) => (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? !!outside : !!g[y * w + x]);
  const isLand = has(land);
  const isSea = (x, y) => !isLand(x, y);
  const mix = dice(5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (isSea(x, y)) edged(GROUND.shore, x, y, isSea);
    else stamp(mix() < 0.5 ? "tufts" : "grass", x, y);
  }
  for (const [kind, g] of Object.entries(under)) {
    const inside = has(g);
    // A road that goes out on the water does not end at the shore.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] && isLand(x, y)) edged(GROUND[kind], x, y, inside);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!road[y * w + x] || isLand(x, y)) continue;
    const half = deck[y * w + x];
    if (half < 3) tile(S.deckDown[0] + Math.max(0, half - 1), S.deckDown[1], x, y);
    else tile(S.deckAcross[0], S.deckAcross[1] + half - 3, x, y);
  }
  const isRoad = has(road);
  for (const a of areas) {
    const p = at(a);
    for (const [piece, x, y] of standing(a)) {
      const [, , ww, hh] = S[piece];
      // Nothing stands in the middle of a road, and only reefs are in the water.
      let free = true;
      if (a.habitat !== "deserto") for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) if (isRoad(p.x + i, p.y + j)) free = false;
      if (free) stamp(piece, p.x + x, p.y + y);
    }
  }
  return { w: w * T, h: h * T, ops, road, columns: w };
}

/** Clouds over an area only heard of: [x, y, radius] in pixels. */
export function clouds(a, at) {
  const r = dice(a.id + 31);
  const p = at(a);
  return Array.from({ length: 26 }, (_, i) => [(p.x + ((i % 7) + r()) * (WIDE / 7)) * TILE, (p.y + (Math.floor(i / 7) + r()) * (HIGH / 4)) * TILE, 26 + r() * 22]);
}

/** Draws it all on a canvas. `sheet` is the picture of the tiles, or null. */
export function paint(canvas, map, sheet, room) {
  const { at } = layout(map.areas, room);
  const d = drawing(map, room);
  canvas.width = d.w;
  canvas.height = d.h;
  const c = canvas.getContext("2d");
  c.imageSmoothingEnabled = false;
  if (sheet) for (const [sx, sy, sw, sh, dx, dy] of d.ops) c.drawImage(sheet, sx, sy, sw, sh, dx, dy, sw, sh);
  else {
    c.fillStyle = "#3568b8";
    c.fillRect(0, 0, d.w, d.h);
    for (const a of map.areas) {
      const p = at(a);
      c.fillStyle = COLOURS[a.habitat] ?? COLOURS.pianura;
      c.fillRect(p.x * TILE, p.y * TILE, WIDE * TILE, HIGH * TILE);
    }
    c.fillStyle = "#e9dc8c";
    d.road.forEach((on, i) => on && c.fillRect((i % d.columns) * TILE, Math.floor(i / d.columns) * TILE, TILE, TILE));
  }
  for (const a of map.areas) {
    if (a.seen) continue;
    c.fillStyle = "rgba(226, 232, 244, .5)";
    for (const [x, y, r] of clouds(a, at)) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }
}
