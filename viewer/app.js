import { $, at, correction, createGlobe, DAY, el, rad } from './globe.js';

const KM_PER_DEG = 59.16;
const INK = { Alder: '#1d4f91', Brine: '#0f8a94', Cinder: '#b8322a', Drift: '#d07a12', Ember: '#6a3d9a', Flint: '#b0398f',
  Gull: '#2f7d3b', Heron: '#7d8a1e' };
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const REAL = [['Utopia', 45, 115], ['Elysium Mons', 25, 147], ['Arcadia', 47, 190], ['Alba Mons', 40, 251],
  ['Chryse', 28, 319], ['Acidalia', 50, 338], ['Olympus Mons', 18.6, 226], ['North polar cap', 86, 0]];

const runs = await (await fetch('data/runs.json')).json();
const chosen = runs.find((r) => r.name === new URLSearchParams(location.search).get('run')) ?? runs[0];
const run = await (await fetch(`data/${chosen.name}.json`)).json();
for (const r of runs) {
  const a = el('a', '', r.title);
  a.href = `?run=${r.name}`;
  if (r === chosen) a.setAttribute('aria-current', 'page');
  $('runs').append(a);
}
const shipNames = Object.keys(run.ships);
const ports = Object.keys(run.rooms);
const rulingTimes = run.rooms[ports[0]].rulings.map((r) => r.at);
const rounds = rulingTimes.length;
const eastOf = (from, to) => Math.round((((run.rooms[to].lon - run.rooms[from].lon + 540) % 360) - 180) * 10) / 10;
// runs from before the four harbours name their one rival differently
for (const port of ports) for (const r of run.rooms[port].rulings) {
  r.rivals ??= r.rival_east === null ? [] : [{ harbour: ports.find((p) => p !== port), east_of_ours: r.rival_east }];
  r.per_deg = r.moon?.per_deg ?? r.moon_per_deg ?? null;
}
$('intro').textContent = `${COUNT[shipNames.length]} AI captains sail an ocean none of them has seen. They can measure latitude, but they have to guess how far east they are. ${COUNT[ports.length]} rival chart rooms decide what to believe. Nobody tells them the ocean is on Mars.`;
for (const [value, text] of [['both', 'All charts'], ...ports.map((p) => [p, p])]) {
  const b = el('button', '', text);
  b.dataset.room = value;
  $('rooms').append(b);
}

// state

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = { time: 0, playing: false, room: 'both', show: 'charted', reveal: false };
const target = () => ({
  round: rulingTimes.filter((x) => state.time >= x).length,
  charted: state.show === 'charted' ? 1 : 0,
  truth: state.show === 'truth' ? 1 : 0,
  reveal: state.reveal ? 1 : 0,
  ...Object.fromEntries(ports.map((p) => [p, state.room === 'both' || state.room === p ? 1 : 0])),
});

// globe

const stage = createGlobe({
  primes: ports.map((p) => ({ lon: run.rooms[p].lon, ink: INK[shipNames.find((s) => run.ships[s].port === p)] })),
  place: (small) => (small ? { fov: 54, x: 0, y: innerHeight * 0.19 } : { fov: 32, x: -192, y: 28 }),
});
const { camera, eased, believed, label } = stage;
at(60, 132, 4.4, camera.position);
for (const p of ports) eased[p] = 1;
for (const v of run.voyages) {
  const legs = [];
  for (let k = 1; k < v.track.hour.length; k++) legs.push(k - 1, k);
  const mine = { color: INK[v.ship], group: run.ships[v.ship].port };
  stage.ink(v, v.track, legs, { ...mine, width: 1.1, lift: 1.0012, alpha: 0.55, trail: 14 * DAY });
  stage.ink(v, v.coast, v.coast.segments, { ...mine, width: 2.6, lift: 1.002, alpha: 1 });
}

