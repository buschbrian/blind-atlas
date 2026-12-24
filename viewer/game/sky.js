// The sky from a spot on Mars at any moment: which way everything lies, how bright and how wide. Directions are worked out along the
// axes that star positions use (ICRF) and then turned to the ground under your feet. docs/design.md has the sources, and
// tests/horizons.json has NASA's own answers.

import { orbit, TT_S, unit } from './now.js';
import { mod, R_KM } from './world.js';

const rad = Math.PI / 180, sin = (d) => Math.sin(d * rad), cos = (d) => Math.cos(d * rad), AU = 149597870.7, LIGHT_S = 499.004784;
const WIDE = 3396.19, TALL = 3376.2;  // Mars from its middle to the equator and to the poles, km
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), less = (a, b) => a.map((x, k) => x - b[k]), times = (a, k) => a.map((x) => x * k);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b)) / rad;
/** Days since noon on January 1, 2000, on the even clock that orbits keep. */
export const daysAt = (ms) => ms / 864e5 + 2440587.5 + TT_S / 86400 - 2451545;
/** A direction from right ascension and declination, in degrees. */
export const star = (ra, dec) => [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];
const TILT = 23.43928, level = ([x, y, z]) => [x, y * cos(TILT) - z * sin(TILT), y * sin(TILT) + z * cos(TILT)];  // from the plane of Earth's orbit to its equator

/** Mars's north pole among the stars. */
export const pole = (d) => [317.68143 - 0.1061 * d / 36525, 52.8865 - 0.0609 * d / 36525];

/** The ground at a spot: east, north and up as directions among the stars, and where the spot is, in km from the middle of Mars.
    The latitude is counted from the middle of Mars, as on the terrain map. Up is square to the ground of a slightly flat planet. */
export function ground(lat, lon, ms, high = 0) {
  const d = daysAt(ms), [ra, dec] = pole(d), turn = 176.63 + 350.89198226 * d + lon, axis = star(ra, dec);
  const node = [-sin(ra), cos(ra), 0], side = cross(axis, node), out = node.map((x, k) => x * cos(turn) + side[k] * sin(turn));  // straight out from the axis, through this longitude
  const tilt = Math.abs(lat) > 89.999 ? lat : Math.atan(Math.tan(lat * rad) * (WIDE / TALL) ** 2) / rad;
  const up = out.map((x, k) => x * cos(tilt) + axis[k] * sin(tilt)), r = 1 / Math.hypot(cos(lat) / WIDE, sin(lat) / TALL) + high;
  return { east: cross(axis, out), north: axis.map((x, k) => x * cos(tilt) - out[k] * sin(tilt)), up, at: out.map((x, k) => (x * cos(lat) + axis[k] * sin(lat)) * r) };
}
/** Degrees clockwise from north and degrees above level ground. */
export const aim = (g, v) => ({ az: mod(Math.atan2(dot(v, g.east), dot(v, g.north)) / rad, 360), up: Math.asin(unit(dot(v, g.up) / len(v))) / rad });

/** Our Moon from Earth in km (the short series of the Astronomical Almanac, good to about 0.3 degrees). */
function moon(T) {
  const lon = 218.32 - 1.397 * T + 481267.881 * T + 6.29 * sin(135 + 477198.87 * T) - 1.27 * sin(259.3 - 413335.36 * T) + 0.66 * sin(235.7 + 890534.22 * T) + 0.21 * sin(269.9 + 954397.74 * T) - 0.19 * sin(357.5 + 35999.05 * T) - 0.11 * sin(186.5 + 966404.03 * T);
  const lat = 5.13 * sin(93.3 + 483202.02 * T) + 0.28 * sin(228.2 + 960400.89 * T) - 0.28 * sin(318.3 + 6003.15 * T) - 0.17 * sin(217.6 - 407332.21 * T);
  const wide = 0.9508 + 0.0518 * cos(135 + 477198.87 * T) + 0.0095 * cos(259.3 - 413335.36 * T) + 0.0078 * cos(235.7 + 890534.22 * T) + 0.0028 * cos(269.9 + 954397.74 * T);
  return times(level(star(lon, lat)), 6378.14 / sin(wide));
}
/** A moon of Mars in km from its middle. p: the numbers that sim/moons.py fits. */
function circling(p, d) {
  const [a, e, tilt, node, nodeRate, low, lowRate, lon, rate, quicker, ra, dec] = p, n = node + nodeRate * d, w = low + lowRate * d, M = (lon + rate * d + quicker * (d / 36525) ** 2 - w) * rad;
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 4; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), u = x * cos(w - n) - y * sin(w - n), v = x * sin(w - n) + y * cos(w - n);
  const f = [u * cos(n) - v * cos(tilt) * sin(n), u * sin(n) + v * cos(tilt) * cos(n), v * sin(tilt)], axis = star(ra, dec), east = [-sin(ra), cos(ra), 0], north = cross(axis, east);
  return [0, 1, 2].map((k) => f[0] * east[k] + f[1] * north[k] + f[2] * axis[k]);
}

