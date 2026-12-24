import { harbour, left, OPEN_K, openGround, planet, POLE_K, pressure, TURNS, BOIL_MBAR, warmth, WORK } from './game/climate.js';
import { living } from './game/mars.js';
import { sky } from './game/planet.js';
import { Refill } from './game/refill.js';
import { loadWorld } from './game/world.js';
import { $, at, createGlobe, el } from './globe.js';

const SAVE = 'blind-atlas-restore', MARS_KM2 = 144.4e6, DRY = 9;  // a drop below every sea floor
const JOBS = {
  rods: ['Release warming dust', '+15°', 'Tiny metal rods, blown high into the air, that trap heat.'],
  cap: ['Thaw the polar dry ice', '+6 air, +2°', 'There is one cap of it, in the south.'],
  soil: ['Bake the soil', '+10 air, +3°', 'Digs up a quarter of the planet, 100 m deep.'],
  rock: ['Crush the carbonate rock', '+10 air, +3°', 'If the rock holds as much as the highest guesses.'],
  melt: ['Melt the buried ice', '+38% sea', 'The water Mars still has near its surface.'],
  ship: ['Ship ice from Europa', '+31% sea', 'As much each second as six Amazon Rivers.'],
};
const PLACES = [['Hellas Planitia', -42.4, 70.5], ['Olympus Mons', 18.65, 226.2], ['Utopia Planitia', 46.7, 117.5], ['Argyre Planitia', -49.7, 316], ['Valles Marineris', -14, 301.4]];
const COUNT = ['No harbour lives again', 'One harbour lives again', 'Two harbours live again', 'Three harbours live again', 'All four harbours live again'];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const celsius = (k) => `${Math.round(k - 273.15)} °C`.replace('-', '−');
const small = () => innerWidth <= 760;

let world;
try {
  const r = await fetch('data/world.bin');
  if (!r.ok) throw new Error(`world.bin: ${r.status}`);
  world = await loadWorld(await r.arrayBuffer());
} catch (error) {
  $('loading').textContent = 'Mars did not load. Reload the page to try again.';
  throw error;
}
const refill = new Refill(world), ports = Object.entries(world.ports);
$('loading').remove();
const stage = createGlobe({ surface: living(world), place: (tight) => (tight ? { fov: 50, x: 0, y: innerHeight * 0.22 } : { fov: 32, x: -170, y: 0 }) });
const { camera, controls, label } = stage, look = stage.globe.material.uniforms;
sky(stage.scene, look);
at(38, 60, small() ? 4.4 : 3.9, camera.position);

let done = [], view = 'mars', now = planet(done), shown = { ...now }, gaze = null;
const views = { air: 0, warmth: 0 };
function store() {
  try { localStorage.setItem(SAVE, JSON.stringify(done)); } catch { /* private window: play on without saving */ }
}
function stored() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVE));
    return Array.isArray(list) && list.length <= TURNS && list.every((k) => typeof k === 'string' && Object.hasOwn(WORK, k)) && Object.keys(WORK).every((k) => left(list, k) >= 0) ? list : [];
  } catch { return []; }
}
// the lowest spot on Mars, in Hellas, has the thickest air
const lowest = world.z.reduce((best, z, k) => (z < world.z[best] ? k : best), 0), floorLat = 90 - (Math.floor(lowest / world.cols) + 0.5) * 180 / world.rows;
const hellasOpen = (state) => warmth(floorLat, state) >= POLE_K && pressure(world.z[lowest] * world.stepM / 1000, state) >= BOIL_MBAR;
const towns = (state = now) => ports.map(([name, spot]) => ({ name, spot, ...harbour(spot, state, world, refill) }));
const signs = Object.fromEntries(ports.map(([name, spot]) => [name, label('port', name, () => spot, () => true, 0)]));
for (const [name, lat, lon] of PLACES) label('real', name, () => [lat, lon], () => true, 3);

controls.addEventListener('start', () => { gaze = null; });
function turnTo(lat, lon) {
  const far = camera.position.length();
  gaze = at(lat, lon);
  if (still) { camera.position.copy(gaze).multiplyScalar(far); gaze = null; }
}

