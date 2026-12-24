import { correct, DAY, doubtAt, forGlobe, grade, landfall, luck, ORDERS, Voyage } from './game/voyage.js';
import { bearing, KM_PER_DEG, kmBetween, loadWorld, mod, step } from './game/world.js';
import { depthMap, Seen, SKIES, sky, surface } from './game/planet.js';
import { Refill } from './game/refill.js';
import { $, at, correction, createGlobe, el, rad } from './globe.js';

const SAVE = 'blind-atlas-voyage-2', LAST_SKY = 'blind-atlas-sky', BEST = 'blind-atlas-best', UNKNOWN = 'Somewhere unknown', DAYS = 6, NEAR = 1.85, CREAM = '#ffe9c4';
const INK = { Alder: '#6fa8e8', Brine: '#4fc3c7', Cinder: '#f08a7d', Drift: '#f2b35e', Ember: '#b79af0', Flint: '#ec8fd2', Gull: '#7fd18c', Heron: '#cdd75a' };
const SHIPS = ['Wren', 'Petrel', 'Kestrel', 'Plover', 'Skua', 'Tern'];
const NAMES = ['Cape Patience', 'Lantern Point', 'Second Thoughts', 'The Long Wait', 'Cold Supper Bay', 'Quiet Head', 'Point Maybe', 'The Doorstep',
  'Borrowed Bay', 'Candle Reach', 'The Lost Glove', 'Kettle Cove', 'Hopeful Shore', 'Cape Nearly', 'Blanket Bay', 'Slow Morning', 'Turnback', 'Far Enough',
  'Salt Kitchen', 'The Elbow', 'Whistle Bay', 'Ropewalk', 'Cape Sorry', 'The Good Chair'];
const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'last'];
const LETTERS = { N: 'north', S: 'south', E: 'east', W: 'west' };
// where spacecraft landed near this sea: name, year, latitude, longitude east. Good to a few tens of km
const LANDERS = [['Viking 1', 1976, 22.27, 312.05], ['Viking 2', 1976, 47.64, 134.29], ['Pathfinder', 1997, 19.1, 326.75], ['Phoenix', 2008, 68.22, 234.25],
  ['Perseverance', 2021, 18.44, 77.45], ['Zhurong', 2021, 25.07, 109.93]];
const FAMOUS = ['Olympus Mons', 'Alba Mons', 'Elysium Mons', 'Utopia Planitia', 'Acidalia Planitia', 'Chryse Planitia', 'Arcadia Planitia', 'Amazonis Planitia',
  'Isidis Planitia', 'Syrtis Major Planum', 'Tempe Terra', 'Arabia Terra', 'Kasei Valles', 'Planum Boreum', 'Lyot', 'Phlegra Montes'];
const ARROW = '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-9 7 7 0 3-7 7Z"/></svg>';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const number = (x) => Math.round(x).toLocaleString('en-US');
const degrees = (x) => `${Math.abs(x).toFixed(1)}°${Math.abs(x) < 0.05 ? '' : x < 0 ? ' west' : ' east'}`;
const toward = (deg) => Math.round(mod(deg, 360) / 45) % 8;
const side = (rose) => WINDS[toward(['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'].indexOf(rose) * 22.5)] ?? LETTERS[rose];

const seen = new Seen();
const stage = createGlobe({ surface: surface(seen), place: (small) => (small ? { fov: 50, x: 0, y: innerHeight * 0.2 } : { fov: 32, x: -170, y: 0 }) });
const { believed, camera, controls, label, project } = stage, look = stage.globe.material.uniforms;
const tint = sky(stage.scene, look);
at(35, 20, 4.2, camera.position);

async function get(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}
let captains = null;
/** The recorded AI captains and chart rooms. Asked for early, and again if that failed. */
const expedition = () => (captains ??= get('data/four-harbours.json').then((r) => r.json()).catch((error) => { captains = null; throw error; }));

// a start somewhere unknown gets a sky of its own, never the same one twice running
const skyOf = (seed) => 1 + seed % (SKIES.length - 1);
function newSeed() {
  let last = null, seed;
  try { last = Number(localStorage.getItem(LAST_SKY)); } catch { /* private window */ }
  do seed = crypto.getRandomValues(new Uint32Array(1))[0]; while (skyOf(seed) === last);
  return seed;
}

// game holds what a voyage needs to be sailed again: the same seed and orders give the same voyage
let game = { harbour: null, ship: SHIPS[0], seed: newSeed(), orders: [], moved: 0, names: {}, asked: false, sure: { hour: 0, deg: 0 }, dare: null };
let world = null, ship = null, drawn = null, inks = [], time = 0, sailing = null, aim = null, ghost = null, course = 0, sky0 = SKIES[0];
const unknown = () => game.harbour === UNKNOWN;
const end = { home: false, show: 'reckoned', reveal: false, others: false };

