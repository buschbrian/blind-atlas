import { living } from './game/mars.js';
import { clock, earthSeen, marsNow } from './game/now.js';
import { sky } from './game/planet.js';
import { lay, nearest, POLAR, slice, stand, WIDTHS } from './game/place.js';
import { kmBetween, loadWorld, mod } from './game/world.js';
import { $, at, createGlobe, el } from './globe.js';

const SAVE = 'blind-atlas-explore', SHORE = -3.792, NS = 'http://www.w3.org/2000/svg';
const KINDS = { Crater: 'Crater', Vallis: 'Valley', Mons: 'Mountain', Montes: 'Mountains', Tholi: 'Small domed mountains', Paterae: 'Shallow craters with ragged edges', Fossa: 'Long trench', Mensa: 'Flat-topped hills', Dorsum: 'Ridge', Planum: 'High plain', Patera: 'Shallow crater with a ragged edge',
  Chaos: 'Broken ground', Cavus: 'Steep-sided hollow', Tholus: 'Small domed mountain', Rupes: 'Cliff', Chasma: 'Canyon', Collis: 'Small hills', Catena: 'Chain of craters', Sulcus: 'Grooved ground',
  Scopulus: 'Ragged cliff', Terra: 'Wide stretch of land', Planitia: 'Low plain', Labes: 'Landslide', Unda: 'Dunes', Palus: 'Small plain', Labyrinthus: 'Maze of valleys', Lingula: 'Tongue-shaped plateau',
  Serpens: 'Winding ridge', Fluctus: 'Old flows', Vastitas: 'Vast plain', Macula: 'Dark spot' };
const BROAD = ['Crater', 'Mons', 'Tholus', 'Patera', 'Planitia', 'Planum', 'Terra', 'Vastitas'];
// name, year, latitude, longitude east
const LANDERS = [['Viking 1', 1976, 22.27, 312.05], ['Viking 2', 1976, 47.67, 134.28], ['Pathfinder', 1997, 19.1, 326.75], ['Spirit', 2004, -14.57, 175.48], ['Opportunity', 2004, -1.95, 354.47],
  ['Phoenix', 2008, 68.22, 234.25], ['Curiosity', 2012, -4.59, 137.44], ['InSight', 2018, 4.5, 135.62], ['Perseverance', 2021, 18.44, 77.45], ['Zhurong', 2021, 25.07, 109.93]];
const FAMOUS = ['Olympus Mons', 'Valles Marineris', 'Hellas Planitia', 'Argyre Planitia', 'Utopia Planitia', 'Isidis Planitia', 'Elysium Mons', 'Ascraeus Mons', 'Pavonis Mons', 'Arsia Mons',
  'Noctis Labyrinthus', 'Syrtis Major Planum', 'Planum Boreum', 'Planum Australe', 'Gale', 'Jezero'];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const number = (x) => Math.round(x).toLocaleString('en-US');
const signed = (x, digits = 0) => (Number(x.toFixed(digits)) < 0 ? '−' : '') + Math.abs(x).toFixed(digits);