const poly = (x, ...c) => c.reduceRight((s, k) => s * x + k, 0), RING = star(40.589, 83.537);
// How bright at 1 au from both the Sun and the eye, by the angle between them (Mallama and Hilton 2018). Smaller is brighter.
const GLOW = {
  mercury: (a) => poly(a, -.613, 6.328e-2, -1.6336e-3, 3.3644e-5, -3.4265e-7, 1.6893e-9, -3.0334e-12), venus: (a) => (a > 163.7 ? poly(a, 236.05828, -2.81914, 8.39034e-3) : poly(a, -4.384, -1.044e-3, 3.687e-4, -2.814e-6, 8.938e-9)),
  earth: (a) => poly(a, -3.99, -1.06e-3, 2.054e-4), moon: (a) => .21 + .026 * a + 4e-9 * a ** 4, jupiter: (a) => poly(a, -9.395, -3.7e-4, 6.16e-4), uranus: () => -7.11, neptune: () => -7,
  saturn: (a, away) => { const open = Math.abs(dot(away, RING)) / len(away); return -8.914 - 1.825 * open + .026 * a - .378 * open * Math.exp(-2.25 * a); },
  phobos: (a) => 11.8 + .033 * a, deimos: (a) => 12.89 + .03 * a,
};
const KM = { sun: 695700, mercury: 2439.7, venus: 6051.8, earth: 6378.1, moon: 1737.4, jupiter: 71492, saturn: 60268, uranus: 25559, neptune: 24764, phobos: 11.1, deimos: 6.2 };
export const BODIES = Object.keys(KM);

/** How many magnitudes the dusty air takes away, for something this high up. Our own sketch of an ordinary season: two fifths of the light
    from straight overhead is lost, and far more from near the horizon. */
export const dimmed = (up) => 0.54 / Math.max(sin(Math.max(up, 0)) + 0.05, 0.05);
/** The faintest thing the eye can pick out while the Sun is this high, or this far down. Our own sketch. */
export const faintest = (sunUp) => Math.min(Math.max(-4 - 0.75 * sunUp, -6), 6.5);
export const DARK = -12;  // where the Sun has to be for a proper night
export const SOL_MS = 88775244, HOUR_MS = SOL_MS / 24;
export const sunUp = (lat, lon, ms) => { const T = daysAt(ms) / 36525; return aim(ground(lat, lon, ms), times(level(orbit('mars', T)), -1)).up; };

/** The next moment when it is dark: now, if it is dark already. null if there is none for a Martian year. */
export function nextDark(lat, lon, ms) {
  for (let k = 0; k < 24 * 6; k++) if (sunUp(lat, lon, ms + k * HOUR_MS / 6) <= DARK) return ms + k * HOUR_MS / 6;
  for (let k = 24; k < 24 * 669; k++) if (sunUp(lat, lon, ms + k * HOUR_MS) <= DARK) return ms + k * HOUR_MS;  // a polar summer
  return null;
}

/** Whether a moon of Mars ever comes over level ground at a latitude. Both keep close to the equator, and low. */
export const rises = (p, lat) => Math.abs(lat) < Math.acos(R_KM / p[0]) / rad + p[2] + Math.abs(p[11] - 52.8865);

/** The next moment when something stands clear of the land in a dark sky, or null if there is none before `until` or within a Martian year or so.
    key: one of BODIES, or for a fixed spot among the stars, way: its direction. edge(az): how high the land stands. */
export function nextSight({ lat, lon, high = 0, edge, moons }, ms, until, key, way) {
  if (moons[key] && !rises(moons[key], lat)) return null;
  const over = (at, v, least) => { const { az, up } = aim(at, v); return up > Math.max(edge(az) + (least ? 1 : 0), least); };
  const least = key === 'pole' ? 0 : 8, hours = Array.from({ length: 50 }, (_, k) => ground(lat, lon, ms + k * SOL_MS / 50));
  if (way && !hours.some((at) => over(at, way, least))) return null;  // the stars come round every day, so it never clears the land
  for (let day = 0; day < 800; day++) {
    const from = ms + day * SOL_MS;
    if (day > 1 && !way && !moons[key]) { const all = wanderers(ground(lat, lon, from), from, moons); if (angle(all[key].way, all.sun.way) < 11) continue; }
    for (let h = 0, step = day < 2 ? 0.1 : 0.5; h < 24; h += step) {
      const t = from + h * HOUR_MS, sun = t <= until ? sunUp(lat, lon, t) : 90;
      if (t > until) return null;
      if (sun > (way ? DARK : -5)) continue;
      const at = ground(lat, lon, t, high);
      if (way) { if (over(at, way, least)) return t; continue; }
      const s = wanderers(at, t, moons)[key];
      if (s.up > Math.max(edge(s.az) + 1, moons[key] ? 2 : 6) && !s.dark && s.mag + dimmed(s.up) < faintest(sun) - 1.5) return t;  // clearly, not just barely
    }
  }
  return null;
}

