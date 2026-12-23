// The true world, as in sim/world.py. tests/test_game.py sails the same orders in both and compares them.

export const R_KM = 3389.5;
export const KM_PER_DEG = R_KM * Math.PI / 180;
const PER_DEG = 8;
const rad = Math.PI / 180;

export const mod = (a, b) => ((a % b) + b) % b;
export const wrap = (deg) => mod(deg + 180, 360) - 180;
export const round = (x, digits = 0) => Math.round(x * 10 ** digits) / 10 ** digits;
const lerp = (x, xs, ys) => {
  let i = 1;
  while (i < xs.length - 1 && x > xs[i]) i++;
  const t = Math.min(Math.max((x - xs[i - 1]) / (xs[i] - xs[i - 1]), 0), 1);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
};

export function bearing(lat1, lon1, lat2, lon2) {
  const a = lat1 * rad, b = lat2 * rad, d = (lon2 - lon1) * rad;
  return mod(Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / rad, 360);
}

export function kmBetween(lat1, lon1, lat2, lon2) {
  const h = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(Math.sqrt(h), 1));
}

export function step(lat, lon, heading, km) {
  return [lat + km * Math.cos(heading * rad) / KM_PER_DEG,
    mod(lon + km * Math.sin(heading * rad) / (KM_PER_DEG * Math.cos(lat * rad)), 360)];
}

export async function loadWorld(bytes) {
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new World(await new Response(plain).arrayBuffer());
}

export class World {
  constructor(buffer) {
    const size = new DataView(buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
    let at = 4 + size;
    const take = (Kind, n) => { const a = new Kind(buffer.slice(at, at + n * Kind.BYTES_PER_ELEMENT)); at += n * Kind.BYTES_PER_ELEMENT; return a; };
    Object.assign(this, { rows: head.rows, cols: head.cols, told: head.told, ports: head.ports, moon: head.moon });
    this.phase = head.phase.map((p) => p * rad);
    this.z = take(Int16Array, this.rows * this.cols);
    for (let r = 0; r < this.rows; r++) for (let c = 1, k = r * this.cols + 1; c < this.cols; c++, k++) this.z[k] += this.z[k - 1];
    this.stepM = head.step_m;
    this.sea = take(Uint8Array, Math.ceil(this.rows * this.cols / 8));
    this.coastLat = take(Float64Array, head.coast);
    this.coastLon = take(Float64Array, head.coast);
    this.coastTrend = take(Float32Array, head.coast);
    this.coastLine = take(Uint32Array, head.coast);
    this.xyz = new Float64Array(head.coast * 3);
    for (let i = 0; i < head.coast; i++) this.xyz.set(this.unit(this.coastLat[i], this.coastLon[i]), i * 3);
  }

  unit(lat, lon) {
    const c = Math.cos(lat * rad);
    return [c * Math.cos(lon * rad), c * Math.sin(lon * rad), Math.sin(lat * rad)];
  }

  cell(lat, lon) {
    const r = Math.min(Math.max(Math.trunc((90 - lat) * PER_DEG), 0), this.rows - 1);
    return r * this.cols + Math.trunc(mod(lon, 360) * PER_DEG) % this.cols;
  }

  isSea(lat, lon) {
    const k = this.cell(lat, lon);
    return Boolean(this.sea[k >> 3] & (128 >> (k & 7)));
  }

  /** Meters above the sea. */
  height(lat, lon) { return this.z[this.cell(lat, lon)] * this.stepM; }

  nearestCoast(lat, lon) {
    const [x, y, z] = this.unit(lat, lon), p = this.xyz;
    let best = 9, at = 0;
    for (let i = 0, k = 0; k < p.length; i++, k += 3) {
      const d = (p[k] - x) ** 2 + (p[k + 1] - y) ** 2 + (p[k + 2] - z) ** 2;
      if (d < best) { best = d; at = i; }
    }
    return [2 * R_KM * Math.asin(Math.min(Math.sqrt(best) / 2, 1)), at];
  }

  coastWithin(lat, lon, km) {
    const [x, y, z] = this.unit(lat, lon), p = this.xyz, limit = (2 * Math.sin(km / R_KM / 2)) ** 2, out = [];
    for (let i = 0, k = 0; k < p.length; i++, k += 3) {
      if ((p[k] - x) ** 2 + (p[k + 1] - y) ** 2 + (p[k + 2] - z) ** 2 <= limit) out.push(i);
    }
    return out;
  }

  /** Invented drift, km per hour, as [east, north]. */
  current(lat, lon) {
    const p = this.phase, la = lat * rad, lo = lon * rad;
    return [0.55 * Math.sin(5 * la + p[0]) + 0.3 * Math.sin(2 * lo + p[1]) + 0.2 * Math.cos(3 * lo + 4 * la + p[2]),
      0.2 * Math.sin(3 * lo + p[3]) + 0.12 * Math.cos(4 * la - lo + p[4])];
  }

  boatSpeed(lat, heading) {
    const a = Math.abs(lat), from = a < 28 ? 80 : a < 58 ? 260 : 70;
    return 9.5 * lerp(Math.abs(wrap(heading - from)), [0, 45, 90, 140, 180], [0.45, 0.6, 0.95, 1.0, 0.85]);
  }

  moonCrossing(fromHour, toHour, east) {
    const period = this.moon.period / 60, first = this.moon.start / 60 + east / 360 * period;
    const t = first + Math.ceil((fromHour - first) / period) * period;
    return t < toHour ? t : null;
  }
}
