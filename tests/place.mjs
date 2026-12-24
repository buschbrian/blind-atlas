// What the "stand here" page works out, for tests/test_game.py.
import { readFileSync } from 'node:fs';
import { clock, earthSeen, marsNow } from '../viewer/game/now.js';
import { boils, lay, nearest, phobos, slice, stand, sun } from '../viewer/game/place.js';
import { kmBetween, loadWorld } from '../viewer/game/world.js';

const data = (name) => readFileSync(new URL(`../viewer/data/${name}`, import.meta.url));
const world = await loadWorld(data('world.bin')), places = JSON.parse(data('places.json')), shapes = JSON.parse(data('shapes.json'));
const peak = world.z.reduce((best, z, k) => (z > world.z[best] ? k : best), 0), summit = [90 - (Math.floor(peak / world.cols) + 0.5) / 8, (peak % world.cols + 0.5) / 8];
const spots = { peak: summit, olympus: [18.65, 226.2], hellas: [-32.8, 62.0], gale: [-5.4, 137.8], corrow: world.ports.Corrow, canyon: [-13.9, 301], far: [15, 301], seam: [-1.95, 354.47], pole: [89.5, 10], viking: [22.27, 312.05], east: [0, 3], ring: [84.7, 180], range: [1.5, 232] };
const near = (lat, lon) => { const n = nearest(places, lat, lon); return { name: n.place[0], origin: n.place[5], km: n.km, inside: n.inside }; };
const utah = lay(shapes.Utah, 10, 100), at = Date.UTC;
const lats = utah.map((p) => p[0]), top = Math.max(...lats), bottom = Math.min(...lats), low = utah.filter((p) => p[0] < bottom + 0.5).sort((a, b) => a[1] - b[1]);
let day = { au: 9 }, behind = { au: 0 };
for (let d = 0; d < 60; d++) { const ms = at(2025, 0, 1) + d * 864e5 / 2, e = earthSeen(ms); if (e.au < day.au) day = { ms, ...e }; }
for (let d = 0; d < 120; d++) { const ms = at(2025, 11, 1) + d * 864e5, e = earthSeen(ms); if (e.apart < (behind.apart ?? 99)) behind = { ms, ...e }; }
const t0 = marsNow(947116800000, 64.184), spirit = marsNow(1073137591000, 64.184);
console.log(JSON.stringify({
  spots: Object.fromEntries(Object.entries(spots).map(([k, [lat, lon]]) => [k, { lat, lon, ...stand(world, lat, lon), near: near(lat, lon) }])),
  days: [0, 40, 80, -40].map((lat) => sun(lat)), phobos: [0, 60, 70, 71].map(phobos),
  utah: { south: kmBetween(...low[0], ...low.at(-1)), tall: (top - bottom) * Math.PI / 180 * 3389.5 },
  slice: [slice(world, 0, 0), slice(world, 90, 0), slice(world, -89.9, 20)].map((s) => ({ wide: s.at(-1).x, points: s.length, rises: Math.max(...s.map((p) => p.km)) - Math.min(...s.map((p) => p.km)) })),
  atPole: new Set(lay(shapes.Utah, 90, 0).map((p) => Math.round(p[1]))).size, boils: [boils(6.12), boils(6.13)],
  overhead: clock(t0.lat, t0.lon, t0),
  t0, spirit: clock(-14.64, 360 - 184.702, spirit), closest: day, behind,
  before: earthSeen(at(2024, 9, 1)), after: earthSeen(at(2025, 3, 1)),
}));
