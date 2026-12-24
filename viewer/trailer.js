// A trailer that plays like a video but is drawn live by the game. Everything on the screen follows from the time t and the
// viewer's picks, so the bar can go to any moment. At the gates the viewer picks something. If nobody does, it plays on.
import { DAY, doubtAt, forGlobe, grade, landfall, luck, Voyage } from './game/voyage.js';
import { bearing, kmBetween, loadWorld, step } from './game/world.js';
import { Seen, SKIES, sky, surface } from './game/planet.js';
import { $, at, createGlobe, el, rad } from './globe.js';

const UNKNOWN = 'Somewhere unknown', SAVE = 'blind-atlas-voyage-2', ORDERS = 8, CREAM = '#ffe9c4', LEG = 6 * DAY;
const INK = { Alder: '#6fa8e8', Brine: '#4fc3c7', Cinder: '#f08a7d', Drift: '#f2b35e', Ember: '#b79af0', Flint: '#ec8fd2', Gull: '#7fd18c', Heron: '#cdd75a' };
const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
// a sky in the game comes from the voyage's seed, so each sky has a shore of its own: seeds that go well both ways
const SHORES = [[1, 'Honey haze', 318], [2, 'Violet storm', 3451], [4, 'Frozen white', 1635], [5, 'Pink dusk', 1600], [6, 'Jade fog', 305], [3, 'Northern lights', 1604]];
const PLACES = ['Cape Nearly', 'The Doorstep', 'Second Thoughts'];

const T = { open: 0, sky: 6.5, ship: 15, way: 19.5, sail: 27, names: 32, doubt: 40, guess: 47, truth: 57, slide: 60.5, captains: 65.5, argue: 70.5, best: 74, secret: 79.5, end: 86, over: 89 };
const PARTS = [['open', 'The fog'], ['sky', 'Pick a sky', 'gate'], ['ship', 'Your ship'], ['way', 'Pick a way', 'gate'], ['sail', 'The voyage'], ['doubt', 'The doubt'], ['guess', 'Make a guess', 'gate'],
  ['truth', 'The truth'], ['captains', 'The AI captains'], ['secret', 'The secret'], ['end', 'Play it']];
const GATES = { sky: 'ship', way: 'sail', guess: 'truth' };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const low = () => innerHeight <= 500 && innerWidth > innerHeight, small = () => innerWidth <= 760 && !low();
const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const ease = (x) => { const u = clamp(x); return u * u * (3 - 2 * u); };
const during = (a, b) => ease((t - a) / (b - a));
const number = (x) => Math.round(x).toLocaleString('en-US');

const seen = new Seen();
const stage = createGlobe({ surface: surface(seen), place: () => (small() ? { fov: 50, x: 0, y: innerHeight * 0.1 } : low() ? { fov: 32, x: -innerWidth * 0.19, y: 0 } : { fov: 32, x: 0, y: innerHeight * 0.05 }) });
const { believed, camera, project } = stage, look = stage.globe.material.uniforms, tint = sky(stage.scene, look);
stage.controls.enabled = false;
$('boat').style.zIndex = 1;

let t = 0, playing = false, snap = true, world = null, captains = [], voyage = null, inks = [], stamped = '', aimed = false, guessing = 0;
let picks = { sky: null, way: null, guess: null };
const inkTime = { value: 0 }, made = new Map(), turn = { x: 0, y: 0, held: false };

// the voyage the viewer has picked

