import * as THREE from './three/three.module.js';
import { OrbitControls } from './three/OrbitControls.js';

const DAY = 24;
const KM_PER_DEG = 59.16;
const INK = { Alder: '#1d4f91', Brine: '#0f8a94', Cinder: '#b8322a', Drift: '#d07a12', Ember: '#6a3d9a', Flint: '#b0398f',
  Gull: '#2f7d3b', Heron: '#7d8a1e' };
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const REAL = [['Utopia', 45, 115], ['Elysium Mons', 25, 147], ['Arcadia', 47, 190], ['Alba Mons', 40, 251],
  ['Chryse', 28, 319], ['Acidalia', 50, 338], ['Olympus Mons', 18.6, 226], ['North polar cap', 86, 0]];
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const rad = Math.PI / 180;
const at = (lat, lon, r = 1, out = new THREE.Vector3()) => out.set(
  r * Math.cos(lat * rad) * Math.cos(lon * rad), r * Math.sin(lat * rad), -r * Math.cos(lat * rad) * Math.sin(lon * rad));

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

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('globe'), antialias: true });
} catch {
  $('problem').hidden = false;
  $('problem').textContent = 'This page needs WebGL, which this browser has turned off.';
  throw new Error('no WebGL');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0f151c');
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
at(60, 132, 4.4, camera.position);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enablePan: false, enableDamping: true, minDistance: 1.5, maxDistance: 7, rotateSpeed: 0.5 });

// state

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = { time: 0, playing: false, room: 'both', show: 'charted', reveal: false };
// eased values the shaders read
const eased = { round: 0, charted: 1, truth: 0, reveal: 0, ...Object.fromEntries(ports.map((p) => [p, 1])) };
const target = () => ({
  round: rulingTimes.filter((x) => state.time >= x).length,
  charted: state.show === 'charted' ? 1 : 0,
  truth: state.show === 'truth' ? 1 : 0,
  reveal: state.reveal ? 1 : 0,
  ...Object.fromEntries(ports.map((p) => [p, state.room === 'both' || state.room === p ? 1 : 0])),
});

// globe

const shared = {
  uRound: { value: 0 }, uCharted: { value: 1 }, uTruth: { value: 0 }, uReveal: { value: 0 }, uTime: { value: 0 },
  uSize: { value: new THREE.Vector2(1, 1) },
};
const truthMap = new THREE.TextureLoader().load('data/truth.webp', () => { dirty = true; });
truthMap.colorSpace = THREE.SRGBColorSpace;
truthMap.wrapS = THREE.RepeatWrapping;
truthMap.anisotropy = 8;
const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 100), new THREE.ShaderMaterial({
  uniforms: {
    ...shared, map: { value: truthMap },
    uPrime: { value: new THREE.Vector4(...[0, 1, 2, 3].map((k) => run.rooms[ports[k]]?.lon ?? 0)) },
    uRooms: { value: new THREE.Vector4() },
    uPrimeInk: { value: [0, 1, 2, 3].map((k) => new THREE.Color(INK[shipNames.find((s) => run.ships[s].port === ports[k])] ?? '#000')) },
  },
  vertexShader: `varying vec3 p; varying vec3 n; varying vec3 eye;
    void main() { p = position; n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }`,
  fragmentShader: `uniform sampler2D map; uniform float uReveal; uniform vec4 uPrime, uRooms; uniform vec3 uPrimeInk[4];
    varying vec3 p; varying vec3 n; varying vec3 eye;
    float rule(float deg, float gap, float scale) { float d = abs(fract(deg / gap - .5) - .5) * gap * scale; return 1. - smoothstep(.0, fwidth(d) * 1.3, d); }
    float meridian(float lon, float at, float c) { float d = abs(mod(lon - at + 180., 360.) - 180.) * c; return 1. - smoothstep(.0, .22, d); }
    void main() {
      vec3 q = normalize(p);
      float lat = degrees(asin(clamp(q.y, -1., 1.))), lon = degrees(atan(-q.z, q.x)), c = sqrt(max(1. - q.y * q.y, 0.));
      vec2 uv = vec2(lon / 360., lat / 180. + .5);
      vec2 dx = dFdx(uv), dy = dFdy(uv);
      dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
      vec3 real = textureGrad(map, uv, dx, dy).rgb;
      vec3 blank = vec3(.80, .835, .84);
      float wide = max(fwidth(lat), .001);
      float g = max(1. - smoothstep(0., wide * 1.3, abs(fract(lat / 15. - .5) - .5) * 15.),
        abs(lat) < 75.1 ? 1. - smoothstep(0., wide * 1.3, abs(fract(lon / 15. - .5) - .5) * 15. * c) : 0.);
      blank = mix(blank, vec3(.55, .62, .65), g * .55);
      for (int k = 0; k < 4; k++) blank = mix(blank, uPrimeInk[k], meridian(lon, uPrime[k], c) * .7 * uRooms[k]);
      float facing = max(dot(normalize(n), normalize(eye)), 0.);
      vec3 col = mix(blank * (.42 + .58 * pow(facing, .55)), real * (.45 + .75 * pow(facing, .5)), uReveal);
      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }`,
}));
scene.add(globe);

