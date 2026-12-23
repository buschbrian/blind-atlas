// The pilot: follows the edge of the water that is wide enough to sail, so narrow inlets and straits count as shore.
// Only the game uses it. The AI captains' ships had none.

import { bearing, KM_PER_DEG, kmBetween, mod } from './world.js';

const PER = 8, ROOM_KM = 25;
const AROUND = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];  // row and column steps, clockwise from north
const rad = Math.PI / 180;

/** Every cell within km of a place. */
function around({ rows, cols }, lat, lon, km, act) {
  const reach = km / KM_PER_DEG, wide = KM_PER_DEG * Math.max(Math.cos(lat * rad), 0.05) / PER, at = lon * PER;
  for (let r = Math.max(Math.floor((90 - lat - reach) * PER), 0); r <= Math.min((90 - lat + reach) * PER, rows - 1); r++) {
    const y = (90 - (r + 0.5) / PER - lat) * KM_PER_DEG;
    for (let c = Math.floor(at - km / wide); c <= at + km / wide; c++) {
      const off = Math.hypot(y, (c + 0.5 - at) * wide);
      if (off <= km) act(r * cols + mod(c, cols), off);
    }
  }
}
/** 1 for each cell of water with room for the ship. */
function roomy(world) {
  if (world.room) return world.room;
  const { rows, cols } = world, room = new Uint8Array(rows * cols);
  for (let k = 0; k < room.length; k++) room[k] = world.isSea(...middle(world, k)) ? 1 : 0;
  for (let i = 0; i < world.coastLat.length; i++) around(world, world.coastLat[i], world.coastLon[i], ROOM_KM, (k) => { room[k] = 0; });
  return (world.room = room);
}
const middle = ({ cols }, k) => [90 - (Math.floor(k / cols) + 0.5) / PER, (k % cols + 0.5) / PER];
const beside = ({ rows, cols }, k, way) => {
  const [dr, dc] = AROUND[mod(way, 8)], r = Math.floor(k / cols) + dr;
  return r < 0 || r >= rows ? -1 : r * cols + mod(k % cols + dc, cols);
};

/** The nearest edge to a ship: a cell with room, and the way from it to a neighbor without. */
export function findEdge(world, lat, lon) {
  const room = roomy(world);
  let best = null, near = Infinity;
  around(world, lat, lon, 90, (k, off) => {
    if (off >= near || !room[k]) return;
    const walls = AROUND.map((_, way) => way).filter((way) => !room[beside(world, k, way)]);
    if (!walls.length || walls.length === 8) return;
    near = off;
    best = { cell: k, walls };
  });
  if (!best) return null;
  const [, i] = world.nearestCoast(lat, lon), land = bearing(...middle(world, best.cell), world.coastLat[i], world.coastLon[i]);
  const apart = (way) => Math.cos((way * 45 - land) * rad);
  return { cell: best.cell, wall: best.walls.reduce((a, b) => (apart(b) > apart(a) ? b : a)) };
}

/** One cell along the edge. hand is 1 to keep the shore to port, -1 to starboard. */
function along(world, { cell, wall }, hand) {
  const room = roomy(world);
  for (let n = 1; n < 8; n++) {
    const way = mod(wall + hand * n, 8), to = beside(world, cell, way);
    if (!room[to]) continue;
    const [r, c] = AROUND[mod(way - hand, 8)], [r1, c1] = AROUND[way];
    return { cell: to, wall: AROUND.findIndex(([a, b]) => a === r - r1 && b === c - c1) };
  }
  return null;
}

/** Go along the edge to the first place at least km from the ship, or as far off as a small island allows. */
export function ahead(world, lat, lon, edge, hand, km) {
  let best = edge, most = -1, first = edge;
  for (let n = 0; n < 4000 && edge; n++) {
    const spot = middle(world, edge.cell), off = kmBetween(lat, lon, ...spot);
    if (off >= km) return { edge, spot };
    if (off > most) { most = off; best = edge; }
    edge = along(world, edge, hand);
    if (edge && edge.cell === first.cell && edge.wall === first.wall) break;
  }
  return most > 8 ? { edge: best, spot: middle(world, best.cell) } : null;
}
