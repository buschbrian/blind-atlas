// The sky from Mars next to NASA's own answers, for tests/test_game.py.
import { readFileSync } from 'node:fs';
import { clock, marsNow } from '../viewer/game/now.js';
import { aim, daysAt, ground, nextDark, pole, skyline, star, sunUp, wanderers } from '../viewer/game/sky.js';
import { loadWorld } from '../viewer/game/world.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const checks = read('./horizons.json'), moons = read('../viewer/data/moons.json'), rad = Math.PI / 180, worst = {}, off = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const centric = (lat) => Math.atan(Math.tan(lat * rad) * (3376.2 / 3396.19) ** 2) / rad;  // NASA counts latitude by the slope of the ground
let suns = 0;
for (const [site, body, ms, ra, dec, az, up, mag, arcsec, au] of checks.rows) {
  const [lat, lon] = checks.sites[site], g = ground(centric(lat), lon, ms), s = wanderers(g, ms, moons)[body], w = worst[body] ??= { apart: 0, among: 0, mag: 0, wide: 0, far: 0, n: 0 };
  const apart = (a, b, c, d) => Math.hypot(off(a, c) * Math.cos(d * rad), b - d);
  const v = s.way, seen = [Math.atan2(v[1], v[0]) / rad, Math.asin(v[2]) / rad];
  w.apart = Math.max(w.apart, apart(s.az, s.up, az, up)); w.among = Math.max(w.among, apart(...seen, ra, dec));
  // NASA's service gives the moons of Mars one brightness for every phase, and leaves out Saturn's rings past 6.5 degrees
  const like = body === 'phobos' ? s.mag - .033 * s.phase : body === 'deimos' ? s.mag - .03 * s.phase : s.mag;
  if (mag !== null && !(body === 'saturn' && s.phase > 6.4) && !(body === 'venus' && s.phase > 163)) w.mag = Math.max(w.mag, Math.abs(like - mag));
  w.wide = Math.max(w.wide, Math.abs(s.wide * 3600 / arcsec - 1)); w.far = Math.max(w.far, Math.abs(s.au / au - 1)); w.n++;
  if (body === 'sun') suns = Math.max(suns, Math.abs(clock(lat, lon, marsNow(ms)).up - s.up));
}
const poles = [[0, 0], [45, 200], [-60, 77]].map(([lat, lon]) => [0, 1e7, 7e10].map((ms) => ({ lat, ...aim(ground(lat, lon, 1.7e12 + ms), star(...pole(daysAt(1.7e12 + ms)))) }))).flat();
const gale = [-4.59, 137.44], photo = Date.UTC(2014, 0, 31, 22, 21), at = wanderers(ground(...gale, photo), photo, moons);
const world = await loadWorld(readFileSync(new URL('../viewer/data/world.bin', import.meta.url))), ridge = skyline(world, ...gale), top = (deg) => Math.max(...ridge.map((belt) => belt[deg * 2]));
const day = Date.UTC(2026, 11, 24, 17), dusk = nextDark(...gale, day), summer = nextDark(86, 5, day);
const inShadow = (from) => { let n = 0; for (let k = 0; k < 1500; k++) n += wanderers(ground(...gale, from), from + k * 6e5, moons).phobos.dark; return n / 1500; };  // share of about ten days
console.log(JSON.stringify({ worst, suns, poles, photo: { sun: at.sun, earth: at.earth, moon: at.moon, sunset: sunUp(...gale, photo - 80 * 6e4) }, sharp: top(145), north: top(0), belts: ridge.length,
  dusk: { hours: (dusk - day) / 36e5, up: sunUp(...gale, dusk), before: sunUp(...gale, dusk - 9e5) }, summer: { days: (summer - day) / 864e5, up: sunUp(86, 5, summer) }, shadow: [Date.UTC(2014, 1, 10), Date.UTC(2014, 7, 12)].map(inShadow) }));