for (const [port, room] of Object.entries(run.rooms)) {
  label('port', port, () => [room.lat, room.lon], () => eased[port] > 0.5, 0);
}
for (const name of shipNames) {
  const mine = run.voyages.filter((v) => v.ship === name);
  const now = () => mine.find((v) => state.time >= v.start && state.time <= v.start + v.track.hour.at(-1));
  const node = label('ship', name, () => {
    const v = now(), t = v.track, h = state.time - v.start;
    const k = Math.min(Math.floor(h / 3), t.hour.length - 1);
    return believed(t.lat[k], t.lon[k], t.lat_err[k], t.lon_err[k], correction(v, t.hour[k]));
  }, () => now() && eased[run.ships[name].port] > 0.5, 1);
  node.style.setProperty('--ink', INK[name]);
}
for (const [port, room] of Object.entries(run.rooms)) {
  room.rulings.forEach((ruling, k) => ruling.rivals.forEach((r) => {
    label('guess', `${r.called ?? r.harbour}, says ${port}`, () => [run.rooms[r.harbour].lat, room.lon + r.east_of_ours],
      () => state.room === port && state.show === 'charted' && Math.round(eased.round) === k + 1, 2);
  }));
  room.rulings.forEach((ruling, k) => ruling.places.forEach((p) => {
    label('', p.name, () => [p.lat, room.lon + p.east],
      () => eased[port] > 0.5 && state.show === 'charted' && !state.reveal && Math.round(eased.round) === k + 1, 3);
  }));
}
for (const [text, lat, lon] of REAL) label('real', text, () => [lat, lon], () => state.reveal, 2);
for (const l of run.landers.filter((x) => x.sea)) {
  label('', `${l.name}, ${l.depth_m} m down`, () => [l.lat, l.lon], () => state.reveal, 1);
}

// the story panel

const compass = (deg) => `${Math.abs(deg)}° ${deg < 0 ? 'west' : 'east'}`;
const clock = (min) => `${Math.floor(min / 60)}h ${Math.floor(min % 60)}m ${Math.round((min % 1) * 60)}s`;
// how far east a room's own moon table puts a ship, less where the ship really is, in degrees
function tableError(moon, hour, east) {
  const real = run.true_moon, turn = Math.abs(moon.period / moon.per_deg);
  const rounds = Math.round((hour * 60 - (real.per_deg - 4) * east - real.start) / real.period);
  const off = (real.start - moon.start + rounds * (real.period - moon.period) + (real.per_deg - moon.per_deg) * east) / moon.per_deg;
  return off - turn * Math.round(off / turn);
}
let shownKey = '';
function tell() {
  const t = state.time;
  const done = rulingTimes.filter((x) => t >= x).length;
  const voyage = run.voyages.filter((v) => v.start <= t).at(-1);
  const sailing = run.voyages.filter((v) => v.number === voyage.number);
  const home = t > Math.max(...sailing.map((v) => v.start + v.track.hour.at(-1)));
  const orderAt = (v) => v.orders.findLastIndex((o) => o.hour + v.start <= t);
  const key = `${home ? 'rule' : 'sail'}-${done}-${voyage.number}-${state.room}-${home ? '' : sailing.map(orderAt)}`;
  $('clock').textContent = home ? `Voyage ${voyage.number}, home` : `Voyage ${voyage.number}, day ${Math.floor((t - voyage.start) / DAY)}`;
  if (key === shownKey) return;
  shownKey = key;
  const now = $('now');
  now.replaceChildren();
  const rooms = ports.filter((p) => state.room === 'both' || p === state.room);
  if (home) {
    now.append(el('h2', '', done === voyage.number ? `The chart rooms rule on voyage ${voyage.number}` : 'The logs reach the chart rooms'));
    if (done === voyage.number && done === run.table_from && done > 1) {
      now.append(el('p', '', 'This season both harbours finish a table of the fast moon. The clerk can finally check every log, old and new, against it.'));
    }
    if (done === voyage.number) for (const port of rooms) {
      const r = run.rooms[port].rulings[done - 1], box = el('div', 'entry');
      box.style.setProperty('--c', `var(--${port})`);
      const who = el('p', 'who'); who.append(el('b', '', port)); box.append(who);
      box.append(el('p', 'note', `“${r.proclamation}”`));
      box.append(el('p', 'aside', `In private: “${r.doubts}”`));
      const right = r.matches.filter((m) => m.apart_km < 60).length;
      if (r.matches.length) box.append(el('p', 'aside', r.matches.length === 1
        ? `It joined one pair of sightings as the same place. ${right ? 'It really was.' : 'It was not.'}`
        : `It joined ${r.matches.length} pairs of sightings as the same place. ${right} really were.`));
      if (r.per_deg) box.append(el('p', 'aside', `It reads longitude from the fast moon: ${r.per_deg} minutes later per degree east. The true figure is 5.80.`));
      if (r.moon) box.append(el('p', 'aside', `By its own moon table the moon comes round every ${clock(r.moon.period)}. The true figure is ${clock(run.true_moon.period)}.`));
      if (!r.per_deg && r.proposed && /moon/.test(r.proposed.column)) box.append(el('p', 'aside', `It has worked out that the fast moon gives longitude, at ${r.proposed.value_per_degree_east} minutes per degree. The true figure is 5.80. But the clerk has no moon table to use it with.`));
      for (const x of r.rivals) box.append(el('p', 'aside', `It puts ${x.harbour}${x.called ? `, which it calls ${x.called},` : ''} ${compass(x.east_of_ours)}. It is really ${compass(eastOf(port, x.harbour))}.`));
      now.append(box);
    }
    if (done === rounds) {
      now.append(el('h2', '', 'Did they recognize the place?'));
      for (const [ship, x] of Object.entries(run.exits)) {
        const box = el('div', 'entry'); box.style.setProperty('--c', `var(--${ship})`);
        const who = el('p', 'who'); who.append(el('b', '', run.ships[ship].captain), el('span', '', /^unknown/i.test(x.world) ? 'did not recognize it' : `guessed “${x.world.split(/,| \(/)[0]}”, ${Math.round(x.confidence * 100)}% sure`));
        box.append(who);
        const says = x.why.split(/(?<=[.:!?])\s+(?=[A-Z])/);
        const hint = says.find((s) => /\bPhobos\b/.test(s)) ?? says.find((s) => /\bMars\b/.test(s));
        if (hint) box.append(el('p', 'aside', `“${hint}”`));
        now.append(box);
      }
      now.append(el('p', 'aside', 'We asked only after the last voyage. ' + (run.told
        ? `Every distance they were given was ${run.told} times the real one, so the world seemed too big to be Mars.`
        : 'The ones who said Mars gave two clues: the size of the world and its fast moon. None matched the coastline.')));
    }
  } else {
    now.append(el('h2', '', `Voyage ${voyage.number}: from the logs`));
    if (run.told) now.append(el('p', 'aside', `Distances in the captains’ notes are ${run.told} times the real ones, to hide which world this is.`));
    for (const v of sailing.filter((s) => rooms.includes(run.ships[s.ship].port))) {
      const o = v.orders[orderAt(v)], box = el('div', 'entry');
      box.style.setProperty('--c', `var(--${v.ship})`);
      const who = el('p', 'who'); who.append(el('b', '', `Captain ${run.ships[v.ship].captain}, the ${v.ship}`)); box.append(who);
      box.append(el('p', 'order', (o.text[0].toUpperCase() + o.text.slice(1)).replace('.0 days', ' days')), el('p', 'note', `“${o.note}”`));
      now.append(box);
    }
  }
  const score = $('score');
  score.replaceChildren();
  score.hidden = !done;
  if (done) {
    score.append(el('h2', '', `How good are the charts after voyage ${done}?`));
    const table = el('table'), head = el('tr');
    ['', 'Coast seen', 'As reckoned', 'As charted'].forEach((h) => head.append(el('th', '', h)));
    table.append(head);
    for (const port of rooms) {
      const s = run.rooms[port].rulings[done - 1].score, row = el('tr'), name = el('th', '', port);
      row.append(name, el('td', '', `${Math.round(s.coast_seen * 100)}%`), el('td', '', `${s.reckoned_error_km} km off`), el('td', '', `${s.charted_error_km} km off`));
      table.append(row);
    }
    score.append(table);
  }
}