const shoreNow = () => SHORES.find(([k]) => k === (picks.sky ?? 3));
function sailed(seed, side) {
  const key = `${seed} ${side}`;
  if (!made.has(key)) {
    const start = world.ports[UNKNOWN] = landfall(world, seed), ship = new Voyage(world, UNKNOWN, 'W', luck(seed));
    const ways = ['port', 'starboard'].map((hand) => ({ hand, heading: ship.setsOut(hand) }));
    for (let k = 0; k < ORDERS; k++) ship.execute({ action: 'follow', side, days: 6, shift: 0 });
    const places = PLACES.map((_, k) => ship.sightings.find((s) => s.hour > LEG * (1.5 + k * 1.3)));
    made.set(key, { key, seed, side, start, ways, ship, places, drawn: forGlobe(ship), ring: doubtAt(ship.track, { hour: 0, deg: 0 }, ship.hour) });
    delete world.ports[UNKNOWN];
  }
  return made.get(key);
}
function choose() {
  const next = sailed(shoreNow()[2], picks.way ?? 'port');
  if (next === voyage) return;
  voyage = next;
  inks.forEach(stage.erase);
  const legs = [], { drawn } = voyage;
  for (let k = 1; k < drawn.track.hour.length; k++) legs.push(k - 1, k);
  inks = [stage.ink(drawn, drawn.track, legs, { color: CREAM, group: 'me', width: 1.2, lift: 1.0012, alpha: 0.35 }),
    stage.ink(drawn, drawn.coast, drawn.coast.segments, { color: CREAM, group: 'me', width: 2.4, lift: 1.0022, alpha: 0.95 })];
  for (const m of inks) m.material.uniforms.uTime = inkTime;
  look.uGrid.value = voyage.start[1];
  stamped = '';
  $('ring').replaceChildren(...voyage.ways.map((way) => {
    const b = el('button', 'shore');
    b.innerHTML = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-9 7 7 0 3-7 7Z"/></svg>';
    b.type = 'button';
    b.setAttribute('aria-label', `Follow the shore ${WINDS[Math.round(((way.heading % 360) + 360) % 360 / 45) % 8]}`);
    b.addEventListener('click', () => pick('way', way.hand));
    way.node = b;
    return b;
  }));
}
function clearFog() {
  const { track } = voyage.drawn, points = [];
  for (let k = 0; k < track.hour.length; k += 2) {
    const [lat, lon] = believed(track.lat[k], track.lon[k], track.lat_err[k], track.lon_err[k], [0, 0, 0]);
    points.push([lat, lon, lat - track.lat[k], lon - track.lon[k], track.hour[k]]);
  }
  seen.stamp(points);
}
/** The hour of the voyage at this moment, and where the crew thinks the ship is then. It is where the ship is once the truth is shown. */
const hourAt = () => (t < T.names ? LEG * during(T.sail, T.names) : t < T.doubt ? LEG * (1 + 4 * (t - T.names) / (T.doubt - T.names)) : LEG * (5 + 3 * clamp((t - T.doubt) / (T.guess - T.doubt))));
function placeAt(hour) {
  const { track } = voyage.drawn, h = clamp(hour, 0, track.hour.length - 1), i = Math.min(Math.floor(h), track.hour.length - 2), u = h - i;
  const spot = (k) => believed(track.lat[k], track.lon[k], track.lat_err[k], track.lon_err[k], [0, 0, 0]), a = spot(i), b = spot(i + 1);
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1] - 360 * Math.round((b[1] - a[1]) / 360)) * u];
}
/** The end of the voyage: as the crew has it, and as it is. */
function finish() {
  const { ship } = voyage, off = ship.lonError;
  return { lat: ship.starLat, crew: ship.lon + off, true: [ship.lat, ship.lon], guess: ship.lon + off + (picks.guess ?? guessing) / 100 * voyage.ring };
}

// the script

