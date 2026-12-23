import { correct, DAY, forGlobe, grade, luck, ORDERS, rose, Voyage } from './game/voyage.js';
import { KM_PER_DEG, loadWorld, mod, wrap } from './game/world.js';
import { $, at, correction, createGlobe, el, rad } from './globe.js';

const SAVE = 'blind-atlas-voyage', MINE = '#14212b', CRUISE_KM = 160, NEAR = 2.5;
const INK = { Alder: '#1d4f91', Brine: '#0f8a94', Cinder: '#b8322a', Drift: '#d07a12', Ember: '#6a3d9a', Flint: '#b0398f',
  Gull: '#2f7d3b', Heron: '#7d8a1e' };
const ENDED = { time: 'Your days are up.', land: 'New land is in sight, so you stopped.', blocked: 'Land or shoals lie close ahead, so you stopped.',
  'hemmed in': 'You are hemmed in by land, so you stopped.', 'no coast': 'There was no coast in sight to follow.' };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const number = (x) => Math.round(x).toLocaleString('en-US');
const degrees = (x, plus, minus) => `${Math.abs(x).toFixed(1)}° ${x < 0 ? minus : plus}`;
const clock = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}h${String(Math.floor(min % 60)).padStart(2, '0')}`;

async function get(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}
function failed(error) {
  $('loading').textContent = 'The ocean did not load. Reload the page to try again.';
  throw error;
}
const world = await get('data/world.bin').then((r) => r.arrayBuffer()).then(loadWorld).catch(failed);
let captains = null;
/** The recorded AI captains and chart rooms. Asked for early, and again if that failed. */
const expedition = () => (captains ??= get('data/four-harbours.json').then((r) => r.json()).catch((error) => { captains = null; throw error; }));
expedition().catch(() => {});
$('loading').remove();
const stage = createGlobe({ primes: [], place: (small) => (small ? { fov: 54, x: 0, y: innerHeight * 0.27 } : { fov: 32, x: -192, y: 0 }) });
const { believed, camera, controls, label } = stage;
at(35, 20, 4.4, camera.position);

// game holds what a voyage needs to be sailed again: the same seed and orders give the same voyage
let game = { harbour: null, ship: 'Wren', seed: crypto.getRandomValues(new Uint32Array(1))[0], orders: [], names: {}, asked: false };
let ship = null, drawn = null, inks = [], time = 0, sailing = null, look = null, table = null;
const order = { action: 'follow', side: 'port', heading: 0, days: 6, stop: true };
const end = { home: false, show: 'reckoned', reveal: false, others: false };

function store() {
  try { localStorage.setItem(SAVE, JSON.stringify(game)); } catch { /* private window: play on without saving */ }
}
function stored() {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE));
    return g && world.ports[g.harbour] && Array.isArray(g.orders) && g.orders.length <= ORDERS ? g : null;
  } catch { return null; }
}

// where the crew thinks things are

function placeAt(hour) {
  const t = drawn.track;
  let k = t.hour.length - 1;
  while (k > 0 && t.hour[k] > hour) k--;
  return believed(t.lat[k], t.lon[k], t.lat_err[k], t.lon_err[k], correction(drawn, t.hour[k]));
}
const here = () => [ship.starLat, ship.portLon + ship.east];
function turnTo(lat, lon, distance = NEAR) {
  look = { to: at(Math.min(Math.max(lat, -80), 80), lon), distance };
  if (still) { camera.position.copy(look.to).multiplyScalar(distance); look = null; }
  stage.touch();
}
let dragged = false;
controls.addEventListener('start', () => { look = null; dragged = true; });

// drawing

function redraw() {
  inks.forEach(stage.erase);
  drawn = forGlobe(ship, drawn?.corrections);
  const legs = [];
  for (let k = 1; k < drawn.track.hour.length; k++) legs.push(k - 1, k);
  inks = [stage.ink(drawn, drawn.track, legs, { color: MINE, group: 'me', width: 1.1, lift: 1.0012, alpha: 0.5 }),
    stage.ink(drawn, drawn.coast, drawn.coast.segments, { color: MINE, group: 'me', width: 2.8, lift: 1.0022, alpha: 1 })];
}
let aim = null;
function drawAim() {
  if (aim) stage.erase(aim);
  aim = null;
  if (!ship || end.home || sailing || order.action !== 'steer') return;
  let [lat, lon] = here();
  const p = { lat: [], lon: [], lat_err: [], lon_err: [], hour: [] }, dashes = [], gap = CRUISE_KM / 6;
  for (let k = 0; k <= order.days * 6 && Math.abs(lat) < 87; k++) {
    p.lat.push(lat); p.lon.push(lon); p.lat_err.push(0); p.lon_err.push(0); p.hour.push(0);
    if (k % 2) dashes.push(k - 1, k);
    lon += gap * Math.sin(order.heading * rad) / (KM_PER_DEG * Math.cos(lat * rad));
    lat += gap * Math.cos(order.heading * rad) / KM_PER_DEG;
  }
  aim = stage.ink({ start: 0, corrections: [null] }, p, dashes, { color: '#b45309', group: 'aim', width: 2, lift: 1.003, alpha: 1 });
  stage.touch();
}

// the dial: land in view around the edge, and the needle that sets the heading

const dial = $('dial');
function svg(tag, attrs, text) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text) n.textContent = text;
  dial.append(n);
}
const spot = (deg, r) => [r * Math.sin(deg * rad), -r * Math.cos(deg * rad)];
function drawDial(view) {
  dial.replaceChildren();
  svg('circle', { class: 'ring', r: 98 });
  view.forEach((km, k) => {
    if (km === null) return;
    const near = 96 - 26 * (1 - Math.min(km, 90) / 100), [a, b] = [k * 45 - 21, k * 45 + 21];
    const [p, q, r, s] = [spot(a, 96), spot(b, 96), spot(b, near), spot(a, near)];
    svg('path', { class: 'land', d: `M${p}A96 96 0 0 1 ${q}L${r}A${near} ${near} 0 0 0 ${s}Z` });
  });
  for (const [t, deg] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) { const [x, y] = spot(deg, 58); svg('text', { x, y }, t); }
  if (order.action === 'steer') {
    const [x, y] = spot(order.heading, 66);
    svg('line', { class: 'needle', x2: x, y2: y });
    svg('circle', { class: 'tip', cx: x, cy: y, r: 9 });
  }
}
function head(deg) {
  order.heading = mod(Math.round(deg), 360);
  showOrder();
}
function dragTo(e) {
  const b = dial.getBoundingClientRect();
  head(Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY) / rad);
}
dial.addEventListener('pointerdown', (e) => { if (sailing) return; order.action = 'steer'; dial.setPointerCapture(e.pointerId); dragTo(e); });
dial.addEventListener('pointermove', (e) => { if (dial.hasPointerCapture(e.pointerId)) dragTo(e); });
dial.addEventListener('keydown', (e) => {
  const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 45, PageDown: -45 }[e.key];
  if (!by || sailing) return;
  e.preventDefault();
  order.action = 'steer';
  head(order.heading + by);
});
stage.onClick((x, y) => {
  const p = ship && !end.home && !sailing && stage.hit(x, y);
  if (!p) return;
  const lat = Math.asin(p.y) / rad, lon = Math.atan2(-p.z, p.x) / rad, [fromLat, fromLon] = here();
  const stretch = (v) => Math.log(Math.tan(Math.PI / 4 + v * rad / 2));
  order.action = 'steer';
  head(Math.atan2(wrap(lon - fromLon) * rad, stretch(lat) - stretch(fromLat)) / rad);
});

// the panel

let view = [];
function showOrder() {
  for (const b of document.querySelectorAll('[data-action]')) b.setAttribute('aria-pressed', String(b.dataset.action === order.action));
  for (const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed', String(b.dataset.side === order.side));
  for (const n of document.querySelectorAll('[data-for]')) n.hidden = n.dataset.for !== order.action;
  $('heading').value = order.heading;
  dial.setAttribute('aria-valuenow', order.heading);
  dial.setAttribute('aria-valuetext', `${order.heading} degrees, ${rose(order.heading)}`);
  $('days-out').textContent = `${order.days} ${order.days === 1 ? 'day' : 'days'}`;
  drawDial(view);
  drawAim();
}

function describe(s) {
  const high = s.high_ground.startsWith('about') ? `High ground ${s.high_ground}.` : 'The shore is low.';
  return `Land lies ${s.from_ship} of you. The shore runs ${s.coast_runs.replace('-', ' to ')}. ${high} The water is ${s.depth_m} m deep.`;
}

function report(result) {
  const box = $('report');
  box.replaceChildren();
  if (result) box.append(el('p', '', ENDED[result.ended]));
  else box.append(el('p', '', `You lie off ${game.harbour}, your home harbour.`));
  for (const s of result?.sightings ?? []) {
    if (!s.note) continue;
    const away = Math.abs(s.ship_east) < 0.05 ? 'exactly at' : `${degrees(s.ship_east, 'east', 'west')} of`;
    box.append(el('p', '', /own harbour/.test(s.note)
      ? `On day ${Math.floor(s.day)} you saw your own harbour. You thought you were ${away} it.`
      : `On day ${Math.floor(s.day)} you passed a harbour town under strange flags, near ${s.coast_lat.toFixed(1)}° north.`));
  }
  const last = ship.sightings.at(-1), now = last?.hour === ship.hour;
  if (result) box.append(el('p', '', now ? describe(last) : 'Open sea all round.'));
  $('name-place').hidden = !result || !now;
  $('place').value = '';
}

function rows(node, head, lines) {
  const tr = (cells, tag) => { const r = el('tr'); cells.forEach((c) => r.append(el(tag, '', c))); return r; };
  node.replaceChildren(tr(head, 'th'), ...lines.map((l) => tr(l, 'td')));
}
const moons = () => [...new Map(ship.sightings.filter((s) => s.moon).map((s) => [s.moon.minutes, s.moon])).values()];

function showSea(result) {
  const left = ORDERS - game.orders.length, me = here();
  $('title').textContent = `The ${game.ship}, out of ${game.harbour}`;
  $('pips').replaceChildren(...Array.from({ length: ORDERS }, (_, k) => el('i', k < game.orders.length ? 'spent' : k === game.orders.length ? 'now' : '')));
  $('pips').setAttribute('aria-label', `${left} of ${ORDERS} orders left`);
  $('day').textContent = Math.floor(ship.hour / DAY);
  $('lat').textContent = degrees(me[0], 'N', 'S');
  $('east').textContent = degrees(ship.east, 'east', 'west');
  $('sail').textContent = left === 1 ? 'Sail. This is your last order' : `Sail. ${left} orders left`;
  report(result);
  view = ship.view();
  const follow = document.querySelector('[data-action="follow"]');
  follow.disabled = !ship.canFollow;
  if (!ship.canFollow) order.action = 'steer';
  rows($('moons'), ['Moon stood highest', 'You thought you were'], moons().map((m) => [m.clock, degrees(m.ship_east, 'east', 'west')]));
  rows($('log'), ['Day', 'Latitude', 'East', 'Shore runs', 'High ground', 'Moon highest'], ship.sightings.map((s) => [
    s.day.toFixed(1), s.coast_lat.toFixed(1), s.coast_east.toFixed(1), s.coast_runs, s.high_ground.replace('about ', ''), s.moon_highest ?? '']));
  if (game.asked) advise();
  showOrder();
}

/** What the harbour's chart room, which was run by Claude in the recorded expedition, worked out about the moon. */
async function advise() {
  const box = $('answer'), m = moons().at(-1);
  table ??= (await expedition()).rooms[game.harbour].rulings.at(-1).moon;
  $('ask').hidden = true;
  const first = mod(table.start, 1440), every = table.period;
  box.replaceChildren(
    el('p', '', `“At ${game.harbour} the moon first stands highest at ${clock(first)} on day 0, then again every ${Math.floor(every / 60)} hours ${(every % 60).toFixed(1)} minutes. By a ship’s clock it comes ${table.per_deg.toFixed(1)} minutes later for each degree you are east of here, and earlier if you are west.”`),
    el('p', 'soft', `The chart room at ${game.harbour} is run by Claude. It worked this out from its own ships’ logs, so it may be a little wrong.`));
  if (!m) { box.append(el('p', '', 'You have no moon reading yet.')); return; }
  const turn = every / table.per_deg, reckoned = m.ship_east - m.shift + ship.shift;
  let fix = mod(m.minutes - table.start, every) / table.per_deg;
  fix += turn * Math.round((reckoned - fix) / turn);
  const by = Math.round((fix - reckoned) * 10) / 10;
  box.append(el('p', '', `Your last reading, ${m.clock}, puts you ${degrees(fix, 'east', 'west')}. You thought ${degrees(reckoned, 'east', 'west')}.`));
  if (Math.abs(by) < 0.1) return;
  const use = el('button', '', `Move my reckoning ${degrees(by, 'east', 'west')}`);
  use.type = 'button';
  use.addEventListener('click', () => { $('shift').value = Math.abs(by); $('way').value = by < 0 ? -1 : 1; $('shift').focus(); });
  box.append(use);
}
$('ask').addEventListener('click', () => { game.asked = true; store(); advise(); });

// orders

for (const b of document.querySelectorAll('[data-action]')) b.addEventListener('click', () => { order.action = b.dataset.action; showOrder(); });
for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => { order.side = b.dataset.side; showOrder(); });
$('days').addEventListener('input', () => { order.days = Number($('days').value); showOrder(); });
$('heading').addEventListener('change', () => head(Number($('heading').value) || 0));
$('heading').addEventListener('input', () => { order.heading = mod(Math.round(Number($('heading').value) || 0), 360); drawDial(view); drawAim(); });
$('stop').addEventListener('change', () => { order.stop = $('stop').checked; });
// Enter in a number box sets the number. Only the button spends an order.
for (const id of ['heading', 'shift']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(id).blur(); } });
$('order').addEventListener('submit', (e) => {
  e.preventDefault();
  if (sailing || game.orders.length >= ORDERS) return;
  const typed = Number($('heading').value);
  if (order.action === 'steer' && Number.isFinite(typed)) order.heading = mod(Math.round(typed), 360);
  const shift = Math.min(Math.max(Number($('shift').value) || 0, 0), 60) * Number($('way').value) || 0;
  const given = order.action === 'steer' ? { action: 'steer', heading: order.heading, stop: order.stop } : { action: 'follow', side: order.side };
  sail({ ...given, days: order.days, shift });
});
$('name-place').addEventListener('submit', (e) => {
  e.preventDefault();
  const s = ship.sightings.at(-1), name = $('place').value.trim();
  if (!s || !name) return;
  game.names[s.id] = name;
  store();
  labelSighting(s, name);
  $('name-place').hidden = true;
  stage.touch();
});

const named = new Map();
function labelSighting(s, text) {
  if (named.has(s.id)) { named.get(s.id).textContent = text; return; }
  named.set(s.id, label('', text, () => believed(world.coastLat[s.vertex], world.coastLon[s.vertex], s.lat_err, s.lon_err, correction(drawn, s.hour)),
    () => time >= s.hour, 3));
}

function sail(given) {
  const from = ship.hour, result = ship.execute(given);
  game.orders.push(given);
  store();
  $('shift').value = 0;
  redraw();
  for (const s of result.sightings) if (/strange flags/.test(s.note ?? '')) labelSighting(s, 'Strange flags');
  sailing = { from, to: ship.hour, result, t: 0, takes: still ? 0 : 0.4 + (ship.hour - from) / DAY * 0.45 };
  for (const n of document.querySelectorAll('#order button, #order input, #order select')) n.disabled = true;
  $('sail').textContent = 'Sailing';
  dragged = false;
  drawAim();
}
function arrive() {
  const { result } = sailing;
  sailing = null;
  time = ship.hour;
  for (const n of document.querySelectorAll('#order button, #order input, #order select')) n.disabled = false;
  if (game.orders.length >= ORDERS) goHome();
  else { showSea(result); $('panel').scrollTo({ top: 0 }); }
}

// setting out

for (const [port, [lat]] of Object.entries(world.ports)) {
  const b = el('button', '', port);
  b.append(el('span', '', `${Math.round(lat)}° north`));
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    game.harbour = port;
    for (const o of $('harbours').children) o.setAttribute('aria-pressed', String(o === b));
    $('start').disabled = false;
    face(port);
  });
  $('harbours').append(b);
}
function face(port) {
  const [lat, lon] = world.ports[port], u = stage.globe.material.uniforms;
  u.uPrime.value.x = lon;  // each harbour measures east from itself, so the grid does too
  u.uGrid.value = lon;
  turnTo(lat, lon, 3);
}
label('port', '', () => world.ports[game.harbour], () => game.harbour, 0);
const portLabel = $('labels').lastChild;

function begin() {
  portLabel.textContent = game.harbour;
  ship = new Voyage(world, game.harbour, game.ship[0].toUpperCase(), luck(game.seed));
  let result = null;
  for (const o of game.orders) result = ship.execute(o);
  redraw();
  for (const s of ship.sightings) {
    if (/strange flags/.test(s.note ?? '')) labelSighting(s, 'Strange flags');
    if (game.names[s.id]) labelSighting(s, game.names[s.id]);
  }
  time = ship.hour;
  label('ship', game.ship, () => placeAt(time), () => !end.home, 1).style.setProperty('--ink', MINE);
  $('choose').hidden = true;
  face(game.harbour);
  turnTo(...here());
  if (game.orders.length >= ORDERS) { goHome(); return; }
  $('sea').hidden = false;
  showSea(result);
}
$('degree').textContent = Math.round(KM_PER_DEG * world.told);
$('start').addEventListener('click', () => { game.ship = $('ship').value.trim() || 'Wren'; store(); begin(); });
const before = stored();
if (before?.orders.length) {
  $('resume').hidden = false;
  $('continue').textContent = before.orders.length >= ORDERS ? `See the ${before.ship}’s chart again` : `Continue the voyage of the ${before.ship}`;
  $('continue').addEventListener('click', () => { game = { ...game, ...before }; begin(); });
}

// home again

async function goHome() {
  $('sea').hidden = true;
  end.home = true;
  const run = await expedition().catch(() => null), box = $('home');
  if (!run) {
    box.append(el('p', '', 'The AI captains’ charts did not load. Your voyage is saved. Reload the page to see how you did.'));
    box.hidden = false;
    return;
  }
  const moon = run.rooms[game.harbour].rulings.at(-1).moon, fixed = correct(ship, moon);
  drawn = { ...drawn, corrections: [fixed, fixed, fixed] };
  redraw();
  const first = run.voyages.filter((v) => v.number === 1);
  for (const v of first) stage.ink(v, v.coast, v.coast.segments, { color: INK[v.ship], group: 'others', width: 2, lift: 1.0018, alpha: 0.9 });
  const reckoned = (v) => grade(v, (k) => v.coast.lon_err[k]);
  const charted = grade(drawn, (k) => drawn.coast.lon_err[k] + correction(drawn, drawn.coast.hour[k])[2]);
  const mine = reckoned(drawn);
  const list = [{ name: `${game.ship} (you)`, c: '#e6ebee', you: true, ...mine },
    ...first.map((v) => ({ name: v.ship, c: `var(--${v.ship})`, ...reckoned(v) }))].sort((a, b) => b.right - a.right);
  const rank = list.findIndex((x) => x.you) + 1;

  box.append(el('h1', '', `The ${game.ship} is home`));
  box.append(el('p', 'big', `${number(mine.right)} km`), el('p', '', `of coast in the right place. You saw ${number(mine.seen)} km in all. The rest is more than 50 km too far east or west.`));
  const sec = (title) => { const s = el('section'); s.append(el('h2', '', title)); box.append(s); return s; };
  const rivals = sec(rank === 1 ? 'You beat all eight AI captains' : `You came ${rank === 9 ? 'last' : `number ${rank}`} of nine`);
  const t = el('table'), top = el('tr');
  ['', 'Coast seen', 'In the right place'].forEach((h) => top.append(el('th', '', h)));
  t.append(top, ...list.map((x) => {
    const tr = el('tr', x.you ? 'you' : ''), name = el('th');
    name.append(el('i'), x.name);
    tr.style.setProperty('--c', x.c);
    tr.append(name, el('td', '', `${number(x.seen)} km`), el('td', '', `${number(x.right)} km`));
    return tr;
  }));
  rivals.append(t, el('p', 'soft', `The others are AI captains on their first voyages, with twelve orders each and the same instruments.${game.asked ? ' They had no help with the moon. You did.' : ''}`));
  const room = sec(`What ${game.harbour} makes of your log`);
  room.append(el('p', '', `The chart room at ${game.harbour} is run by Claude. From its own ships’ logs it worked out that the swift moon tells how far east you are. By its moon table, ${number(charted.right)} km of your coast lands in the right place.`));
  room.append(el('p', 'soft', 'Use the buttons above the globe to compare the charts.'));
  const truth = sec('Where were you?');
  truth.id = 'truth';
  truth.append(el('p', '', 'Reveal the world to find out.'));
  const again = sec('Another voyage');
  const b = el('button', 'main', 'Sail again');
  b.addEventListener('click', () => { try { localStorage.removeItem(SAVE); } catch { /* nothing was saved */ } location.reload(); });
  const link = el('p', 'soft'), a = el('a', '', 'Watch the AI captains’ whole expedition');
  a.href = 'index.html';
  link.append(a);
  again.append(b, link);

  document.querySelector('[data-show="charted"]').textContent = `As ${game.harbour} charts it`;
  $('controls').hidden = false;
  box.hidden = false;
  $('panel').scrollTo({ top: 0 });
  turnTo(...world.ports[game.harbour], 4.2);
  showEnd({});
}
function showEnd(change) {
  Object.assign(end, change);
  for (const b of document.querySelectorAll('[data-show]')) b.setAttribute('aria-pressed', String(b.dataset.show === end.show));
  $('others').setAttribute('aria-pressed', String(end.others));
  $('reveal').setAttribute('aria-pressed', String(end.reveal));
  $('labels').classList.toggle('revealed', end.reveal);
  if (change.reveal) {
    $('truth').replaceChildren(el('h2', '', 'You were on Mars'),
      el('p', '', 'The land is the real surface of Mars, measured from orbit. The sea is filled to a shoreline that some scientists see there and others dispute. The swift moon is Phobos. The currents, the winds and your ship are invented.'),
      el('p', '', `Every distance in your log was ${world.told} times the real one, so that the size of the world would not give it away. The scores here are in real kilometers.`));
  }
  stage.touch();
}
for (const b of document.querySelectorAll('[data-show]')) b.addEventListener('click', () => showEnd({ show: b.dataset.show }));
$('others').addEventListener('click', () => showEnd({ others: !end.others }));
$('reveal').addEventListener('click', () => showEnd({ reveal: !end.reveal }));

// every frame

let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(Math.max(nowMs - last, 0) / 1000, 0.1);
  last = nowMs;
  if (sailing) {
    sailing.t += dt;
    const done = sailing.takes ? Math.min(sailing.t / sailing.takes, 1) : 1;
    time = sailing.from + (sailing.to - sailing.from) * done;
    if (!look && !dragged && done < 1) turnTo(...placeAt(time), camera.position.length());
    else if (look) look.to = at(...placeAt(time));
    if (done === 1) arrive();
    stage.touch();
  }
  if (look) {
    const far = camera.position.length(), k = 1 - Math.exp(-dt * 3);
    const to = far + (look.distance - far) * k;
    camera.position.normalize().lerp(look.to, k).normalize().multiplyScalar(to);
    if (camera.position.clone().normalize().distanceTo(look.to) < 0.002 && Math.abs(to - look.distance) < 0.01 && !sailing) look = null;
    stage.touch();
  }
  stage.draw(dt, { time, still, rooms: () => [game.harbour ? 1 : 0, 0, 0, 0],
    want: { round: end.home ? 3 : 0, charted: end.home && end.show === 'charted' ? 1 : 0, truth: end.show === 'truth' ? 1 : 0, reveal: end.reveal ? 1 : 0 },
    shown: (group) => (group === 'others' ? Number(end.others) : 1) });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.game = { get state() { return game; }, get ship() { return ship; }, order, end, camera };