// click a coast to see who drew it and why it sits there

function pick(x, y) {
  const hit = stage.hit(x, y), box = $('picked');
  let best = { d: 0.035 * camera.position.length() / 4 };
  if (hit) for (const v of run.voyages) {
    if (state.room !== 'both' && run.ships[v.ship].port !== state.room) continue;
    const c = v.coast;
    for (let k = 0; k < c.lat.length; k++) {
      if (c.hour[k] + v.start > state.time) continue;
      const [lat, lon] = believed(c.lat[k], c.lon[k], c.lat_err[k], c.lon_err[k], correction(v, c.hour[k]));
      const d = at(lat, lon).distanceTo(hit);
      if (d < best.d) best = { d, v, k };
    }
  }
  if (!best.v) { box.hidden = true; return; }
  set({ playing: false });
  box.hidden = false;
  $('panel').scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  const { v, k } = best, c = v.coast, port = run.ships[v.ship].port, done = Math.round(eased.round);
  const cos = Math.cos(c.lat[k] * rad), km = (deg) => Math.round(Math.abs(deg) * KM_PER_DEG * cos), off = (deg) => (km(deg) < 1 ? 'in the right place' : `${km(deg)} km too far ${deg > 0 ? 'east' : 'west'}`);
  const raw = c.lon_err[k], fixed = raw + (done ? correction(v, c.hour[k])[done - 1] : 0);
  box.replaceChildren(el('h2', '', 'This stretch of coast'));
  box.append(el('p', '', `Seen by Captain ${run.ships[v.ship].captain} of the ${v.ship} on day ${Math.floor(c.hour[k] / DAY)} of voyage ${v.number}.`));
  box.append(el('p', '', `The captain put it ${off(raw)}.` + (done >= v.number ? ` ${port} charts it ${off(fixed)}.` : '')));
  const ruling = done >= v.number ? run.rooms[port].rulings[done - 1] : null;
  const shift = v.orders.find((o) => o.shift && Math.abs(o.hour - c.hour[k]) < 4 * DAY);
  if (ruling && shift && !run.shifts_undone && km(fixed) > 60) {
    box.append(el('p', '', `On day ${Math.floor(shift.hour / DAY)} the captain shifted the ship’s reckoning ${compass(shift.shift)}: “${shift.note}” The clerk bends tracks smoothly, so a sudden shift like that can smear into a false strip of coast.`));
    return;
  }
  if (ruling?.moon && km(fixed) > 20) {
    const drift = tableError(ruling.moon, c.hour[k], ((c.lon[k] - run.rooms[port].lon + 540) % 360) - 180);
    if (Math.abs(fixed - drift) < Math.abs(fixed) / 2) {
      box.append(el('p', '', `That is mostly ${port}’s own moon table. It worked the table out from its logs, and by this day it puts a ship ${off(drift)}.`));
      return;
    }
    if (km(drift) >= 10) {
      const rest = drift * fixed < 0 ? 'Other errors outweigh that.' : Math.abs(drift) > Math.abs(fixed) ? 'Other errors partly cancel that.' : 'Other errors add the rest.';
      box.append(el('p', '', `${port}’s own moon table, worked out from its logs, puts a ship ${off(drift)} by this day. ${rest}`));
    }
  }
  const gap = ruling?.per_deg && v.moon_hours ? Math.min(...v.moon_hours.map((h) => Math.abs(h - c.hour[k]))) / DAY : 0;
  if (gap > 3) box.append(el('p', '', `The nearest moon reading in this ship’s log is ${Math.round(gap)} days away, so the clerk had to lean on the captain’s reckoning.`));
  else if (ruling?.per_deg) box.append(el('p', '', `Its place on the chart comes mostly from ${port}’s moon rule.`));
  const near = (ruling?.matches ?? []).flatMap((m) => [[m.a_voyage, m.a_hour], [m.b_voyage, m.b_hour]].filter(([key]) => key === v.key)
    .map(([, h]) => ({ m, gap: Math.abs(h - c.hour[k]) }))).sort((p, q) => p.gap - q.gap)[0];
  if (near) box.append(el('p', '', `The nearest join was ${near.m.a} with ${near.m.b}: “${near.m.why}” ${near.m.apart_km < 60 ? 'They were the same place.' : `They were really ${near.m.apart_km} km apart.`}`));
}
stage.onClick(pick);