const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
/** What a century changed, in a headline and a line. */
function tell(kind, was) {
  const before = towns(was), after = towns(), fresh = after.filter((t, k) => t.alive && !before[k].alive).map((t) => t.name);
  const lost = after.filter((t, k) => !t.alive && before[k].alive).map((t) => t.name), opened = after.filter((t, k) => t.sea && t.open && !(before[k].sea && before[k].open)).map((t) => t.name);
  const ground = openGround(now, world, refill), had = openGround(was, world, refill), frozen = after.filter((t) => !t.open).length;
  if (fresh.length) return [`${list(fresh)} ${fresh.length > 1 ? 'live' : 'lives'} again`, 'The sea is back at the quay, the ice opens in summer, and nobody there needs a sealed suit.'];
  if (lost.length) return [`${list(lost)} ${lost.length > 1 ? 'are' : 'is'} lost again`, 'Warm air spreads upward, so there is less of it down at the shore.'];
  if (!had && ground && !hellasOpen(now)) return ['The first open ground', 'In the lowest canyons near the equator, the air has passed 63 millibars. Hellas is lower still, but too cold.'];
  if (!had && ground) return ['The first open ground', 'On the floor of Hellas, the deepest basin on Mars, the air has passed 63 millibars. Water in your mouth and eyes would no longer boil there, which is where this game stops asking for a sealed suit.'];
  if (kind === 'melt' || kind === 'ship') {
    return now.water < 1 ? ['Water in the lowlands', `The sea stands at ${Math.round(now.water * 100)}% of what it held. ${warmth(46, now) < OPEN_K ? 'Most of it is ice all year.' : warmth(70, now) < OPEN_K ? 'It opens in summer, except in the far north.' : 'It opens in summer.'}`]
      : ['The sea is full', frozen === 4 ? 'It has reached its old shore, and it is frozen at every harbour all year.' : frozen ? 'It has reached its old shore, but parts of it never thaw.' : 'It has reached its old shore, and it opens in summer.'];
  }
  if (kind === 'rods') return opened.length ? ['The ice breaks', `The sea now opens in summer at ${list(opened)}. The air there is ${Math.round(pressure(0, now))} millibars.`] : ['Warmer', `The yearly average at the equator is now ${celsius(warmth(0, now))}. It was ${celsius(warmth(0, planet([])))}.`];
  return ['Thicker air', `The air is ${(now.air / 6).toFixed(1).replace('.0', '')} times what it was. At the old shoreline it is ${Math.round(pressure(0, now))} millibars. A harbour needs ${BOIL_MBAR}.`];
}

for (const [kind, [title, gain, small]] of Object.entries(JOBS)) {
  const b = el('button');
  b.type = 'button';
  b.dataset.kind = kind;
  b.append(el('span', '', title), el('b', '', gain), el('small', '', small));
  b.addEventListener('click', () => {
    if (done.length >= TURNS || !left(done, kind)) return;
    const was = now;
    done.push(kind);
    now = planet(done);
    store();
    show(tell(kind, was));
    if (kind === 'melt' || kind === 'ship' || towns().filter((t) => t.alive).length > towns(was).filter((t) => t.alive).length) turnTo(48, 110);
    else if (!hellasOpen(was) && hellasOpen(now)) turnTo(-30, 70);
    else if (!openGround(was, world, refill) && openGround(now, world, refill)) turnTo(-14, 301);
    $('panel').scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    // the button may be gone or spent: a keyboard goes on from the next one that works
    if (done.length >= TURNS) $('done').querySelector('.main').focus({ preventScroll: true });
    else if (b.disabled) $('jobs').querySelector('button:enabled').focus({ preventScroll: true });
  });
  $('jobs').append(b);
}