// ink: every coast segment is one instance that knows where it is, where it was thought to be, and how it was moved

const inkVertex = `
  attribute vec2 corner; attribute vec4 a; attribute vec4 b; attribute vec4 ca; attribute vec4 cb;
  uniform float uRound, uCharted, uTruth, uTime, uWidth, uLift, uTrail; uniform vec2 uSize;
  varying float vAge; varying float vSkip;
  float moved(vec4 c) { return uRound < 1. ? c.x * uRound : uRound < 2. ? mix(c.x, c.y, uRound - 1.) : mix(c.y, c.z, min(uRound - 2., 1.)); }
  vec3 place(vec4 v, vec4 c) {
    float keep = 1. - uTruth;
    float lat = radians(v.x + v.z * keep), lon = radians(v.y + (v.w + moved(c) * uCharted) * keep);
    return vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon)) * uLift;
  }
  void main() {
    vec3 A = place(a, ca), B = place(b, cb);
    vAge = uTime - max(ca.w, cb.w);
    vSkip = distance(A, B) > .05 ? 1. : 0.;
    vec4 pa = projectionMatrix * modelViewMatrix * vec4(A, 1.), pb = projectionMatrix * modelViewMatrix * vec4(B, 1.);
    vec2 dir = (pb.xy / pb.w - pa.xy / pa.w) * uSize;
    dir = length(dir) > .0001 ? normalize(dir) : vec2(1., 0.);
    vec4 p = corner.y < .5 ? pa : pb;
    p.xy += (vec2(-dir.y, dir.x) * corner.x + dir * (corner.y - .5) * .8) * uWidth / uSize * p.w;
    gl_Position = p;
  }`;
const inkFragment = `
  uniform vec3 uColor; uniform float uReveal, uAlpha, uShown, uTrail; varying float vAge; varying float vSkip;
  void main() {
    if (vAge < 0. || vSkip > .5 || uShown < .01) discard;
    float alpha = uAlpha * uShown * (uTrail > 0. ? mix(.22, 1., 1. - smoothstep(0., uTrail, vAge)) : 1.);
    gl_FragColor = vec4(mix(uColor, sqrt(uColor) * .35 + .65, uReveal), alpha);
    #include <colorspace_fragment>
  }`;

function correction(voyage, hour) {
  const out = [0, 0, 0], shifted = (voyage.shifts ?? []).reduce((sum, [h, deg]) => sum + (h < hour ? deg : 0), 0);
  voyage.corrections.forEach((c, k) => {
    if (!c) return;
    const t = Math.min(hour / DAY, c.length - 1), i = Math.min(Math.floor(t), c.length - 2);
    out[k] = c[i] + (c[i + 1] - c[i]) * (t - i) - shifted;
  });
  return out;
}

const inks = [];
function ink(voyage, points, pairs, { width, lift, alpha, trail = 0 }) {
  const n = pairs.length / 2, A = new Float32Array(n * 4), B = A.slice(), CA = A.slice(), CB = A.slice();
  for (let s = 0; s < n; s++) {
    for (const [end, P, C] of [[0, A, CA], [1, B, CB]]) {
      const k = pairs[s * 2 + end];
      P.set([points.lat[k], points.lon[k], points.lat_err[k], points.lon_err[k]], s * 4);
      C.set([...correction(voyage, points.hour[k]), points.hour[k] + voyage.start], s * 4);
    }
    // keep both ends on the same side of the seam
    B[s * 4 + 1] += 360 * Math.round((A[s * 4 + 1] - B[s * 4 + 1]) / 360);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]), 2));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  for (const [name, arr] of [['a', A], ['b', B], ['ca', CA], ['cb', CB]]) g.setAttribute(name, new THREE.InstancedBufferAttribute(arr, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uColor: { value: new THREE.Color(INK[voyage.ship]) }, uWidth: { value: width }, uLift: { value: lift },
      uAlpha: { value: alpha }, uTrail: { value: trail }, uShown: { value: 1 } },
    vertexShader: inkVertex, fragmentShader: inkFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  m.frustumCulled = false;
  m.userData.port = run.ships[voyage.ship].port;
  m.userData.width = width;
  inks.push(m);
  scene.add(m);
}
for (const v of run.voyages) {
  const legs = [];
  for (let k = 1; k < v.track.hour.length; k++) legs.push(k - 1, k);
  ink(v, v.track, legs, { width: 1.1, lift: 1.0012, alpha: 0.55, trail: 14 * DAY });
  ink(v, v.coast, v.coast.segments, { width: 2.6, lift: 1.002, alpha: 1 });
}