const NEAR = [2, 7, 16, 32, 65, 140, 750];  // km: where each ridge line begins and the last one ends
/** The land against the sky: for six belts of distance, nearest first, the highest angle in each direction, in degrees, clockwise from north.
    The map has one height for every 7 km, so hills smaller than that are missing. */
export function skyline(world, lat, lon, ways = 720) {
  const { z, rows, cols } = world, height = (a, b) => {
    const y = Math.min(Math.max((90 - a) / 180 * rows - 0.5, 0), rows - 1.001), x = mod(b / 360 * cols - 0.5, cols), r = Math.floor(y), c = Math.floor(x), v = y - r, u = x - c, e = (c + 1) % cols;
    return ((z[r * cols + c] * (1 - u) + z[r * cols + e] * u) * (1 - v) + (z[(r + 1) * cols + c] * (1 - u) + z[(r + 1) * cols + e] * u) * v) * world.stepM / 1000;
  };
  const eye = height(lat, lon) + 0.002, belts = NEAR.slice(1).map(() => new Float32Array(ways).fill(-90)), sa = sin(lat), ca = cos(lat);
  for (let k = 0; k < ways; k++) {
    const h = k / ways * 360;
    for (let km = NEAR[0]; km < NEAR.at(-1); km *= 1.03) {
      const d = km / R_KM, s = Math.min(Math.max(sa * Math.cos(d) + ca * Math.sin(d) * cos(h), -1), 1);
      const b = lon + Math.atan2(sin(h) * Math.sin(d), ca * Math.cos(d) - sa * Math.sin(d) * cos(h)) / rad, far = R_KM + height(Math.asin(s) / rad, b);
      const up = Math.atan2(far * Math.cos(d) - R_KM - eye, far * Math.sin(d)) / rad, belt = belts[NEAR.findIndex((x) => km < x) - 1];
      if (up > belt[k]) belt[k] = up;
    }
  }
  return belts;
}

/** Everything that moves, from a spot on the ground: direction, brightness, width in degrees, distance in au. dark: in the shadow of Mars. */
export function wanderers(g, ms, moons) {
  const T = daysAt(ms) / 36525, mars = orbit('mars', T), here = times(g.at, 1 / AU), out = {};
  const sun = times(level(mars), -1);  // from Mars
  const seen = (name, away, fromSun, dark = false) => {
    const au = len(away), r = fromSun && len(fromSun), phase = fromSun ? angle(away, fromSun) : 0;
    out[name] = { ...aim(g, away), lit: fromSun && times(fromSun, -1 / len(fromSun)), way: times(away, 1 / au), au, wide: 2 * Math.asin(KM[name] / AU / au) / rad, mag: fromSun ? 5 * Math.log10(r * au) + GLOW[name](phase, away) : -26.71 + 5 * Math.log10(au), phase, dark };
  };
  seen('sun', less(sun, here));
  for (const name of ['mercury', 'venus', 'earth', 'jupiter', 'saturn', 'uranus', 'neptune']) {
    let from, away, late = 0, side = null;
    for (let k = 0; k < 2; k++) {  // where it was when the light left
      const then = T - late / 36525 / 86400;
      from = level(orbit(name, then));
      if (name === 'earth') { side = times(moon(then), 1 / AU); from = less(from, times(side, 1 / 82.3)); }  // the orbit is that of Earth and the Moon together
      away = less(less(from, level(mars)), here);
      late = len(away) * LIGHT_S;
    }
    seen(name, away, from);
    if (side) seen('moon', away.map((x, k) => x + side[k]), from.map((x, k) => x + side[k]));
  }
  for (const [name, p] of Object.entries(moons)) {
    const spot = circling(p, daysAt(ms)), toSun = times(sun, 1 / len(sun)), along = dot(spot, toSun);
    const dark = along < 0 && len(less(spot, times(toSun, along))) < R_KM;
    seen(name, less(times(spot, 1 / AU), here), less(times(spot, 1 / AU), sun), dark);
  }
  return out;
}