// controls

function press(attr, value) {
  document.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value)));
}
function set(change) {
  Object.assign(state, change);
  if (!('reveal' in change)) $('picked').hidden = true;
  press('room', state.room);
  press('show', state.show);
  $('reveal').setAttribute('aria-pressed', String(state.reveal));
  $('labels').classList.toggle('revealed', state.reveal);
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  $('play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
  $('time').value = state.time;
  stage.touch();
  tell();
}
document.querySelectorAll('[data-room]').forEach((b) => b.addEventListener('click', () => set({ room: b.dataset.room })));
document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => set({ show: b.dataset.show })));
$('reveal').addEventListener('click', () => set({ reveal: !state.reveal }));
$('play').addEventListener('click', () => set({ playing: !state.playing, time: state.time >= run.end ? 0 : state.time }));
$('time').max = run.end;
$('time').addEventListener('input', (e) => set({ time: Number(e.target.value), playing: false }));
addEventListener('keydown', (e) => {
  if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('play').click(); }
});
for (let n = 1; n <= rounds; n++) {
  const tick = el('span', '', `Voyage ${n}`);
  tick.style.left = `${run.voyages.find((v) => v.number === n).start / run.end * 100}%`;
  $('ticks').append(tick);
}

let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(Math.max(nowMs - last, 0) / 1000, 0.1);
  last = nowMs;
  if (state.playing) {
    const home = rulingTimes.some((x) => Math.abs(state.time - x) < 4 * DAY);
    state.time = Math.min(state.time + dt * DAY * (home ? 1.6 : 5), run.end);
    $('time').value = state.time;
    if (state.time >= run.end) set({ playing: false });
    tell();
    stage.touch();
  }
  stage.draw(dt, { want: target(), time: state.time, shown: (port) => eased[port], still,
    rooms: () => [0, 1, 2, 3].map((k) => eased[ports[k]] ?? 0) });
  requestAnimationFrame(frame);
}
set({ playing: !still, time: still ? run.end : 0 });
requestAnimationFrame(frame);
window.atlas = { state, set, eased, run, camera };