let world, places, shapes;
try {
  const get = async (name) => { const r = await fetch(`data/${name}`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
  [world, places, shapes] = await Promise.all([get('world.bin').then((r) => r.arrayBuffer()).then(loadWorld), get('places.json').then((r) => r.json()), get('shapes.json').then((r) => r.json())]);
} catch (error) {
  $('loading').textContent = 'Mars did not load. Reload the page to try again.';
  throw error;
}
$('loading').remove();
const ports = Object.entries(world.ports);
let peak = 0, pit = 0;
world.z.forEach((z, k) => { if (z > world.z[peak]) peak = k; if (z < world.z[pit]) pit = k; });
const middle = (k) => [90 - (Math.floor(k / world.cols) + 0.5) * 180 / world.rows, (k % world.cols + 0.5) * 360 / world.cols];

const STOPS = [
  { at: [22.27, 312.05], name: 'Viking 1', says: 'Viking 1 landed here in 1976 and kept working for six years.' },
  { at: middle(peak), name: 'The top of Olympus Mons', says: 'This is the highest ground on Mars, on the tallest volcano we know of. It is so wide and so gentle that you could not see the bottom from here.' },
  { at: [-13.9, 301], name: 'Valles Marineris', says: 'These canyons run for almost 4,000 km. The gold line is the lower 48 states, at true size.', lay: 'The lower 48 states', far: 3.1 },
  { at: [-4.59, 137.44], name: 'Gale crater', says: 'Curiosity landed here in 2012, beside a mountain of layered rock. Some of the layers are mud from an old lake.' },
  { at: [18.44, 77.45], name: 'Jezero crater', says: 'Perseverance landed here in 2021. A river once ran into this crater and filled it with a lake.' },
  { at: middle(pit), name: 'The lowest ground on Mars', says: 'You are in Badwater crater, on the floor of the Hellas basin. It shares its name with the lowest place in North America. The air is the thickest on Mars, and still thinner than anywhere on Earth.' },
  { at: [87, 5], name: 'The north polar ice', says: 'You are standing on layers of water ice, up to about 3 km thick. In winter, dry ice settles on top.' },
  { at: world.ports.Corrow, name: 'Corrow', says: 'The harbour in the game is made up. Its height is not: some scientists think the shore of an ocean ran along here.' },
];
const landed = (lat, lon) => LANDERS.find(([, , a, b]) => kmBetween(lat, lon, a, b) < 60);
const DOWN = -0.5;  // where the Sun is called down
const FINDS = {
  top: ['Stand more than 20 km up', ({ s }) => s.km > 20],
  deep: ['Find air twice as thick as at zero height', ({ s }) => s.mbar > 12],
  sea: ['Stand on the floor of the old sea', ({ lat, lon }) => world.isSea(lat, lon)],
  night: ['Stand where it is night right now', ({ time }) => time.up <= DOWN],
  moon: ['Go where the moon Phobos never rises', ({ s }) => !s.phobos],
  lander: ['Visit a spacecraft', ({ lat, lon }) => Boolean(landed(lat, lon))],
  utah: ['Find a crater named after a town in Utah', ({ near }) => near.inside && near.place[5].includes('Utah')],
  home: ['Come home to one of the four harbours', ({ lat, lon }) => ports.some(([, p]) => kmBetween(lat, lon, ...p) < 60)],
};

const stage = createGlobe({ surface: living(world), place: (small) => (small ? { fov: 50, x: 0, y: innerHeight * 0.22 } : { fov: 32, x: -170, y: 0 }) });
const { camera, label } = stage, look = stage.globe.material.uniforms;
sky(stage.scene, look);
at(5, 290, innerWidth <= 760 ? 4.4 : 3.9, camera.position);
const studio = look.sun.value.clone().normalize(), sunAt = studio.clone();
let daylight = 0;
// the light turns with the camera, or falls from where the Sun really is. Set just before drawing, when the camera has settled
stage.globe.onBeforeRender = () => {
  if (daylight) { const now = marsNow(Date.now()); at(now.lat, now.lon, 1, sunAt).transformDirection(camera.matrixWorldInverse); }
  look.sun.value.copy(studio).lerp(sunAt, daylight).normalize();
  look.uDark.value = 0.22 - 0.17 * daylight;  // how much of the night side shows
};
look.uDrop.value = 9;  // no sea at all

// the names: the widest from afar, more of them from close up
let named = true, lit = false, here = null, trip = -1, gaze = null, far = 0, outline = null;
for (const [name, spot] of ports) label('home', name, () => spot, () => named, 1);
for (const [name, year, a, b] of LANDERS) label('lander', `${name}, ${year}`, () => [a, b], () => named, 0);
for (const [name, lat, lon] of places) if (FAMOUS.includes(name)) label('real', name, () => [lat, lon], () => named, 1.5);
places.filter(([name]) => !FAMOUS.includes(name)).sort((a, b) => b[3] - a[3]).slice(0, 260).forEach(([name, lat, lon, km], k) => {
  label('real', name, () => [lat, lon], () => named && camera.position.length() < (km > 1400 ? 9 : km > 700 ? 3 : 2.3), 2 + k / 1000);
});

function turnTo(lat, lon, distance) {
  gaze = at(lat, lon);
  far = distance ?? Math.min(camera.position.length(), innerWidth <= 760 ? 3.4 : 2.8);
  if (still) { camera.position.copy(gaze).multiplyScalar(far); gaze = null; }
}
for (const what of ['pointerdown', 'wheel']) $('globe').addEventListener(what, () => { gaze = null; }, { passive: true });

// what has been found

const got = new Set();
try { for (const k of JSON.parse(localStorage.getItem(SAVE)) ?? []) if (typeof k === 'string' && Object.hasOwn(FINDS, k)) got.add(k); } catch { /* nothing saved, or a private window */ }
const all = Object.keys(FINDS).length;
function tally() {
  $('tally').textContent = got.size === all ? 'You found everything' : `Things to find: ${got.size} of ${all}`;
  $('finds').replaceChildren(...Object.entries(FINDS).map(([k, [text]]) => el('li', got.has(k) ? 'got' : '', got.has(k) ? `${text} (done)` : text)));
}

// standing somewhere

const svg = (tag, attributes, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attributes)) n.setAttribute(k, v); if (text) n.textContent = text; return n; };
/** What the official list says about a name, in plainer words where it speaks of old maps. */
const whose = (name, origin) => (/albedo/i.test(origin) ? `The name ${name} goes back to a light or dark patch on the maps of early astronomers.` : `About the name ${name}: ${/[.…]$/.test(origin) ? origin : `${origin}.`}`);
const compass = (lat, lon) => `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'south' : 'north'}, ${lon.toFixed(1)}° east`;
function hourOf(h) {
  const m = Math.floor(h * 60) % 1440, hour = Math.floor(m / 60);
  return `${hour % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}
const season = (ls, lat) => ['spring', 'summer', 'autumn', 'winter'][(Math.floor(ls / 90) + (lat < 0 ? 2 : 0)) % 4];

/** picked: a row of the search, which is what the visitor asked for even where a smaller place lies on top. */
function go(lat, lon, { stop, picked, turn = true } = {}) {
  lon = mod(lon, 360);
  const s = stand(world, lat, lon), near = picked?.[4] ? { place: picked, km: 0, inside: true } : nearest(places, lat, lon), now = marsNow(Date.now()), time = clock(lat, lon, now), craft = landed(lat, lon);
  here = { lat, lon, s, near, time };
  const [title, , , km, kind, origin] = near.place, harbour = ports.find(([, p]) => kmBetween(lat, lon, ...p) < 60);
  for (const [id, shown] of [['choose', false], ['spot', true], ['pin', true], ['step', Boolean(stop)], ['tour', !stop]]) $(id).hidden = !shown;
  $('name').textContent = stop?.name ?? picked?.[0] ?? (harbour ? harbour[0] : near.inside ? title : `Near ${title}`);
  $('what').textContent = `${stop || harbour || (picked && !picked[4]) ? `${near.inside ? '' : 'Near '}${title}. ` : ''}${KINDS[kind] ?? kind}${km ? `, ${number(km)} km ${BROAD.includes(kind) ? 'wide' : 'long'}` : kind === 'Crater' ? ', less than 1 km wide' : ''}${near.km > 1 ? `, about ${number(Math.max(near.km, 10))} km away` : ''}. ${compass(lat, lon)}.`;
  $('story').textContent = stop?.says ?? [craft && `${craft[0]} landed near here in ${craft[1]}.`, harbour && 'This harbour is made up. It stands where the shore of the old sea may have been.', whose(title, origin)].filter(Boolean).join(' ');
  facts(s, world.isSea(lat, lon));
  cut(lat, lon, s);
  heavens(s, now, time, lat);
  const fresh = stop ? [] : Object.keys(FINDS).filter((k) => !got.has(k) && FINDS[k][1](here));
  for (const k of fresh) got.add(k);
  if (fresh.length) { try { localStorage.setItem(SAVE, JSON.stringify([...got])); } catch { /* private window */ } }
  $('found').hidden = !fresh.length;
  $('found').textContent = `★ Done: ${fresh.map((k) => FINDS[k][0][0].toLowerCase() + FINDS[k][0].slice(1)).join('; ')}. That makes ${got.size} of ${all}.`;
  tally();
  measure(stop?.lay ?? null);
  if (turn) turnTo(lat, lon, stop?.far);
  $('panel').scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  try { history.replaceState(null, '', `#${lat.toFixed(2)},${lon.toFixed(2)}`); } catch { /* a link is a nicety */ }
}
function facts(s, sea) {
  const share = 1013 / s.mbar, rows = [
    ['Height', `${signed(s.km, 1)} km`, s.km > 8.85 ? `${(s.km / 8.85).toFixed(1)} times as high as Everest` : sea ? 'On the floor of the old sea' : s.km < SHORE ? 'Lower than the old sea’s shore, but cut off from it' : 'Zero is about the average at the equator'],
    ['Air pressure', `about ${s.mbar < 2 ? s.mbar.toFixed(1) : Math.round(s.mbar)} mbar`, `Millibars. It is about ${number(share < 1000 ? Math.round(share / 5) * 5 : Math.round(share / 100) * 100)} times higher at sea level on Earth`],
    ['Warmth', `about ${signed(Math.round(s.celsius / 5) * 5)} °C`, 'A rough yearly average'],
    ['Water', s.boils === null ? 'Cannot be liquid' : `Boils at ${s.boils < 1 ? s.boils.toFixed(1) : Math.round(s.boils)} °C`, s.boils === null ? 'In air this thin, ice turns straight to vapor' : 'A cup of it would soon boil or freeze'],
  ];
  $('facts').replaceChildren(...rows.map(([what, value, note]) => { const d = el('div'), dd = el('dd', '', value); dd.append(el('small', '', note)); d.append(el('dt', '', what), dd); return d; }));
}
/** The land from west to east, with its height drawn larger than its width. */
function cut(lat, lon, s) {
  const polar = Math.abs(lat) > POLAR, way = polar ? 'straight through here' : 'from west to east', line = slice(world, lat, lon), span = line.at(-1).x, heights = line.map((p) => p.km), low = Math.min(...heights), high = Math.max(...heights);
  const tall = Math.max(high - low, 2) * 1.15, base = low - (tall - (high - low)) / 2, X = (x) => x / span * 300, Y = (km) => 92 - (km - base) / tall * 78;
  const g = $('cut'), times = Math.round((78 / tall) / (300 / span)), path = line.map((p) => `${X(p.x).toFixed(1)} ${Y(p.km).toFixed(1)}`).join('L');
  g.replaceChildren(svg('path', { class: 'rock', d: `M-2 112L-2 ${Y(heights[0])}L${path}L302 ${Y(heights.at(-1))}L302 112Z` }));
  if (SHORE > base && SHORE < base + tall) g.append(svg('line', { class: 'shore', x1: 0, x2: 300, y1: Y(SHORE), y2: Y(SHORE) }), svg('text', { x: 298, y: Y(SHORE) - 4, 'text-anchor': 'end' }, 'height of the old shore'));
  g.append(svg('line', { class: 'you', x1: 150, x2: 150, y1: 2, y2: Y(s.km) }), svg('text', { x: 155, y: 10 }, 'you'));
  if (!polar) g.append(svg('text', { x: 4, y: 106 }, 'west'), svg('text', { x: 296, y: 106, 'text-anchor': 'end' }, 'east'));
  g.setAttribute('aria-label', `The land ${way}. It runs between ${signed(low, 1)} and ${signed(high, 1)} km.`);
  $('cut-says').textContent = `${number(span)} km of land ${way}. It rises and falls by ${(high - low).toFixed(1)} km${times > 1 ? `, drawn ${times} times too tall` : ''}.`;
}
function heavens(s, now, time, lat) {
  const earth = earthSeen(Date.now()), up = Math.round(time.up);
  $('night').href = `sky.html#${here.lat.toFixed(2)},${here.lon.toFixed(2)}`;
  $('now').textContent = `It is ${hourOf(time.hour)} by the Sun, in ${season(now.ls, lat)}. ${time.up > DOWN ? `The Sun is ${Math.max(up, 0)}° up.` : 'The Sun is down.'} ${earth.apart < 8 ? 'Earth is lost in its glare' : `Earth is ${earth.evening ? 'an evening' : 'a morning'} star, ${Math.round(earth.apart)}° from the Sun`}, and a message home takes ${Math.round(earth.minutes)} minutes.`;
  const draw = [['Our Moon from Earth', WIDTHS.moon, '#d9dde0', 50], ['The Sun from Mars', WIDTHS.marsSun, '#fff1cf', 150], ['Phobos from here', s.phobos?.wide ?? 0, '#a08c7d', 250]], g = $('sky');
  g.replaceChildren(...draw.flatMap(([text, wide, fill, x]) => [wide ? svg('circle', { cx: x, cy: 28, r: wide * 48, fill }) : svg('text', { x, y: 31, 'text-anchor': 'middle' }, 'never rises'), svg('text', { x, y: 70, 'text-anchor': 'middle' }, text)]));
  g.setAttribute('aria-label', `How wide things look, drawn to one scale. Our Moon from Earth: ${WIDTHS.moon}°. The Sun from Mars: ${WIDTHS.marsSun}°. Phobos from here: ${s.phobos ? `${s.phobos.wide.toFixed(2)}°` : 'it never rises'}.`);
  $('moon').textContent = s.phobos ? 'The Sun looks two thirds as wide as it does from Earth. Phobos goes round Mars faster than Mars turns, so it rises in the west and sets in the east.' : 'Phobos orbits so low that the curve of Mars hides it here.';
}

