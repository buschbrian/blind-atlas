// The time on Mars right now, and where Earth stands in its sky. The clock is NASA's Mars24 algorithm (Allison and McEwen 2000)
// and the orbits are JPL's approximate positions of the planets, table 1. docs/design.md has the links.

import { mod, wrap } from './world.js';

const rad = Math.PI / 180, sin = (d) => Math.sin(d * rad), cos = (d) => Math.cos(d * rad), LIGHT_MIN = 499.005 / 60;
export const unit = (x) => Math.min(Math.max(x, -1), 1);
export const TT_S = 69.184;  // from UTC to the clock the formulas use, since 2017
const PULLS = [[.0071, 2.2353, 49.409], [.0057, 2.7543, 168.173], [.0039, 1.1177, 191.837], [.0037, 15.7866, 21.736], [.0021, 2.1354, 15.704], [.0020, 2.4694, 95.528], [.0018, 32.8493, 49.095]];

/** ls: the season as an angle, 0 at the start of northern spring. lat and lon: where the Sun stands overhead. ms: Unix time. */
export function marsNow(ms, ttS = TT_S) {
  const jd = 2440587.5 + ms / 864e5 + ttS / 86400, t = jd - 2451545, M = 19.3871 + 0.52402073 * t;
  const pull = PULLS.reduce((s, [a, tau, phi]) => s + a * cos(0.985626 * t / tau + phi), 0);
  const centre = (10.691 + 3e-7 * t) * sin(M) + 0.623 * sin(2 * M) + 0.05 * sin(3 * M) + 0.005 * sin(4 * M) + 0.0005 * sin(5 * M) + pull;
  const ls = mod(270.3871 + 0.524038496 * t + centre, 360);
  const eot = 2.861 * sin(2 * ls) - 0.071 * sin(4 * ls) + 0.002 * sin(6 * ls) - centre;
  const mean = mod(24 * ((jd - 2451549.5) / 1.0274912517 + 44796 - 0.0009626), 24);
  return { ls, eot, mean, lat: Math.asin(0.42565 * sin(ls)) / rad, lon: mod(180 - mean * 15 - eot, 360) };
}

/** The time by the Sun at a spot, in hours, and how high the Sun stands. */
export function clock(lat, lon, now) {
  const past = wrap(lon - now.lon);
  return { hour: mod(12 + past / 15, 24), up: Math.asin(unit(sin(now.lat) * sin(lat) + cos(now.lat) * cos(lat) * cos(past))) / rad };
}

const ORBITS = {
  mercury: [[.38709927, .00000037], [.20563593, .00001906], [7.00497902, -.00594749], [252.25032350, 149472.67411175], [77.45779628, .16047689], [48.33076593, -.12534081]],
  venus: [[.72333566, .00000390], [.00677672, -.00004107], [3.39467605, -.00078890], [181.97909950, 58517.81538729], [131.60246718, .00268329], [76.67984255, -.27769418]],
  earth: [[1.00000261, .00000562], [.01671123, -.00004392], [-.00001531, -.01294668], [100.46457166, 35999.37244981], [102.93768193, .32327364], [0, 0]],
  mars: [[1.52371034, .00001847], [.09339410, .00007882], [1.84969142, -.00813131], [-4.55343205, 19140.30268499], [-23.94362959, .44441088], [49.55953891, -.29257343]],
  jupiter: [[5.20288700, -.00011607], [.04838624, -.00013253], [1.30439695, -.00183714], [34.39644051, 3034.74612775], [14.72847983, .21252668], [100.47390909, .20469106]],
  saturn: [[9.53667594, -.00125060], [.05386179, -.00050991], [2.48599187, .00193609], [49.95424423, 1222.49362201], [92.59887831, -.41897216], [113.66242448, -.28867794]],
  uranus: [[19.18916464, -.00196176], [.04725744, -.00004397], [.77263783, -.00242939], [313.23810451, 428.48202785], [170.95427630, .40805281], [74.01692503, .04240589]],
  neptune: [[30.06992276, .00026291], [.00859048, .00005105], [1.77004347, .00035372], [-55.12002969, 218.45945325], [44.96476227, -.32241464], [131.78422574, -.00508664]],
};
/** Where a planet is, in au from the Sun, along the plane of Earth's orbit. T: centuries since 2000. */
export function orbit(which, T) {
  const [a, e, tilt, L, peri, node] = ORBITS[which].map(([x, rate]) => x + rate * T), M = wrap(L - peri) * rad;
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 6; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), w = peri - node;
  const u = x * cos(w) - y * sin(w), v = x * sin(w) + y * cos(w);
  return [u * cos(node) - v * cos(tilt) * sin(node), u * sin(node) + v * cos(tilt) * cos(node), v * sin(tilt)];
}

/** Earth from Mars: minutes for a radio message, degrees from the Sun, and whether it follows the Sun down in the evening. */
export function earthSeen(ms) {
  const T = (ms / 864e5 + 2440587.5 - 2451545) / 36525, m = orbit('mars', T), e = orbit('earth', T);
  const away = e.map((x, k) => x - m[k]), sun = m.map((x) => -x), au = Math.hypot(...away);
  const apart = Math.acos(unit(away.reduce((s, x, k) => s + x * sun[k], 0) / au / Math.hypot(...sun))) / rad;
  return { au, minutes: au * LIGHT_MIN, apart, evening: sun[0] * away[1] - sun[1] * away[0] > 0 };
}