function store() {
  try { localStorage.setItem(SAVE, JSON.stringify(game)); } catch { /* private window: play on without saving */ }
}
function stored() {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE)), real = (x) => typeof x === 'number' && Math.abs(x) <= 360, plain = (x) => Number.isFinite(x) && x >= 0 && x < 1e5;
    const order = (o) => real(o.shift) && o.days === DAYS && (o.action === 'steer' ? real(o.heading) : o.action === 'follow' && ['port', 'starboard'].includes(o.side));
    return (g.harbour === UNKNOWN || Object.hasOwn(world.ports, g.harbour)) && SHIPS.includes(g.ship) && Number.isInteger(g.seed) && real(g.moved) && Array.isArray(g.orders) && g.orders.length <= ORDERS && g.orders.every(order)
      ? { harbour: g.harbour, ship: g.ship, seed: g.seed >>> 0, orders: g.orders, moved: g.moved, asked: g.asked === true,
        sure: plain(g.sure?.hour) && plain(g.sure?.deg) ? { hour: g.sure.hour, deg: g.sure.deg } : { hour: 0, deg: 0 },
        dare: plain(g.dare?.km) ? { km: Math.round(g.dare.km), moon: g.dare.moon === true } : null,
        names: Object.fromEntries(Object.entries(g.names ?? {}).filter(([, name]) => NAMES.includes(name))) } : null;
  } catch { return null; }
}

// how far off the guess may be

const doubt = (hour = ship.hour) => doubtAt(ship.track, game.sure, hour);
/** Something showed where the ship was at an hour, to within deg. */
function settle(hour, deg) {
  const was = { ...game.sure }, now = doubt();
  game.sure = { hour, deg };
  if (doubt() > now) game.sure = was;
  store();
  numbers();
}

// the camera

let gaze = null, dragged = false;
function turnTo(lat, lon, distance = NEAR) {
  gaze = { to: at(Math.min(Math.max(lat, -80), 80), lon), distance };
  if (still) { camera.position.copy(gaze.to).multiplyScalar(distance); gaze = null; }
}
controls.addEventListener('start', () => { gaze = null; dragged = true; });

// where the crew thinks things are

const here = () => [ship.starLat, ship.portLon + ship.east];
function placeAt(hour) {
  const t = drawn.track;
  let k = t.hour.length - 1;
  while (k > 0 && t.hour[k] > hour) k--;
  return believed(t.lat[k], t.lon[k], t.lat_err[k], t.lon_err[k], correction(drawn, t.hour[k]));
}
/** Clear the fog along the track, as it lies on the chart that is showing. */
function clearFog() {
  const t = drawn.track, points = [];
  for (let k = 0; k < t.hour.length; k += 2) {
    const [lat, lon] = believed(t.lat[k], t.lon[k], t.lat_err[k], t.lon_err[k], correction(drawn, t.hour[k]));
    points.push([lat, lon, lat - t.lat[k], lon - t.lon[k], t.hour[k]]);
  }
  seen.stamp(points);
}
function redraw() {
  inks.forEach(stage.erase);
  drawn = forGlobe(ship, drawn?.corrections);
  const legs = [];
  for (let k = 1; k < drawn.track.hour.length; k++) legs.push(k - 1, k);
  inks = [stage.ink(drawn, drawn.track, legs, { color: CREAM, group: 'me', width: 1.2, lift: 1.0012, alpha: 0.35 }),
    stage.ink(drawn, drawn.coast, drawn.coast.segments, { color: CREAM, group: 'me', width: 2.2, lift: 1.0022, alpha: 0.95 })];
  clearFog();
}
/** A dashed line along a heading, from where the crew thinks the ship is. */
function drawAim(heading) {
  if (aim) stage.erase(aim);
  aim = null;
  if (heading === null) return;
  let [lat, lon] = here();
  const p = { lat: [], lon: [], lat_err: [], lon_err: [], hour: [] }, dashes = [];
  for (let k = 0; k <= 36 && Math.abs(lat) < 87; k++) {
    p.lat.push(lat); p.lon.push(lon); p.lat_err.push(0); p.lon_err.push(0); p.hour.push(0);
    if (k % 2) dashes.push(k - 1, k);
    lon += 27 * Math.sin(heading * rad) / (KM_PER_DEG * Math.cos(lat * rad));
    lat += 27 * Math.cos(heading * rad) / KM_PER_DEG;
  }
  aim = stage.ink({ start: 0, corrections: [null] }, p, dashes, { color: '#ffffff', group: 'aim', width: 2, lift: 1.003, alpha: 0.9 });
}

// choices: every tap is one order