const row = (cells, tag) => { const r = el('tr'); for (const c of cells) r.append(el(tag, '', c)); return r; };
function show([headline, report]) {
  const over = done.length >= TURNS, all = towns(), ground = openGround(now, world, refill);
  $('pips').replaceChildren(...Array.from({ length: TURNS }, (_, k) => el('i', k < done.length ? 'spent' : k === done.length ? 'now' : '')));
  $('pips').setAttribute('aria-label', `${TURNS - done.length} of ${TURNS} centuries left`);
  for (const b of $('jobs').children) {
    const n = left(done, b.dataset.kind);
    b.disabled = !n;
    b.querySelector('small').textContent = n ? `${JOBS[b.dataset.kind][2]} ${n} left.` : 'Nothing more to get here.';
  }
  $('jobs').hidden = over;
  const needs = row(['To live', 'Open', `${celsius(OPEN_K)}`, String(BOIL_MBAR)], 'td');
  needs.className = 'needs';
  $('towns').replaceChildren(row(['Harbour', 'Sea', 'Warmth', 'Air'], 'th'), needs, ...all.map((t) => {
    const r = row([t.name, !t.sea ? 'Dry' : t.open ? 'Open' : 'Frozen', celsius(warmth(t.spot[0], now)), String(Math.round(t.mbar))], 'td'), name = el('th', '', `${t.alive ? '★ ' : ''}${t.name}`);
    name.scope = 'row';
    if (t.alive) name.setAttribute('aria-label', `${t.name}, alive`);
    r.firstChild.replaceWith(name);
    r.className = t.alive ? 'alive' : '';
    signs[t.name].classList.toggle('alive', t.alive);
    return r;
  }));
  $('undo').hidden = !done.length;
  $('air').textContent = `${now.air} mbar`;
  $('warm').textContent = `${Math.round(now.warm)}°`;
  $('open').textContent = !ground ? 'None' : ground < 1e5 ? `${Math.max(Math.round(ground / 1000), 1)},000 km²` : `${ground < 1e6 ? (ground / 1e6).toFixed(1) : Math.round(ground / 1e6)}M km²`;
  $('headline').textContent = headline;
  $('report').textContent = report;
  $('done').hidden = !over;
  if (over) finish(all, ground);
}
/** After the last century: what lives, what was missing, and the other way to play it. */
function finish(all, ground) {
  const alive = all.filter((t) => t.alive).length, share = ground / MARS_KM2;
  $('headline').textContent = COUNT[alive];
  $('report').textContent = 'Twelve centuries are gone.';
  const lacks = all.filter((t) => !t.alive).map((t) => {
    const cold = Math.ceil(OPEN_K - warmth(t.spot[0], now)), what = [];
    if (!t.sea) what.push('the sea never reached it');
    if (cold > 0) what.push(`it is ${cold}° too cold for the ice to open`);
    if (!t.air) what.push(`its air is ${Math.round(t.mbar)} millibars, not ${BOIL_MBAR}`);
    return el('li', '', `${t.name}: ${list(what)}.`);
  });
  const again = el('button', 'main', 'Try another twelve'), back = el('p', 'soft'), a = el('a', '', 'Sail the old sea'), walk = el('a', '', 'walk around Mars today'), why = el('ul');
  why.append(...lacks);
  again.type = 'button';
  again.addEventListener('click', () => { done = []; now = planet(done); store(); start(); });
  a.href = 'play.html';
  walk.href = 'explore.html';
  back.append(a, ' or ', walk);
  $('done').replaceChildren(
    el('p', '', ground ? `${share > 0.9 ? 'Nearly all' : share < 0.01 ? 'Less than 1%' : `About ${Math.round(share * 100)}%`} of Mars is open ground, where nobody needs a sealed suit.` : 'There is still nowhere to stand without a sealed suit.'),
    ...(lacks.length ? [why] : []),
    el('p', '', alive === 4 ? 'It takes every one of the twelve centuries to do that. Only a few mixes of work manage it.'
      : share > 0.9 ? 'You chose the land over the sea. Can you bring back all four harbours instead?' : 'All four can be saved, but there is not a century to spare.'),
    again, back);
}
const centuries = () => (TURNS - done.length === 1 ? '1 century' : `${TURNS - done.length} centuries`);
function start() {
  $('choose').hidden = true;
  $('work').hidden = false;
  $('controls').hidden = false;
  show(done.length ? ['Where you left off', `${centuries()} left.`] : ['Where do you begin?', 'Mars is dry, frozen and nearly airless. Pick the work for the first century.']);
  $('panel').scrollTo({ top: 0 });
  // the button that was pressed is gone
  (done.length >= TURNS ? $('done').querySelector('.main') : $('jobs').querySelector('button:enabled')).focus({ preventScroll: true });
}
$('begin').addEventListener('click', start);
$('undo').addEventListener('click', () => {
  done.pop();
  now = planet(done);
  store();
  show(['One century taken back', `${centuries()} left.`]);
  if (!done.length) $('jobs').querySelector('button:enabled').focus({ preventScroll: true });
});
$('begin').hidden = false;
done = stored();
now = planet(done);
if (done.length) $('begin').textContent = done.length >= TURNS ? 'See your Mars again' : 'Carry on';

const KEYS = { air: ['2 mbar', 'line: 63', '190'], warmth: ['−98 °C', 'lines: −49, −16', '27 °C'] };
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => {
  view = b.dataset.view;
  for (const o of document.querySelectorAll('[data-view]')) o.setAttribute('aria-pressed', String(o === b));
  $('key').hidden = view === 'mars';
  $('key').className = view;
  $('key').querySelector('span').replaceChildren(...(KEYS[view] ?? []).map((t) => el('b', '', t)));
});

// every frame: the planet eases toward what the work has made of it

const thin = [.40, .24, .14], thick = [.26, .50, .78];
let last = performance.now();
function frame(ms) {
  const dt = Math.min(Math.max(ms - last, 0) / 1000, 0.1), k = still ? 1 : 1 - Math.exp(-dt * 1.7), quick = still ? 1 : 1 - Math.exp(-dt * 5);
  last = ms;
  for (const what of ['air', 'warm', 'water']) shown[what] += (now[what] - shown[what]) * k;
  if (Math.abs(now.water - shown.water) < 0.002) shown.water = now.water;
  for (const name of ['air', 'warmth']) views[name] += (Number(view === name) - views[name]) * quick;
  look.uAir.value = shown.air;
  look.uWarm.value = shown.warm;
  look.uWater.value = shown.water;
  look.uDrop.value = shown.water > 0.001 ? (shown.water < 1 ? refill.drop(shown.water) : 0) : DRY;
  look.uView.value.set(views.air, views.warmth);
  const haze = Math.min((shown.air - 6) / 60, 1);
  look.glow.value.set(...thin.map((x, i) => x + (thick[i] - x) * haze));
  if (!still) look.uClock.value += dt;
  if (gaze) {
    const far = camera.position.length();
    camera.position.normalize().lerp(gaze, 1 - Math.exp(-dt * 2)).normalize().multiplyScalar(far);
    if (camera.position.clone().normalize().distanceTo(gaze) < 0.01) gaze = null;
  }
  stage.draw(dt, { time: 0, still, live: true, covers: [$('controls').firstElementChild, $('key')].map((n) => n.getBoundingClientRect()).filter((b) => b.width), shown: () => 1, want: {} });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.restore = { get done() { return done; }, get now() { return now; } };
