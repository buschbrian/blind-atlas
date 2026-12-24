// The sky from Mars next to NASA's own answers, for tests/test_game.py.
import { readFileSync } from 'node:fs';
import { clock, earthSeen, marsNow } from '../viewer/game/now.js';
import { height } from '../viewer/game/place.js';
import { aim, daysAt, dimmed, faintest, ground, nextDark, nextSight, pole, rises, skyline, star, sunUp, wanderers } from '../viewer/game/sky.js';
import { loadWorld } from '../viewer/game/world.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const checks = read('./horizons.json'), moons = read('../viewer/data/moons.json'), rad = Math.PI / 180, worst = {}, off = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const centric = (lat) => Math.atan(Math.tan(lat * rad) * (3376.2 / 3396.19) ** 2) / rad;  // NASA counts latitude by the slope of the ground
let suns = 0, lit = 0;
for (const [site, body, ms, ra, dec, az, up, mag, arcsec, au] of checks.rows) {
  const [lat, lon] = checks.sites[site], g = ground(centric(lat), lon, ms), s = wanderers(g, ms, moons)[body], w = worst[body] ??= { apart: 0, among: 0, mag: 0, wide: 0, far: 0, n: 0 };
  const apart = (a, b, c, d) => Math.hypot(off(a, c) * Math.cos(d * rad), b - d);
  const v = s.way, seen = [Math.atan2(v[1], v[0]) / rad, Math.asin(v[2]) / rad];
  w.apart = Math.max(w.apart, apart(s.az, s.up, az, up)); w.among = Math.max(w.among, apart(...seen, ra, dec));
  // NASA's service gives the moons of Mars one brightness for every phase, and leaves out Saturn's rings past 6.5 degrees
  const like = body === 'phobos' ? s.mag - .033 * s.phase : body === 'deimos' ? s.mag - .03 * s.phase : s.mag;
  if (mag !== null && !(body === 'saturn' && s.phase > 6.4)) w.mag = Math.max(w.mag, Math.abs(like - mag));
  w.wide = Math.max(w.wide, Math.abs(s.wide * 3600 / arcsec - 1)); w.far = Math.max(w.far, Math.abs(s.au / au - 1)); w.n++;
  if (s.lit) lit = Math.max(lit, Math.abs(Math.acos(Math.min(Math.max(-(s.lit[0] * v[0] + s.lit[1] * v[1] + s.lit[2] * v[2]), -1), 1)) / rad - s.phase));  // full when the Sun is behind the eye
  if (body === 'sun') suns = Math.max(suns, Math.abs(clock(lat, lon, marsNow(ms)).up - s.up));
}
const poles = [[0, 0], [45, 200], [-60, 77], [90, 10], [-90, 10]].map(([lat, lon]) => [0, 1e7, 7e10].map((ms) => ({ lat, ...aim(ground(lat, lon, 1.7e12 + ms), star(...pole(daysAt(1.7e12 + ms)))) }))).flat();
const gale = [-4.59, 137.44], photo = Date.UTC(2014, 0, 31, 22, 21), at = wanderers(ground(...gale, photo), photo, moons);
const world = await loadWorld(readFileSync(new URL('../viewer/data/world.bin', import.meta.url))), ridge = skyline(world, ...gale), top = (deg) => Math.max(...ridge.map((belt) => belt[deg * 2]));
const day = Date.UTC(2026, 11, 24, 17), dusk = nextDark(...gale, day), summer = nextDark(86, 5, day);
const inShadow = (from) => { let n = 0; for (let k = 0; k < 1500; k++) n += wanderers(ground(...gale, from), from + k * 6e5, moons).phobos.dark; return n / 1500; };  // share of about ten days
// looking for things: every answer has to be a dark enough moment with the thing clear of the land
const spin = (ms, south) => star(...pole(daysAt(ms))).map((x) => (south ? -x : x)), until = Date.UTC(2049, 11, 31, 12), orion = star(84, -1);
const seek = (lat, lon, ms, key, way) => {
  const belts = skyline(world, lat, lon), edge = (az) => Math.max(...belts.map((b) => b[Math.round(az * 2) % 720])), t = nextSight({ lat, lon, edge, moons }, ms, until, key, way);
  if (t === null) return null;
  const at = ground(lat, lon, t), s = way ? aim(at, way) : wanderers(at, t, moons)[key], sun = sunUp(lat, lon, t);
  return { days: (t - ms) / 864e5, clear: s.up > edge(s.az), seen: way ? sun <= -12 : !s.dark && s.mag + dimmed(s.up) < faintest(sun) };
};
const looks = { earth: seek(...gale, day, 'earth'), still: seek(...gale, day, 'pole', spin(day, true)), phobosFar: seek(65, 20, day, 'phobos'), deimosFar: seek(75, 20, day, 'deimos'), orion: seek(18.35, 226.9, Date.UTC(2027, 7, 1), 'orion', orion),
  venus: seek(60, 300, day, 'venus') };
const never = [seek(86, 5, day, 'phobos'), seek(86, 5, day, 'orion', orion), seek(...gale, until - 6e6, 'earth')];
// the highest a moon of Mars gets, just inside and just outside the latitude where it stops rising
const best = (name, lat) => { let top = -90; for (let k = 0; k < 4000; k++) top = Math.max(top, wanderers(ground(lat, 0, photo + k * 9e5), photo + k * 9e5, moons)[name].up); return top; };
const reach = [['phobos', 69], ['phobos', 71], ['deimos', 82.5], ['deimos', 85]].map(([name, lat]) => ({ rises: rises(moons[name], lat), up: best(name, lat) }));
// the top of Olympus Mons is high enough to move Phobos
const olympus = { km: height(world, 18.65, 226.2), moves: 0 };
for (let k = 0; k < 300; k++) {
  const t = photo + k * 6e5, [low, up] = [0, olympus.km].map((km) => wanderers(ground(18.65, 226.2, t, km), t, moons).phobos);
  if (low.up > 0) olympus.moves = Math.max(olympus.moves, Math.hypot(...low.way.map((v, i) => v - up.way[i])) / rad);
}
const evenings = [Date.UTC(2014, 0, 31, 6), photo, Date.UTC(2014, 5, 1)].map((ms) => earthSeen(ms).evening);
console.log(JSON.stringify({ worst, suns, poles, lit, looks, never, olympus, reach, evenings, photo: { sun: at.sun, earth: at.earth, moon: at.moon, sunset: sunUp(...gale, photo - 80 * 6e4) }, sharp: top(145), north: top(0), belts: ridge.length,
  dusk: { hours: (dusk - day) / 36e5, up: sunUp(...gale, dusk), before: sunUp(...gale, dusk - 9e5) }, summer: { days: (summer - day) / 864e5, up: sunUp(86, 5, summer) }, shadow: [Date.UTC(2014, 1, 10), Date.UTC(2014, 7, 12)].map(inShadow) }));