/** What the crew can do from here: follow the shore either way, or cross open water. */
function choices() {
  const out = [], kept = ship.edge?.hour === ship.hour ? game.orders.at(-1)?.side : null;
  for (const hand of ['port', 'starboard']) {
    const heading = ship.setsOut(hand);
    if (heading === null) continue;
    const slot = toward(heading), other = out.find((o) => o.slot === slot);  // both ways can start alike, deep in a bay
    out.push({ slot: other ? toward(heading + 45) : slot, heading, shore: true, on: kept === hand,
      text: `${!kept ? 'Follow the shore' : kept === hand ? 'Keep on along the shore,' : 'Turn back along the shore,'} ${WINDS[slot]}`, order: { action: 'follow', side: hand } });
  }
  out.sort((a, b) => b.on - a.on);
  const clear = (heading) => {  // the ship may not close on a shore nearer than 20 km
    let spot = [ship.lat, ship.lon], [near] = world.nearestCoast(...spot);
    for (let km = 0; km < 104; km += 8) {
      spot = step(...spot, heading, 8);
      const [off] = world.nearestCoast(...spot);
      if (!world.isSea(...spot) || (off < 21 && off < near)) return false;
      near = off;
    }
    return true;
  };
  WINDS.forEach((_, slot) => {  // room to either side, since currents push the ship about
    if (out.some((o) => o.slot === slot) || ![-15, 0, 15].every((off) => clear(slot * 45 + off))) return;
    out.push({ slot, heading: slot * 45, text: `Sail ${WINDS[slot]} across open water`, order: { action: 'steer', heading: slot * 45, stop: true } });
  });
  return out;
}
let options = [];
function button(o, text) {
  const b = el('button');
  b.type = 'button';
  b.innerHTML = ARROW;
  if (text) b.append(el('span', '', o.text));
  else { b.setAttribute('aria-label', o.text); b.title = o.text; b.classList.toggle('shore', Boolean(o.shore)); }
  b.addEventListener('click', () => sail(o));
  for (const on of ['pointerenter', 'focus']) b.addEventListener(on, () => { if (!sailing && !o.shore) drawAim(o.heading); });
  for (const off of ['pointerleave', 'blur']) b.addEventListener(off, () => drawAim(null));
  return b;
}
function offer() {
  options = choices();
  for (const o of options) o.node = button(o);
  $('ring').replaceChildren(...options.map((o) => o.node));
  const shore = options.filter((o) => o.shore);
  $('shore').replaceChildren(...shore.map((o) => {
    const b = button(o, true);
    b.firstChild.style.transform = `rotate(${o.slot * 45}deg)`;
    return b;
  }));
  $('open-water').textContent = shore.length ? (['Or tap a white arrow by your ship to cross open water.', 'The gold ring shows where you could really be. It grows until something sets you right.'][game.orders.length] ?? '') : 'No land in sight. Tap an arrow by your ship to choose a way.';
}
/** Keep the arrows and the boat on the ship as the planet turns. */
const reach = () => (innerWidth <= 760 ? 66 : 78);
function follow() {
  const boat = $('boat'), idle = ship && !end.home && !sailing;
  const spot = !ship || end.home ? null : idle ? here() : placeAt(time);
  const [x, y, front] = spot ? project(...spot) : [0, 0, false];
  boat.toggleAttribute('hidden', !front);
  $('ring').hidden = !idle || !front;
  const [gx, gy, shown] = ghost && idle ? project(...ghost) : [0, 0, false], gap = reach() + 30 - Math.abs(gx - x);
  $('ghost').hidden = !shown;
  $('ghost').classList.toggle('west', gx < x);
  $('ghost').style.transform = `translate(${gx}px, ${gy}px)`;
  $('ghost').style.setProperty('--gap', `${Math.max(gap, 16)}px`);  // its words stand clear of the arrows
  if (!front) return;
  const angle = (heading) => { const [u, v] = project(...step(spot[0], spot[1], heading, 60)); return Math.atan2(u - x, y - v); };
  boat.style.transform = `translate(${x}px, ${y}px) rotate(${angle(course)}rad)`;
  if (!idle) return;
  for (const o of options) {
    const a = angle(o.slot * 45);
    o.node.style.transform = `translate(${x + reach() * Math.sin(a)}px, ${y - reach() * Math.cos(a)}px)`;
    o.node.firstChild.style.transform = `rotate(${a}rad)`;
  }
}

function sail(o) {
  if (sailing || end.home || game.orders.length >= ORDERS) return;
  const from = ship.hour, given = { ...o.order, days: DAYS, shift: game.moved };
  const result = ship.execute({ ...given, shift: 0 });  // the move was made when the captain chose it
  game.orders.push(given);
  game.moved = 0;
  store();
  drawAim(null);
  redraw();
  flag(result);
  course = o.heading;
  dragged = false;
  sailing = { from, to: ship.hour, result, t: 0, takes: still ? 0 : 0.5 + (ship.hour - from) / DAY * 0.5 };
  $('sea').classList.add('under-way');
  for (const b of document.querySelectorAll('#sea button')) b.disabled = true;
  $('headline').textContent = 'Under way';
  $('report').textContent = '';
}
function arrive() {
  const { result } = sailing;
  sailing = null;
  time = ship.hour;
  for (const b of document.querySelectorAll('#sea button')) b.disabled = false;
  $('sea').classList.remove('under-way');
  if (game.orders.length >= ORDERS) { goHome(); return; }
  showSea(result);
  $('panel').scrollTo({ top: 0 });
}

// the panel

const named = new Map();
function labelSighting(s, text) {
  if (named.has(s.id)) { named.get(s.id).textContent = text; return; }
  named.set(s.id, label('', text, () => believed(world.coastLat[s.vertex], world.coastLon[s.vertex], s.lat_err, s.lon_err, correction(drawn, s.hour)),
    () => time >= s.hour, 3));
}
const nearestPort = (lat, lon) => Object.entries(world.ports).filter(([name]) => name !== game.harbour)
  .map(([name, at]) => [name, kmBetween(lat, lon, ...at)]).reduce((a, b) => (b[1] < a[1] ? b : a))[0];
const flags = new Set();
/** A town under strange flags. Its name is told at the end. */
function flag(result) {
  for (const s of result.sightings) {
    if (!/strange flags/.test(s.note ?? '')) continue;
    const place = [world.coastLat[s.vertex], world.coastLon[s.vertex]], name = nearestPort(...place);
    label('', 'Strange flags', () => believed(...place, s.lat_err, s.lon_err, correction(drawn, s.hour)), () => time >= s.hour && !end.reveal, 3);
    if (!flags.has(name)) label('port', name, () => world.ports[name], () => end.reveal, 1);
    flags.add(name);
  }
}