// a place from Earth, laid on the ground

function measure(name) {
  if (outline) { stage.erase(outline); outline = null; }
  for (const b of $('sizes').children) b.setAttribute('aria-pressed', String(b.textContent === name));
  if (!name) return;
  const ring = lay(shapes[name], here.lat, here.lon), zero = ring.map(() => 0), pairs = ring.slice(1).flatMap((_, k) => [k, k + 1]);
  outline = stage.ink({ corrections: [], start: 0 }, { lat: ring.map((p) => p[0]), lon: ring.map((p) => p[1]), lat_err: zero, lon_err: zero, hour: zero }, pairs, { color: '#ffc56b', group: 'size', width: 3, lift: 1.003, alpha: 1 });
}
for (const name of Object.keys(shapes)) {
  const b = el('button', '', name);
  b.type = 'button';
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    measure(on ? name : null);
    if (on) turnTo(here.lat, here.lon, ['Australia', 'The lower 48 states'].includes(name) ? 3.1 : 2.4);
  });
  $('sizes').append(b);
}

// ways to get about

function visit(k) { trip = k; $('next').textContent = k === STOPS.length - 1 ? 'Finish the tour' : `Next stop (${k + 2} of ${STOPS.length})`; go(...STOPS[k].at, { stop: STOPS[k] }); }
function leave() { trip = -1; $('step').hidden = true; $('tour').hidden = false; }
$('tour').addEventListener('click', () => { visit(0); $('next').focus({ preventScroll: true }); });
$('next').addEventListener('click', () => { if (trip < STOPS.length - 1) visit(trip + 1); else quit(); });
const quit = () => { leave(); $('tour').focus({ preventScroll: true }); };  // not the search box: that would open a phone's keyboard
$('leave').addEventListener('click', quit);
const wander = (...spot) => { leave(); go(...spot); };
$('anywhere').addEventListener('click', () => wander(Math.asin(Math.random() * 2 - 1) * 180 / Math.PI, Math.random() * 360));
const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const want = plain($('query').value.trim()), pick = (p) => { $('matches').replaceChildren(); $('query').value = ''; $('query').blur(); wander(p[1], p[2], { picked: p }); $('name').focus({ preventScroll: true }); };
  if (!want) return;
  const list = [...LANDERS.map(([name, , lat, lon]) => [name, lat, lon, 0, '', '']), ...ports.map(([name, p]) => [name, ...p, 0, '', '']), ...places];
  const score = (p) => { const n = plain(p[0]); return n === want ? 0 : n.startsWith(want) ? 1 : n.includes(want) ? 2 : plain(p[5]).includes(want) ? 3 : 9; };
  const hits = list.map((p) => [score(p), p]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0] || b[1][3] - a[1][3]);
  if (hits.length === 1 || hits[0]?.[0] === 0) { pick(hits[0][1]); return; }
  $('matches').replaceChildren(...(hits.length ? hits.slice(0, 8).map(([, p]) => { const b = el('button', '', p[0]); b.type = 'button'; b.addEventListener('click', () => pick(p)); return b; })
    : [el('p', '', 'No place on Mars has that in its name or its story.')]));
});
stage.onClick((x, y) => {
  const p = stage.hit(x, y);
  if (p) wander(Math.asin(Math.min(Math.max(p.y / p.length(), -1), 1)) * 180 / Math.PI, Math.atan2(-p.z, p.x) * 180 / Math.PI, { turn: innerWidth <= 760 });
});
const toggle = (id, act) => $(id).addEventListener('click', () => { const on = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', String(on)); act(on); });
toggle('light', (on) => { lit = on; });
toggle('signs', (on) => { named = on; });

$('ways').hidden = false;
$('controls').hidden = false;
tally();
const link = location.hash.slice(1).split(',').map(Number);
if (link.length === 2 && link.every(Number.isFinite) && Math.abs(link[0]) <= 90) go(...link);

let last = performance.now();
function frame(ms) {
  const dt = Math.min(Math.max(ms - last, 0) / 1000, 0.1), k = still ? 1 : 1 - Math.exp(-dt * 2.4);
  last = ms;
  if (gaze) {
    const away = camera.position.length() + (far - camera.position.length()) * k;
    camera.position.normalize().lerp(gaze, k).normalize().multiplyScalar(away);
    if (camera.position.clone().normalize().distanceTo(gaze) < 0.003 && Math.abs(away - far) < 0.01) gaze = null;
  }
  daylight = Math.abs(Number(lit) - daylight) < 0.01 ? Number(lit) : daylight + (Number(lit) - daylight) * k;
  stage.draw(dt, { time: 0, still, live: true, covers: [...$('controls').children].map((n) => n.getBoundingClientRect()), shown: () => 1, want: {} });
  if (here) {
    const [x, y, front] = stage.project(here.lat, here.lon);
    $('pin').style.transform = `translate(${x}px, ${y}px)`;
    $('pin').style.visibility = front ? 'visible' : 'hidden';
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.explore = { go, get here() { return here; }, get got() { return [...got]; } };