// the same arithmetic as the shader, for labels and clicks

function believed(lat, lon, latErr, lonErr, c) {
  const r = eased.round, keep = 1 - eased.truth;
  const m = r < 1 ? c[0] * r : r < 2 ? c[0] + (c[1] - c[0]) * (r - 1) : c[1] + (c[2] - c[1]) * Math.min(r - 2, 1);
  return [lat + latErr * keep, lon + (lonErr + m * eased.charted) * keep];
}

const labels = [];
function label(cls, text, where, when, rank) {
  const node = el('div', cls, text);
  $('labels').append(node);
  labels.push({ node, where, when, rank, w: 0 });
  return node;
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

const v3 = new THREE.Vector3(), view = new THREE.Vector3();
function placeLabels(width, height) {
  const taken = [];
  view.copy(camera.position).normalize();
  const limb = 1 / camera.position.length();
  v3.set(0, 0, 0).project(camera);
  const cx = (v3.x + 1) / 2 * width, cy = (1 - v3.y) / 2 * height;
  const disc = Math.tan(Math.asin(limb)) / Math.tan(camera.fov * rad / 2) * height / 2;
  for (const l of labels.sort((x, y) => x.rank - y.rank)) {
    let show = Boolean(l.when());
    if (show) {
      const [lat, lon] = l.where();
      at(lat, lon, 1.004, v3);
      show = v3.dot(view) > limb + 0.05;
      if (show) {
        v3.project(camera);
        const x = Math.round((v3.x + 1) / 2 * width), y = Math.round((1 - v3.y) / 2 * height);
        l.node.style.visibility = 'visible';
        l.w ||= l.node.offsetWidth;
        const edge = cx + Math.sqrt(Math.max(disc ** 2 - (y - cy) ** 2, 0)) - 6;
        const left = x + 9 + l.w > edge ? x - 9 - l.w : x + 9;
        const box = [left, y - 10, left + l.w, y + 9];
        show = !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
        if (show) { taken.push(box); l.node.style.transform = `translate(${box[0]}px, ${box[1]}px)`; }
      }
    }
    l.node.style.visibility = show ? 'visible' : 'hidden';
  }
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

const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(x, y) {
  mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObject(globe)[0], box = $('picked');
  let best = { d: 0.035 * camera.position.length() / 4 };
  if (hit) for (const v of run.voyages) {
    if (state.room !== 'both' && run.ships[v.ship].port !== state.room) continue;
    const c = v.coast;
    for (let k = 0; k < c.lat.length; k++) {
      if (c.hour[k] + v.start > state.time) continue;
      const [lat, lon] = believed(c.lat[k], c.lon[k], c.lat_err[k], c.lon_err[k], correction(v, c.hour[k]));
      const d = at(lat, lon, 1, v3).distanceTo(hit.point);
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
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) pick(e.clientX, e.clientY);
});

// controls

let dirty = true;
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
  dirty = true;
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

function size() {
  const small = innerWidth <= 760;
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = small ? 54 : 32;
  camera.setViewOffset(innerWidth, innerHeight, small ? 0 : -192, small ? innerHeight * 0.19 : 28, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
  shared.uSize.value.set(innerWidth, innerHeight);
  dirty = true;
}
addEventListener('resize', size);
controls.addEventListener('change', () => { dirty = true; });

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
    dirty = true;
  }
  const want = target();
  for (const k of Object.keys(want)) {
    const gap = want[k] - eased[k];
    if (Math.abs(gap) > 0.0005) {
      eased[k] = still ? want[k] : eased[k] + gap * (1 - Math.exp(-dt * 3.2));
      dirty = true;
    } else eased[k] = want[k];
  }
  controls.update();
  if (dirty) {
    dirty = false;
    shared.uRound.value = eased.round;
    shared.uCharted.value = eased.charted;
    shared.uTruth.value = eased.truth;
    shared.uReveal.value = eased.reveal;
    shared.uTime.value = state.time;
    globe.material.uniforms.uRooms.value.fromArray([0, 1, 2, 3].map((k) => eased[ports[k]] ?? 0));
    for (const m of inks) m.material.uniforms.uShown.value = eased[m.userData.port];
    renderer.render(scene, camera);
    placeLabels(innerWidth, innerHeight);
  }
  requestAnimationFrame(frame);
}
size();
set({ playing: !still, time: still ? run.end : 0 });
requestAnimationFrame(frame);
window.atlas = { state, set, eased, run, camera };