function showSea(result) {
  const left = ORDERS - game.orders.length;
  $('pips').replaceChildren(...Array.from({ length: ORDERS }, (_, k) => el('i', k < game.orders.length ? 'spent' : k === game.orders.length ? 'now' : '')));
  $('pips').setAttribute('aria-label', `${left} of ${ORDERS} orders left`);

  const last = ship.sightings.at(-1), land = last?.hour === ship.hour ? last : null, parts = [];
  const [km, way] = land ? [land.from_ship.replace(/ [A-Z]+$/, ''), side(land.from_ship.split(' ').at(-1))] : [];
  if (land) {
    const tall = land.high_ground.startsWith('about');
    parts.push(`${tall ? 'Land' : 'A low shore'} lies ${km} to the ${way}.`);
    if (tall) { const [, m, , , , dir] = land.high_ground.split(' '); parts.push(`Behind it stand heights of ${number(Number(m))} m, to the ${side(dir)}.`); }
  }
  if (result?.sightings.some((s) => /strange flags/.test(s.note ?? ''))) parts.push('You passed a harbour town under strange flags.');
  $('headline').textContent = !result ? `The ${game.ship} is ready` : { land: 'New land', blocked: 'Shoals ahead', 'hemmed in': 'Boxed in' }[result.ended]
    ?? (left === 1 ? 'One order left' : 'Where next?');
  $('report').textContent = result ? parts.join(' ') : `${unknown() ? `You lie off a shore nobody has named, under ${sky0.words}.` : `You lie off ${game.harbour}.`} Each tap is one order, up to six days of sailing. You have twelve.`;
  numbers();
  advise(result);
  suggest(result, land);
  offer();
  $('log').replaceChildren(row(['Day', 'Moon highest', 'North', 'East'], 'th'), ...[...ship.sightings].reverse().map((s) =>
    row([s.day.toFixed(1), s.moon_highest ?? '', s.coast_lat.toFixed(1), s.coast_east.toFixed(1)], 'td')));
}
const row = (cells, tag) => { const r = el('tr'); for (const c of cells) r.append(el(tag, '', c)); return r; };
function numbers() {
  $('day').textContent = Math.floor(ship.hour / DAY);
  $('lat').textContent = `${ship.starLat.toFixed(1)}°`;
  $('east').textContent = degrees(ship.east);
  $('doubt').textContent = ship.hour ? `give or take ${doubt().toFixed(1)}°` : '';
}

/** The captain moves the guess. It takes effect now and is written into the next order. */
function move(by) {
  ship.move(by);
  game.moved += by;
  store();
  numbers();
  turnTo(...here(), camera.position.length());
}
for (const b of document.querySelectorAll('[data-move]')) b.addEventListener('click', () => { move(Number(b.dataset.move)); advise(latest); });