function verdict() {
  const f = finish(), crew = kmBetween(f.lat, f.crew, f.lat, f.true[1]), you = kmBetween(f.lat, f.guess, f.lat, f.true[1]);
  if (picks.guess === null) return `The crew was ${number(crew)} km out.`;
  if (Math.abs(you - crew) < 10) return `You trusted the crew.\nThey were ${number(crew)} km out.`;
  return you < crew ? `You were ${number(you)} km out.\nThe crew was ${number(crew)} km out.` : `The crew was ${number(crew)} km out.\nYou were ${number(you)} km out.`;
}
const SCRIPT = [
  [0, 'There is an ocean under this fog.'],
  [3.6, 'Nobody will tell you where you are.'],
  [T.sky, () => (picks.sky ? `${SHORES.find(([k]) => k === picks.sky)[1]} it is.` : 'Every sky hides a different shore.\nPick one.')],
  [T.ship, 'You get a ship, a crew and twelve orders.'],
  [T.way, () => (picks.way ? 'Under way.' : 'Which way?\nTap a gold arrow.')],
  [T.sail, 'Each order is up to six days at sea.\nThe fog clears where you go.'],
  [T.names, 'You draw the coast.\nYou name what you find.'],
  [T.doubt, 'Your crew knows how far north you are.\nHow far east is a guess, and it gets worse.'],
  [T.guess, () => (aimed ? 'Lock it in when you are ready.' : 'The ship is somewhere in the gold ring.\nWhere?')],
  [T.truth, verdict],
  [T.slide, 'So your whole map was in the wrong place.'],
  [T.captains, 'Eight AI captains sailed here first, just as blind.\nEvery map came out different.'],
  [T.argue, 'Four AI chart rooms had to decide what to believe.'],
  [T.best, () => `The best captain put ${number(captains[0].km)} km of coast\nin the right place. Your turn.`],
  [T.secret, 'At the end the fog lifts,\nand you find out where you really were.'],
  [T.secret + 3.6, 'That part is a secret.'],
  [T.end, ''],
];

// the camera: a place to look from and how far away, for each moment