let latest = null;
function card(text, choice, act, small) {
  const box = el('div', 'card'), b = el('button', '', choice);
  b.type = 'button';
  b.addEventListener('click', () => act(box));
  box.append(el('p', '', text), b);
  if (small) box.append(el('p', 'soft', small));
  $('advice').append(box);
}
/** Offer what could mend the guess: the home harbour, or the moon as the harbour's chart room reads it. */
async function advise(result) {
  latest = result;
  $('advice').replaceChildren();
  ghost = null;
  const home = result?.sightings.findLast((s) => /own harbour/.test(s.note ?? '')), off = home && home.ship_east - home.shift + ship.shift;
  if (home) {  // seeing home is surer than the moon, so the moon keeps quiet
    if (Math.abs(off) < 0.3) { settle(home.hour, 0.5); return; }
    card(`${unknown() ? 'You are back where you set out' : 'You saw your own harbour'}, which lies at 0°. You thought you were ${degrees(off)} of it.`, 'Set my guess right', (box) => {
      move(-off);
      settle(home.hour, 0.5);
      box.replaceChildren(el('p', '', 'Done. Your guess is close to right again.'));
    });
    return;
  }
  const reading = ship.lastMoon, orders = game.orders.length;
  if (!reading || ship.hour - reading.hour > 1.5 * DAY) return;
  if (!game.asked) {
    card(`${unknown() ? 'The AI chart rooms all think' : `The chart room at ${game.harbour} thinks`} the swift moon can tell you how far east you are.`, 'Ask about the moon', () => { game.asked = true; store(); advise(result); },
      'This is help. The AI captains did not have it.');
    return;
  }
  const table = await moonTable();
  if (!table || orders !== game.orders.length || sailing) return;
  const turn = table.period / table.per_deg, thought = reading.ship_east - reading.shift + ship.shift;
  let fix = mod(reading.minutes - table.start, table.period) / table.per_deg;
  fix += turn * Math.round((thought - fix) / turn);
  const by = Math.round((fix - thought) * 10) / 10;
  if (Math.abs(by) < 1) {
    settle(reading.hour, 1.3);
    $('advice').append(el('p', 'soft', 'The moon agrees with your guess.')); return; }
  ghost = [here()[0], here()[1] + by];
  card(`By the moon you are ${Math.abs(by).toFixed(1)}° farther ${by < 0 ? 'west' : 'east'} than you think.`, 'Trust the moon', (box) => {
    move(by);
    settle(reading.hour, 1.3);
    ghost = null;
    box.replaceChildren(el('p', '', 'Done. From here on you draw from there.'));
  }, `${unknown() ? 'Where you set out,' : `At ${game.harbour}`} it stands highest every ${Math.floor(table.period / 60)} h ${(table.period % 60).toFixed(1)} min. Farther east it comes later, ${table.per_deg.toFixed(1)} minutes for each degree.`);
}
/** The harbour's own table. Somewhere unknown has none, so take the middle of all four: every ship sails at the same point in the moon's round. */
function tableFrom(run) {
  if (!unknown()) return run.rooms[game.harbour].rulings.at(-1).moon;
  const tables = Object.values(run.rooms).map((room) => room.rulings.at(-1).moon);
  const middle = (list) => { const s = list.sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  return { per_deg: middle(tables.map((t) => t.per_deg)), start: middle(tables.map((t) => mod(t.start, t.period))), period: middle(tables.map((t) => t.period)) };
}
const moonTable = () => expedition().then(tableFrom).catch(() => null);

/** Three names to pick from, where there is something worth naming. */
function suggest(result, land) {
  const box = $('names');
  box.replaceChildren();
  if (!result || !land || game.names[land.id] || (result.ended !== 'land' && game.orders.length % 3 !== 1)) return;
  const dice = luck(game.seed + game.orders.length * 7919), free = NAMES.filter((n) => !Object.values(game.names).includes(n));
  box.append(el('span', '', 'Name this place'));
  for (let k = 0; k < 3; k++) {
    const [name] = free.splice(Math.floor(dice.random() * free.length), 1), b = el('button', '', name);
    b.type = 'button';
    b.addEventListener('click', () => { game.names[land.id] = name; store(); labelSighting(land, name); box.replaceChildren(); });
    box.append(b);
  }
}

// setting out

for (const name of SHIPS) {
  const b = el('button', '', name);
  b.type = 'button';
  b.setAttribute('aria-pressed', String(name === game.ship));
  b.addEventListener('click', () => { game.ship = name; for (const o of $('ships').children) o.setAttribute('aria-pressed', String(o === b)); });
  $('ships').append(b);
}
function begin() {
  if (unknown()) {
    world.ports[UNKNOWN] = landfall(world, game.seed);
    sky0 = SKIES[skyOf(game.seed)];
    try { localStorage.setItem(LAST_SKY, skyOf(game.seed)); } catch { /* private window */ }
  }
  const [lat, lon] = world.ports[game.harbour];
  look.uGrid.value = lon;  // each harbour measures east from itself, so the grid does too
  look.uHome.value = 1;
  label('port', unknown() ? 'You set out here' : game.harbour, () => [lat, lon], () => sailing || end.home || Math.hypot(ship.starLat - lat, ship.east) > 5, 0);
  ship = new Voyage(world, game.harbour, game.ship[0], luck(game.seed));
  let result = null;
  for (const o of game.orders) { result = ship.execute(o); course = o.heading ?? course; }
  if (game.moved) ship.move(game.moved);
  redraw();
  flag({ sightings: ship.sightings });
  for (const s of ship.sightings) if (game.names[s.id]) labelSighting(s, game.names[s.id]);
  time = ship.hour + 24;  // the fog off the harbour has had time to clear
  $('choose').hidden = true;
  turnTo(...here());
  if (game.orders.length >= ORDERS) { goHome(); return; }
  $('sea').hidden = false;
  showSea(result);
}

// home again

let names = [];
async function goHome() {
  $('sea').hidden = true;
  end.home = true;
  const box = $('home'), run = await expedition().catch(() => null);
  names = await get('data/names.json').then((r) => r.json()).catch(() => []);
  box.hidden = false;
  if (!run) {
    box.append(el('p', '', 'The AI captains’ charts did not load. Your voyage is saved. Reload the page to see how you did.'));
    return;
  }
  const fixed = correct(ship, tableFrom(run));
  drawn = { ...drawn, corrections: [fixed, fixed, fixed] };
  redraw();
  const first = run.voyages.filter((v) => v.number === 1);
  for (const v of first) stage.ink(v, v.coast, v.coast.segments, { color: INK[v.ship], group: 'others', width: 2, lift: 1.0018, alpha: 0.95 });
  const reckoned = (v) => grade(v, (k) => v.coast.lon_err[k]), mine = reckoned(drawn);
  const charted = grade(drawn, (k) => drawn.coast.lon_err[k] + correction(drawn, drawn.coast.hour[k])[2]);
  const places = drawn.coast.lat.map((lat, k) => `${lat},${drawn.coast.lon[k]}`), twice = 1 - new Set(places).size / places.length;
  const list = [{ name: `${game.ship} (you)`, c: '#ffc56b', you: true, ...mine },
    ...first.map((v) => ({ name: v.ship, c: `var(--${v.ship})`, ...reckoned(v) }))].sort((a, b) => b.right - a.right);
  const rank = list.findIndex((x) => x.you) + 1;

  box.append(el('h1', '', `The ${game.ship} is home`), el('p', 'big', `${number(mine.right)} km`),
    el('p', '', `of coast in the right place, out of ${number(mine.seen)} km that you drew. The rest is more than 50 km too far east or west.${twice > 0.05 ? ' Coast you passed twice counts as you last drew it.' : ''}`));
  const words = [record(mine.right)];
  if (game.dare) {
    const by = mine.right - game.dare.km;
    words.unshift(`Your friend placed ${number(game.dare.km)} km${game.dare.moon ? ', with help from the moon' : ''}. ${by > 0 ? `You beat them by ${number(by)} km.` : by < 0 ? `They beat you by ${number(-by)} km.` : 'It is a tie.'}`);
  }
  box.append(el('p', '', words.join(' ')));
  const show = el('button', 'main', 'Show me where I really was');
  show.id = 'really';
  show.addEventListener('click', () => showEnd({ show: 'truth', reveal: true }));
  box.append(show);
  const sec = (title) => { const s = el('section'); s.append(el('h2', '', title)); box.append(s); return s; };
  const truth = sec('');
  truth.id = 'truth';
  truth.hidden = true;
  const bill = sec('How much water is that?');
  bill.id = 'refill';
  bill.hidden = true;
  const rivals = sec(`${rank === 1 ? 'You beat all eight AI captains' : `You came ${PLACES[rank]} of nine`}${game.asked ? ', with help from the moon' : ''}`), t = el('table'), top = row(['', 'Coast drawn', 'In the right place'], 'th');
  t.append(top, ...list.map((x) => {
    const tr = row(['', `${number(x.seen)} km`, `${number(x.right)} km`], 'td'), name = el('th');
    name.append(el('i'), x.name);
    tr.firstChild.replaceWith(name);
    tr.className = x.you ? 'you' : '';
    tr.style.setProperty('--c', x.c);
    return tr;
  }));
  rivals.append(t, el('p', 'soft', `The others are AI captains on their first voyages, with twelve orders each and the same instruments, but your ship has a better pilot: theirs could get caught in bays.${unknown() ? ' They set out from the four harbours, so their coasts were not yours.' : ''}${game.asked ? ' They had no help with the moon. You did.' : ''}`));
  if (unknown()) sec('What the moon makes of your log').append(el('p', '', `Claude runs the chart rooms at the four harbours. From their own ships’ logs, and with strong hints, they worked out how the swift moon tells how far east you are. By the middle of their four moon tables, ${number(charted.right)} km of your coast lands in the right place.`));
  else sec(`What ${game.harbour} makes of your log`).append(el('p', '', `The chart room at ${game.harbour} is run by Claude. From its own ships’ logs, and with strong hints, it worked out how the swift moon tells how far east you are. By its moon table, ${number(charted.right)} km of your coast lands in the right place.`));
  const dare = sec('Dare a friend'), copy = el('button', '', 'Copy a link to this voyage’s start');
  dare.append(el('p', '', `The link gives them the same shore, sky and luck, and your ${number(mine.right)} km to beat.`), copy);
  copy.addEventListener('click', async () => {
    const link = `${location.origin}${location.pathname}#dare=${[...PORTS, UNKNOWN].indexOf(game.harbour)}.${game.seed}.${mine.right}${game.asked ? '.moon' : ''}`;
    try { await navigator.clipboard.writeText(link); copy.textContent = 'Link copied'; } catch {
      const field = el('input');
      field.readOnly = true;
      field.value = link;
      field.setAttribute('aria-label', 'Link to this voyage’s start');
      copy.replaceWith(field);
      field.select();
    }
  });
  const again = sec('Another voyage'), b = el('button', 'main', 'Sail again'), link = el('p', 'soft'), a = el('a', '', 'Watch the AI captains’ whole expedition');
  b.addEventListener('click', () => { try { localStorage.removeItem(SAVE); } catch { /* nothing was saved */ } history.replaceState(null, '', location.pathname); location.reload(); });
  a.href = 'index.html';
  link.append(a);
  again.append(b, link);

  document.querySelector('[data-show="charted"]').textContent = unknown() ? 'By the moon' : `${game.harbour}’s chart`;
  $('controls').hidden = false;
  $('panel').scrollTo({ top: 0 });
  const middle = at(0, 0, 0);
  drawn.track.lat.forEach((lat, k) => middle.add(at(lat, drawn.track.lon[k])));
  middle.normalize();
  turnTo(Math.asin(middle.y) / rad, Math.atan2(-middle.z, middle.x) / rad, innerWidth <= 760 ? 4.6 : 3.9);
  showEnd({});
}
/** Keep the best voyage in this browser, and say how this one compares. */
function record(km) {
  let best = null;
  try { best = JSON.parse(localStorage.getItem(BEST)); } catch { /* unreadable: start again */ }
  if (Number.isFinite(best?.km) && best.km < 1e5 && best.km > km) return `Your best is ${number(best.km)} km${SHIPS.includes(best.ship) ? `, in the ${best.ship}` : ''}.`;
  try { localStorage.setItem(BEST, JSON.stringify({ km, ship: game.ship })); } catch { /* private window */ }
  return 'This is your best voyage so far.';
}
/** What the player really saw: the towns, their own names beside the real ones, and spacecraft near the track. */
function sights() {
  const out = [], t = drawn.track;
  for (const s of ship.sightings) {
    const lat = world.coastLat[s.vertex], lon = world.coastLon[s.vertex];
    if (!game.names[s.id] || !names.length) continue;
    const [name, km] = names.map(([name, a, b]) => [name, kmBetween(lat, lon, a, b)]).reduce((a, b) => (b[1] < a[1] ? b : a));
    out.push(`${game.names[s.id]} is ${km < 250 ? 'near' : `about ${Math.round(km / 100) * 100} km from`} ${name}.`);
  }
  for (const [name, year, a, b] of LANDERS) {
    const km = Math.min(...t.lat.map((lat, k) => kmBetween(lat, t.lon[k], a, b)));
    if (km > 300) continue;
    out.push(`You ${km < 50 ? 'sailed right by' : `came within about ${Math.ceil(km / 50) * 50} km of`} the spot where ${name} landed in ${year}.`);
    label('lander', `${name}, ${year}`, () => [a, b], () => end.reveal, 2);
  }
  if (flags.size) out.push(`The strange flags flew over ${[...flags].join(' and ')}, where Claude runs the chart room.`);
  for (const [name, a, b] of names) if (FAMOUS.includes(name)) label('real', name, () => [a, b], () => end.reveal, 5);
  return out;
}

// where the water could come from

let refill = null, pour = null;
/** Fill the sea to a share of its water, on the globe and on the bill. */
function fill(share) {
  const { km3, europa, years } = refill.bill(share), words = [(km3 / 1e6).toFixed(1), `${(europa * 100).toFixed(2)}%`, number(Math.round(years / 10) * 10)];
  look.uDrop.value = share < 1 ? refill.drop(share) : 0;
  $('poured').value = share * 100;
  $('poured').setAttribute('aria-valuetext', `${words[0]} million cubic kilometers delivered after ${words[2]} years`);
  $('bill').querySelectorAll('dd').forEach((dd, k) => { dd.textContent = words[k]; });
}
function offerRefill() {
  if (refill) return;
  refill = new Refill(world);
  const b = el('button', 'main', 'Refill it from Europa'), more = el('details'), list = el('ul');
  b.type = 'button';
  b.addEventListener('click', () => {
    look.uDepth.value = depthMap(refill, world.cols, world.rows);
    const slide = el('input'), table = el('dl');
    Object.assign(slide, { id: 'poured', type: 'range', min: 0, max: 100, step: 0.5 });
    slide.setAttribute('aria-label', 'How much of the water has arrived');
    slide.addEventListener('input', () => { pour = null; if (!end.reveal) showEnd({ reveal: true }); fill(slide.value / 100); });
    table.id = 'bill';
    for (const name of ['Million km³', 'Europa’s water', 'Years so far']) { const d = el('div'); d.append(el('dt', '', name), el('dd')); table.append(d); }
    b.replaceWith(slide, table, el('p', 'soft', 'The years are at the flow of two Amazon Rivers, day and night. Drag to fill or drain the sea.'));
    if (!end.reveal) showEnd({ reveal: true });
    turnTo(48, 125, innerWidth <= 760 ? 4.6 : 3.9);
    pour = still ? null : 0;
    fill(0);
    slide.focus({ preventScroll: true });
  });
  for (const line of ['Mining: take the top 450 m of ice off all of Europa, or far more if the rockets burn it as fuel.',
    'The trip: about 3 years one way. The planets line up for it every 2.2 years.',
    'Energy: at least 430,000 years of all the energy people use today.',
    'Landing: ice would hit at nearly 8 km a second and turn to steam.',
    'Then it would freeze. The air on Mars is too thin and cold to keep a sea.',
    'Mars may have a head start: by one estimate, the ice near its surface could fill more than a third of this sea.',
    'The Hellas basin in the south lies even lower, but nothing joins it to this sea. It would take 5.5 million km³ more.']) list.append(el('li', '', line));
  more.append(el('summary', '', 'What it would take'), list, el('p', 'soft', 'These are rough sums. They take the simplest direct route and lose nothing on the way.'));
  $('refill').append(el('p', '', `This sea holds ${(refill.volume / 1e6).toFixed(1)} million cubic kilometers. Jupiter’s icy moon Europa has about 200 times as much. What if you shipped it in?`), b, more);
  const next = el('p'), link = el('a', '', 'Bring it back');
  link.href = 'restore.html';
  next.append('Want to do the whole job? ', link, ': air, warmth and water, in twelve centuries.');
  const walk = el('p'), there = el('a', '', 'walk around Mars');
  there.href = 'explore.html';
  walk.append('Or ', there, ' as it is today, and stand where you sailed.');
  $('refill').append(next, walk);
  $('refill').hidden = false;
}

let seenThere = null;
function showEnd(change) {
  Object.assign(end, change);
  for (const b of document.querySelectorAll('[data-show]')) b.setAttribute('aria-pressed', String(b.dataset.show === end.show));
  $('others').setAttribute('aria-pressed', String(end.others));
  $('reveal').setAttribute('aria-pressed', String(end.reveal));
  if (change.reveal) {
    $('truth').hidden = false;
    seenThere ??= sights();
    const errors = drawn.track.lon_err, worst = errors.reduce((a, x, k) => (Math.abs(x) > Math.abs(errors[a]) ? k : a), 0);
    $('really')?.remove();
    const [lat, lon] = world.ports[game.harbour], half = Math.round(lon) % 360;
    $('truth').replaceChildren(el('h2', '', 'You were on Mars'),
      ...(unknown() ? [el('p', '', `You set out from ${Math.round(lat)}° north, ${half > 180 ? `${360 - half}° west` : `${half}° east`} on the real map.`)] : []),
      el('p', '', `Your guess was worst on day ${Math.floor(drawn.track.hour[worst] / DAY)}, ${Math.abs(errors[worst]).toFixed(1)}° too far ${errors[worst] < 0 ? 'west' : 'east'}.`),
      ...(seenThere.length ? [el('ul')] : []),
      el('p', '', 'The land is the real surface of Mars, measured from orbit. The sea is filled to a shoreline that some scientists see there and others dispute. The swift moon is Phobos. The currents, the winds, the fog and your ship are invented.'),
      el('p', 'soft', `Every distance your crew told you was ${world.told} times the real one, so that the size of the world would not give it away. The scores are in real kilometers.`));
    for (const line of seenThere) $('truth').querySelector('ul').append(el('li', '', line));
    offerRefill();
  }
}
for (const b of document.querySelectorAll('[data-show]')) b.addEventListener('click', () => showEnd({ show: b.dataset.show }));
$('others').addEventListener('click', () => showEnd({ others: !end.others }));
$('reveal').addEventListener('click', () => showEnd({ reveal: !end.reveal }));

// a button that was pressed from the keyboard is often gone afterwards: go on from the next one that makes sense

let keys = false;
addEventListener('keydown', () => { keys = true; }, true);
addEventListener('pointerdown', () => { keys = false; }, true);
function keepFocus() {
  if (!keys || sailing || !ship || document.activeElement !== document.body || !document.hasFocus()) return;
  (end.home ? $('really') ?? document.querySelector('#controls [aria-pressed="true"]') : document.querySelector('#shore button') ?? document.querySelector('#ring button'))?.focus();
}

// every frame

let last = performance.now(), fogAt = '0 0';
function frame(nowMs) {
  const dt = Math.min(Math.max(nowMs - last, 0) / 1000, 0.1);
  last = nowMs;
  if (!still) look.uClock.value += dt * sky0.pace;
  tint(sky0, still ? 1 : 1 - Math.exp(-dt * 1.6));
  if (sailing) {
    sailing.t += dt;
    const done = sailing.takes ? Math.min(sailing.t / sailing.takes, 1) : 1;
    const before = placeAt(time);
    time = sailing.from + (sailing.to - sailing.from) * done;
    const now = placeAt(time);
    if (Math.hypot(now[0] - before[0], now[1] - before[1]) > 0.02) course = bearing(...before, ...now);
    if (gaze) gaze.to = at(...now);
    else if (!dragged && done < 1) turnTo(...now, camera.position.length() > 3 ? NEAR : camera.position.length());
    if (done === 1) arrive();
  } else if (ship) time = still ? ship.hour + 24 : time + dt * 12;  // let the last of the fog clear
  if (gaze) {
    const far = camera.position.length(), k = 1 - Math.exp(-dt * 3), to = far + (gaze.distance - far) * k;
    camera.position.normalize().lerp(gaze.to, k).normalize().multiplyScalar(to);
    if (camera.position.clone().normalize().distanceTo(gaze.to) < 0.002 && Math.abs(to - gaze.distance) < 0.01 && !sailing) gaze = null;
  }
  if (ship) {
    const [lat, lon] = sailing ? placeAt(time) : here(), on = look.uDoubt.value;
    on.set(lat, lon, on.z + ((sailing ? doubt(time) : doubt()) - on.z) * (still ? 1 : 1 - Math.exp(-dt * 5)), end.home ? 0 : 1);
  }
  if (pour !== null) {
    pour = Math.min(pour + dt / 14, 1);
    fill(pour);
    if (pour === 1) pour = null;
  }
  const spot = ship && !sailing && !end.home ? project(...here()) : null;
  const covers = end.home ? [...$('controls').children].map((c) => c.getBoundingClientRect()) : [];
  stage.draw(dt, { time, still, live: true, covers, clear: spot?.[2] ? [spot[0], spot[1], reach() + 34] : null, shown: (group) => (group === 'others' ? Number(end.others) : 1),
    want: { round: end.home ? 3 : 0, charted: end.home && end.show === 'charted' ? 1 : 0, truth: end.show === 'truth' ? 1 : 0, reveal: end.reveal ? 1 : 0 } });
  const chart = `${stage.eased.charted.toFixed(2)} ${stage.eased.truth.toFixed(2)}`;
  if (ship && end.home && chart !== fogAt) { fogAt = chart; clearFog(); }  // the land slides with the chart
  follow();
  keepFocus();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

try {
  world = await loadWorld(await (await get('data/world.bin')).arrayBuffer());
} catch (error) {
  $('loading').textContent = 'The ocean did not load. Reload the page to try again.';
  throw error;
}
const PORTS = Object.keys(world.ports);
expedition().catch(() => {});
$('loading').remove();
for (const [port, [lat]] of Object.entries(world.ports)) {
  const b = el('button', '', port);
  b.type = 'button';
  b.append(el('span', '', `${Math.round(lat)}° north`));
  b.addEventListener('click', () => { game.harbour = port; begin(); });  // nothing is saved over until the first order
  $('harbours').append(b);
}
const lost = el('button', 'unknown', UNKNOWN);
lost.type = 'button';
lost.append(el('span', '', 'A random shore, under a different sky each time'));
lost.addEventListener('click', () => { game.harbour = UNKNOWN; begin(); });
$('harbours').append(lost);
const before = stored();
if (before?.orders.length) {
  $('resume').hidden = false;
  $('continue').textContent = before.orders.length >= ORDERS ? `See the ${before.ship}’s chart again` : `Sail on in the ${before.ship}`;
  $('continue').addEventListener('click', () => { game = { ...game, ...before }; begin(); });
}
// a dare: #dare=start.seed.km, with .moon when the friend had help
const [, start, seed, km, moon] = location.hash.match(/^#dare=([0-4])\.(\d{1,10})\.(\d{1,5})(\.moon)?$/) ?? [];
if (seed && Number(seed) < 2 ** 32) {
  const harbour = [...PORTS, UNKNOWN][start], b = el('button', 'main', 'Take the dare');
  b.type = 'button';
  b.addEventListener('click', () => { game = { ...game, harbour, seed: Number(seed), dare: { km: Number(km), moon: Boolean(moon) } }; begin(); });
  $('dare').append(el('p', '', `A friend dares you. They set out from ${harbour === UNKNOWN ? 'somewhere unknown' : harbour} and placed ${number(km)} km of coast${moon ? ', with help from the moon' : ''}. You get the same shore, sky and luck.`), b);
  $('dare').hidden = false;
}
addEventListener('hashchange', () => location.reload());  // a dare pasted into a page that is already open
window.game = { get state() { return game; }, get ship() { return ship; }, get options() { return options; }, end, camera };