function view() {
  const wide = small() ? 4.7 : 4.1, near = small() ? 2.05 : 1.75, [lat, lon] = voyage.start, here = placeAt(hourAt()), f = finish();
  const middle = [f.lat, (f.crew + f.true[1]) / 2], round = [50, lon + 10 + (t - T.captains) * 5];
  const keys = [
    [0, [14, lon - 75 + t * 4.5], wide * 0.93], [T.ship, [22, lon - 75 + t * 4.5], wide], [T.way - 0.4, [lat, lon], near], [T.sail, here, near * 0.97], [T.names, here, near],
    [T.names + 3, here, near * 1.2], [T.doubt, here, near * 1.12], [T.guess, here, near * 1.06], [T.truth + 1, middle, near * 1.06], [T.captains, middle, near * 1.12],
    [T.captains + 2.6, round, wide * 0.95], [T.secret, round, wide * 0.95], [T.end, round, wide * 0.72], [T.over, round, wide * 0.7]];
  const k = Math.max(keys.findLastIndex(([start]) => start <= t), 0), [a, b] = [keys[k], keys[k + 1] ?? keys[k]], u = b === a ? 0 : ease((t - a[0]) / (b[0] - a[0]));
  const spot = at(...a[1]).lerp(at(...b[1]), u).normalize();
  return { lat: Math.asin(spot.y) / rad, lon: Math.atan2(-spot.z, spot.x) / rad, far: a[2] * (b[2] / a[2]) ** u };
}
let clock = 0;
function frame(dt) {
  const hour = hourAt(), f = finish(), truth = during(T.slide, T.slide + 3);
  clock += dt * 1.3;
  look.uClock.value = clock;

  // the sky: the opening one, then each in turn until one is picked
  const turnOf = (t - T.sky) / 1.25, k = clamp(Math.floor(turnOf), 0, SHORES.length - 1);
  const now = picks.sky ?? (t < T.sky ? 5 : SHORES[k][0]);
  tint(SKIES[now], snap ? 1 : 1 - Math.exp(-dt * 5));
  for (const b of $('skies').children) b.setAttribute('aria-pressed', String(Number(b.dataset.sky) === now));

  if (!turn.held) { const back = Math.exp(-dt * 1.4); turn.x *= back; turn.y *= back; }
  const v = view(), goal = at(clamp(v.lat + turn.y, -80, 84), v.lon + turn.x), glide = snap ? 1 : 1 - Math.exp(-dt * 5), far = camera.position.length();
  camera.position.normalize().lerp(goal, glide).normalize().multiplyScalar(snap ? v.far : far + (v.far - far) * glide);
  snap = false;

  const here = placeAt(hour), shown = t > T.ship + 1.5 && t < T.captains + 1;
  look.uHome.value = during(T.ship, T.ship + 2) * (1 - during(T.captains, T.captains + 1.5));
  look.uDoubt.value.set(f.lat, f.crew, voyage.ring, 0);
  if (t > T.doubt && t < T.slide + 0.6) look.uDoubt.value.set(...(t < T.slide ? here : [f.lat, f.crew]), doubtAt(voyage.ship.track, { hour: 0, deg: 0 }, hour), during(T.doubt, T.doubt + 1) * (1 - during(T.slide, T.slide + 0.6)));
  const drew = 1400 * during(T.captains + 1.2, T.captains + 5), fix = during(T.argue, T.argue + 3);
  for (const c of captains) { c.ink.material.uniforms.uTime.value = drew; c.ink.material.uniforms.uTruth.value = fix; }
  const covers = [$('words'), $('scores'), $('top'), $('bar')].filter((n) => !n.hidden).map((n) => n.getBoundingClientRect());
  inkTime.value = t < T.way - 1 ? -1 : hour;
  stage.draw(dt, { time: hour + 9 * during(T.ship + 2, T.way) - 1, still: true, live: true, covers, shown: (group) => (group === 'captain' ? during(T.captains, T.captains + 1) * (1 - 0.85 * during(T.secret + 2, T.end - 1)) : 1 - during(T.captains, T.captains + 1.5) * 0.6),
    want: { round: 0, charted: 0, truth, reveal: 0 } });
  const mark = `${voyage.key} ${truth.toFixed(2)}`;
  if (mark !== stamped) { stamped = mark; clearFog(); }

  // what floats over the globe
  const pin = (id, on, spot) => { const [x, y, front] = project(...spot); $(id).hidden = !on || !front; $(id).style.transform = `translate(${x}px, ${y}px)`; $(id).lastChild.style.marginLeft = `${clamp(x, 46, innerWidth - 46) - x}px`; };
  $('boat').toggleAttribute('hidden', !shown);
  if (shown) {
    const [x, y, front] = project(...here), a = placeAt(hour - 3), b = placeAt(hour + 3);
    const course = hour < 1 ? voyage.ways.find((w) => w.hand === voyage.side).heading : bearing(...a, ...b), [u, w] = project(...step(...here, course, 60));
    $('boat').toggleAttribute('hidden', !front);
    $('boat').style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(u - x, y - w)}rad)`;
    if (gate() === 'way') {
      for (const way of voyage.ways) {
        const [p, q] = project(...step(...here, way.heading, 60)), angle = Math.atan2(p - x, y - q);
        way.node.style.transform = `translate(${x + 78 * Math.sin(angle)}px, ${y - 78 * Math.cos(angle)}px)`;
        way.node.firstChild.style.transform = `rotate(${angle}rad)`;
      }
    }
  }
  pin('mine', (gate() === 'guess' || (t >= T.truth && t < T.slide + 1 && picks.guess !== null)), [f.lat, f.guess]);
  pin('real', t > T.truth + 0.3 && t < T.slide + 3, f.true);
  $('fade').style.opacity = 0.96 * during(T.secret + 3, T.end - 0.4) - 0.52 * during(T.end - 0.2, T.end + 1.4);
  controlsAt();
}

// the page around the globe

const gate = () => Object.keys(GATES).find((g) => t >= T[g] && t < T[GATES[g]]) ?? null;
let said = null, was = null, keys = false;
addEventListener('keydown', () => { keys = true; }, true);
addEventListener('pointerdown', () => { keys = false; }, true);
function controlsAt() {
  const open = gate(), done = open && picks[open] !== null, line = SCRIPT.findLast(([start]) => start <= t)?.[1] ?? '', text = typeof line === 'function' ? line() : line;
  if (text !== said) { said = text; $('caption').textContent = text; if (!still) $('caption').animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'ease-out' }); }
  $('skies').hidden = open !== 'sky';
  $('aim').hidden = open !== 'guess';
  $('ring').hidden = open !== 'way' || done;
  for (const id of ['skies', 'aim']) $(id).classList.toggle('done', Boolean(done));
  const lost = document.activeElement === document.body || document.activeElement.closest('[hidden]');
  if (keys && (open !== was || lost) && !done && document.activeElement !== $('time')) (open === 'sky' ? $('skies').firstChild : open === 'way' ? $('ring').firstChild : open === 'guess' ? $('guess') : lost ? $('play') : null)?.focus({ preventScroll: true });
  was = open;
  $('clock').hidden = !open || done || (open === 'guess' && aimed);
  if (open) $('clock').firstChild.style.transform = `scaleX(${1 - (t - T[open]) / (T[GATES[open]] - T[open])})`;
  $('scores').hidden = t < T.best - 0.6 || t >= T.secret;
  for (const [k, c] of captains.entries()) c.bar.style.transform = `scaleX(${Math.max(c.km / captains[0].km * during(T.best - 0.5 + k * 0.08, T.best + 0.9 + k * 0.08), 0.004)})`;
  $('start').hidden = t > 0 || playing;
  if ($('card').hidden && t >= T.end) $('sail-on').hidden = saved();
  $('card').hidden = t < T.end;
  $('words').hidden = t >= T.end;
  $('time').value = t;
  const part = PARTS.findLast(([start]) => T[start] <= t), clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  $('time').setAttribute('aria-valuetext', `${part[1]}, ${clockText(t)}`);
  $('at').textContent = `${clockText(t)} / ${clockText(T.over)}`;
  PARTS.forEach(([start], i) => { const stop = T[PARTS[i + 1]?.[0] ?? 'over']; $('parts').children[i].firstChild.style.transform = `scaleX(${clamp((t - T[start]) / (stop - T[start]))})`; });
}
function play(on) {
  if (on && t >= T.over) restart();
  playing = on;
  $('glyph').setAttribute('d', on ? 'M6 4h4v16H6ZM14 4h4v16h-4Z' : 'M7 4l13 8-13 8Z');
  $('play').setAttribute('aria-label', on ? 'Pause' : 'Play');
}
function restart() {
  picks = { sky: null, way: null, guess: null };
  aimed = false;
  guessing = $('guess').value = 0;
  t = 0;
  snap = true;
  choose();
}
function pick(what, value) {
  if (gate() !== what || picks[what] !== null) return;
  picks[what] = value;
  choose();
  play(true);
}
function seek(to) {
  t = clamp(to, 0, T.over);
  turn.x = turn.y = 0;
  for (const g of Object.keys(GATES)) if (t < T[GATES[g]]) picks[g] = null;  // back before a gate, it is open again
  if (picks.guess === null) { aimed = false; guessing = $('guess').value = 0; }
  snap = true;
  choose();
}

let last = performance.now();
function tick(nowMs) {
  const dt = clamp((nowMs - last) / 1000, 0, 0.1), open = gate();
  last = nowMs;
  if (playing) {
    const rush = open && picks[open] !== null && T[GATES[open]] - t > 0.9 ? 9 : 1;  // picked: no need to wait for the rest of the gate
    t = Math.min(t + dt * rush, T.over);
    if (open === 'guess' && aimed && picks.guess === null) t = Math.min(t, T.truth - 0.05);  // still choosing: wait
    if (t >= T.over) play(false);
  }
  frame(playing || snap ? dt : 0);
  requestAnimationFrame(tick);
}

$('play').addEventListener('click', () => play(!playing));
$('start').addEventListener('click', () => { play(true); $('play').focus({ preventScroll: true }); });
$('time').max = T.over;
$('time').addEventListener('input', () => seek(Number($('time').value)));
$('time').addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key];
  if (by) { e.preventDefault(); seek(t + by); }
});
$('again').addEventListener('click', () => { restart(); play(true); $('play').focus({ preventScroll: true }); });
addEventListener('keydown', (e) => {
  if (e.key === ' ' && !e.target.closest('button, a, input:not(#time)')) { e.preventDefault(); play(!playing); }
});
const canvas = $('globe');
canvas.addEventListener('pointerdown', (e) => { turn.held = true; turn.from = [e.clientX, e.clientY, turn.x, turn.y]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!turn.held) return;
  const pace = 22 * (camera.position.length() - 1) / innerHeight * 2;
  turn.x = turn.from[2] - (e.clientX - turn.from[0]) * pace;
  turn.y = turn.from[3] + (e.clientY - turn.from[1]) * pace;
});
for (const kind of ['pointerup', 'pointercancel']) canvas.addEventListener(kind, () => { turn.held = false; });
stage.onClick((x, y) => {
  if (gate() !== 'guess') { if (gate() === null && t < T.end) play(!playing); return; }
  const p = stage.hit(x, y), f = finish();
  if (!p || picks.guess !== null) return;
  const lon = Math.atan2(-p.z, p.x) / rad, east = ((lon - f.crew + 540) % 360 + 360) % 360 - 180;
  $('guess').value = clamp(east / voyage.ring, -1, 1) * 100;
  aim();
});
function aim() { aimed = true; guessing = Number($('guess').value); }
$('guess').addEventListener('input', aim);
$('lock').addEventListener('click', () => pick('guess', Number($('guess').value)));

for (const [k, name] of SHORES) {
  const b = el('button', '', name), dot = el('i'), css = (c) => `rgb(${c.map((x) => Math.round(255 * Math.min(x, 1) ** (1 / 2.2)))})`;
  b.type = 'button';
  b.dataset.sky = k;
  dot.style.setProperty('--a', css(SKIES[k].aurora ? [.06, .62, .38] : SKIES[k].cloud));
  dot.style.setProperty('--b', css(SKIES[k].dusk));
  b.prepend(dot);
  b.addEventListener('click', () => pick('sky', k));
  $('skies').append(b);
}
PARTS.forEach(([start, name, kind], i) => { const p = el('i', kind ? 'gate-part' : ''); p.style.flex = T[PARTS[i + 1]?.[0] ?? 'over'] - T[start]; p.title = name; p.append(el('b')); $('parts').append(p); });
PLACES.forEach((name, k) => stage.label('', name, () => { const s = voyage.places[k]; return believed(world.coastLat[s.vertex], world.coastLon[s.vertex], s.lat_err, s.lon_err, [0, 0, 0]); },
  () => voyage?.places[k] && hourAt() >= voyage.places[k].hour && t < T.captains, 1));

async function get(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}
try {
  const [bin, run] = await Promise.all([get('data/world.bin').then((r) => r.arrayBuffer()), get('data/four-harbours.json').then((r) => r.json())]);
  world = await loadWorld(bin);
  captains = run.voyages.filter((v) => v.number === 1).map((v) => {
    const ink = stage.ink({ ...v, start: 0 }, v.coast, v.coast.segments, { color: INK[v.ship], group: 'captain', width: 2.4, lift: 1.002, alpha: 0.95 });
    Object.assign(ink.material.uniforms, { uTime: { value: 0 }, uTruth: { value: 0 } });  // these run on their own time
    return { name: v.ship, ink, km: grade(v, (k) => v.coast.lon_err[k]).right };
  }).sort((a, b) => b.km - a.km);
} catch (error) {
  $('caption').textContent = 'The ocean did not load. Reload the page to try again.';
  throw error;
}
for (const c of captains) {
  const row = el('tr'), bar = el('td'), name = el('th', '', c.name);
  name.scope = 'row';
  c.bar = el('i');
  c.bar.style.setProperty('--c', INK[c.name]);
  bar.append(c.bar);
  row.append(name, bar, el('td', '', `${number(c.km)} km`));
  $('scores').querySelector('tbody').append(row);
}
const you = el('tr', 'you');
you.append(el('th', '', 'You'), el('td'), el('td', '', '?'));
$('scores').querySelector('tbody').append(you);

// the end card can hand this very shore to the game, unless a voyage is already saved there
const saved = () => { try { return localStorage.getItem(SAVE) !== null; } catch { return true; /* private window */ } };
$('sail-on').addEventListener('click', () => {
  if (saved()) return;  // the game will offer that voyage instead
  const order = { action: 'follow', side: voyage.side, days: 6, shift: 0 };
  localStorage.setItem(SAVE, JSON.stringify({ harbour: UNKNOWN, ship: 'Wren', seed: voyage.seed, orders: [order], moved: 0, names: {}, asked: false, sure: { hour: 0, deg: 0 }, dare: null }));
});

choose();
play(!still);
requestAnimationFrame(tick);
window.trailer = { T, seek, play, pick, get t() { return t; }, get picks() { return picks; }, get voyage() { return voyage; } };
