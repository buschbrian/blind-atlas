import * as THREE from './three/three.module.js';
import { clock, earthSeen, marsNow } from './game/now.js';
import { height, nearest } from './game/place.js';
import { aim, BODIES, DARK, daysAt, dimmed, faintest, ground, HOUR_MS, nextDark, nextSight, pole, rises, skyline, SOL_MS, star, sunUp, wanderers } from './game/sky.js';
import { loadWorld, mod, wrap } from './game/world.js';
import { $, el } from './globe.js';

const rad = Math.PI / 180, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FIRST = Date.UTC(2010, 0, 2), LAST = Date.UTC(2049, 11, 31, 12), RUN = 900;  // RUN: how much faster time goes while the night runs
const COLORS = { sun: '#fff3da', mercury: '#d8cfc4', venus: '#fff4d6', earth: '#a9ccff', moon: '#d9d9d6', jupiter: '#ffe3bd', saturn: '#f7dfa8', uranus: '#bfeaf0', neptune: '#9db8ff', phobos: '#b8a392', deimos: '#c9b8a6' };
const NAMES = { sun: 'the Sun', mercury: 'Mercury', venus: 'Venus', earth: 'Earth', moon: 'our Moon', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune', phobos: 'Phobos', deimos: 'Deimos' };
const SPOTS = [['Gale crater', -4.59, 137.44], ['Jezero crater', 18.44, 77.45], ['Inside Valles Marineris', -13.5, 295], ['The top of Olympus Mons', 18.35, 226.9], ['Near the north pole', 86, 5], ['Corrow', 31, 93]];
const big = (s) => s[0].toUpperCase() + s.slice(1);
const number = (x) => (x >= 100 ? Number(x.toPrecision(2)) : Math.round(x)).toLocaleString('en-US');

let world, places, data, moons;
try {
  const get = async (name) => { const r = await fetch(`data/${name}`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
  [world, places, data, moons] = await Promise.all([get('world.bin').then((r) => r.arrayBuffer()).then(loadWorld), ...['places.json', 'sky.json', 'moons.json'].map((name) => get(name).then((r) => r.json()))]);
} catch (error) {
  $('loading').textContent = 'The sky did not load. Reload the page to try again.';
  throw error;
}
$('loading').remove();

// the picture

let renderer, dirty = true;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
} catch {
  $('problem').hidden = false;
  $('problem').textContent = 'This page needs WebGL, which this browser has turned off.';
  throw new Error('no WebGL');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 1, 0.1, 20), stars = new THREE.Group();  // east is x, up is y, south is z
stars.matrixAutoUpdate = false;
scene.add(stars);
const shared = { uSun: { value: new THREE.Vector3(0, -1, 0) }, uSunUp: { value: -30 }, uSize: { value: new THREE.Vector2(1, 1) }, uPixel: { value: 1 }, uLimit: { value: 6.5 }, uNear: { value: 0 } };
const layer = (geometry, order, uniforms, vertexShader, fragmentShader, parent = scene, Kind = THREE.Mesh) => {
  const m = new Kind(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }));
  m.renderOrder = order;
  m.frustumCulled = false;
  parent.add(m);
  return m;
};

const haze = new THREE.TextureLoader().load('data/milky-way.webp', () => { dirty = true; });
Object.assign(haze, { wrapS: THREE.RepeatWrapping, generateMipmaps: false, minFilter: THREE.LinearFilter });
const air = `
  vec3 glow(vec3 d, float up) {
    float day = smoothstep(-9., 9., uSunUp), dusk = smoothstep(-17., -3., uSunUp) * (1. - smoothstep(3., 16., uSunUp)), near = max(dot(d, uSun), 0.);
    vec3 col = mix(vec3(.50, .30, .16), vec3(.27, .16, .09), sqrt(max(up, 0.))) * day;
    col += vec3(.20, .09, .045) * exp(-max(up, 0.) * 5.) * pow(.5 + .5 * dot(d, uSun), 2.5) * dusk;
    return col + (vec3(.10, .26, .50) * pow(near, 16.) * dusk + vec3(.30, .26, .22) * pow(near, 30.) * day * (1. - .75 * dusk)) * smoothstep(-14., -1., uSunUp);
  }`;
layer(new THREE.SphereGeometry(5, 48, 32), 0, { uTurn: { value: new THREE.Matrix3() }, uHaze: { value: haze } },
  'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  `uniform vec3 uSun; uniform float uSunUp, uLimit; uniform mat3 uTurn; uniform sampler2D uHaze; varying vec3 p; ${air}
  void main() {
    vec3 d = normalize(p), s = uTurn * d;
    float band = texture2D(uHaze, vec2(atan(s.y, s.x) / 6.2831853, asin(clamp(s.z, -1., 1.)) / 3.14159265 + .5)).r;
    vec3 col = vec3(.0016, .0019, .0036) + vec3(.052, .049, .056) * pow(band, 1.25) * smoothstep(3.5, 6.5, uLimit) * smoothstep(0., .35, d.y) + glow(d, d.y);
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += grain / 200.;
  }`);
const turn = scene.children.at(-1).material.uniforms.uTurn.value;

const segments = [];
for (const [, lines] of data.lines) for (const line of lines) for (let k = 0; k + 3 < line.length; k += 2) segments.push(...star(line[k], line[k + 1]), ...star(line[k + 2], line[k + 3]));
const figures = layer(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(segments, 3)), 1, {},
  'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  'uniform float uLimit; void main() { float a = .34 * smoothstep(2., 6., uLimit); gl_FragColor = vec4(vec3(.36, .55, .70) * a, a); }', stars, THREE.LineSegments);

const count = data.stars.length / 4, spots = new Float32Array(count * 3), kinds = new Float32Array(count * 2);
for (let k = 0; k < count; k++) { spots.set(star(data.stars[k * 4] / 1000, data.stars[k * 4 + 1] / 1000), k * 3); kinds.set([data.stars[k * 4 + 2] / 100, data.stars[k * 4 + 3] / 100], k * 2); }
layer(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3)).setAttribute('kind', new THREE.BufferAttribute(kinds, 2)), 2, {},
  `attribute vec2 kind; uniform float uPixel, uLimit, uNear; varying vec3 vColor; varying float vShow;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.);
    float mag = kind.x + .54 / max(w.y + .05, .05), room = uLimit - mag, t = clamp((kind.y + .3) / 2., 0., 1.);
    vShow = clamp(room * .19 + .34, 0., 1.) * step(0., room);
    vColor = t < .3 ? mix(vec3(.62, .74, 1.), vec3(1., .98, .95), t / .3) : mix(vec3(1., .98, .95), vec3(1., .62, .36), (t - .3) / .7);
    gl_PointSize = (3.1 + .92 * pow(max(5.4 - mag, 0.), 1.24) + uNear) * uPixel;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`,
  `varying vec3 vColor; varying float vShow;
  void main() {
    float r = length(gl_PointCoord - .5) * 2.;
    float a = (exp(-r * r * 5.) + .14 * (1. - smoothstep(.1, 1., r))) * vShow;
    gl_FragColor = vec4(mix(vColor, vec3(1.), exp(-r * r * 14.) * .7), 1.);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * .6);
  }`, stars, THREE.Points);

const square = new THREE.PlaneGeometry(2, 2), lamps = Object.fromEntries(BODIES.toReversed().map((name, k) => [name, layer(square, 3 + k / 100,
  { uWay: { value: new THREE.Vector3() }, uDisk: { value: 0 }, uGlow: { value: 5 }, uShow: { value: 0 }, uColor: { value: new THREE.Color(COLORS[name]) }, uLit: { value: new THREE.Vector3(0, 0, 1) } },
  `uniform vec3 uWay; uniform vec2 uSize; uniform float uDisk, uGlow; varying vec2 q;
  void main() { q = position.xy * (max(uDisk, uGlow) + 2.); vec4 c = projectionMatrix * viewMatrix * vec4(uWay, 1.); c.xy += q / uSize * 2. * c.w; gl_Position = c; }`,
  `uniform float uDisk, uGlow, uShow; uniform vec3 uColor, uLit; varying vec2 q;
  void main() {
    float r = length(q), size = max(uDisk, .001), disk = smoothstep(1.2, 3.5, uDisk), in_ = (1. - smoothstep(size - 1., size + .4, r)) * disk;
    vec3 n = vec3(q / size, sqrt(max(1. - r * r / size / size, 0.)));
    float light = uLit == vec3(0.) ? 1. : pow(max(dot(n, uLit), 0.), .8);
    float g = r / uGlow, halo = (exp(-g * g * 7.) + .14 * max(1. - g, 0.)) * (1. - smoothstep(1.5, 9., uDisk));
    gl_FragColor = vec4(uColor, 1.);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * (.03 + .97 * light) * in_ + mix(gl_FragColor.rgb, vec3(1.), exp(-g * g * 14.) * .7) * halo, in_ + halo * .6) * uShow;
  }`)]));

const WAYS = 720, belts = [5, 4, 3, 2, 1, 0].map((belt, k) => layer(new THREE.BufferGeometry(), 10 + k, { uFar: { value: [0, .10, .22, .38, .58, .82][belt] } },  // the farthest is drawn first
  'varying vec3 p; varying float vDeep; attribute float deep; void main() { p = position; vDeep = deep; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
  `uniform vec3 uSun; uniform float uSunUp, uFar; varying vec3 p; varying float vDeep; ${air}
  void main() {
    vec3 d = normalize(p), rock = mix(vec3(.21, .085, .038), vec3(.12, .045, .020), vDeep) * (.05 + smoothstep(-8., 14., uSunUp));
    gl_FragColor = vec4(mix(rock + vec3(.0010, .0009, .0011), glow(vec3(d.x, .02, d.z), .02) + vec3(.0016, .0017, .0026), uFar * .62), 1.);
    #include <colorspace_fragment>
  }`));
function raise(lines) {
  belts.forEach((m, k) => {
    const line = lines[5 - k], at = new Float32Array((WAYS + 1) * 6), deep = new Float32Array((WAYS + 1) * 2), index = [];
    for (let j = 0; j <= WAYS; j++) {
      const h = j / WAYS * 360 * rad, up = line[j % WAYS] * rad;
      for (const [n, a] of [[0, up], [1, -Math.PI / 2 + .001]]) { at.set([Math.cos(a) * Math.sin(h), Math.sin(a), -Math.cos(a) * Math.cos(h)], (j * 2 + n) * 3); deep[j * 2 + n] = n; }
      if (j < WAYS) index.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 2, j * 2 + 1, j * 2 + 3);
    }
    m.geometry.dispose();
    m.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('deep', new THREE.BufferAttribute(deep, 1));
    m.geometry.setIndex(index);
  });
}

// where, when and which way

let lat = 0, lon = 0, high = 0, place = '', when = Date.now(), mode = 'live', noon = 0, g, seen, sunHigh = 0, ridge, chosen = null, follow = false, named = true;
const look = { az: 180, up: 22, wide: 70 }, goal = { ...look };
let moving = false;
const local = (v) => { const dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]; return [dot(g.east), dot(g.up), -dot(g.north)]; };
const edge = (az) => ridge[Math.round(mod(az, 360) / 360 * WAYS) % WAYS];
const visible = (name, s = seen[name], high = sunHigh) => name === 'sun' ? s.up > edge(s.az) : s.up > edge(s.az) && !s.dark && s.mag + dimmed(s.up) < faintest(high);

function stand(a, b, title) {
  lat = Math.min(Math.max(a, -90), 90);
  lon = mod(b, 360);
  const near = nearest(places, lat, lon), port = Object.entries(world.ports).find(([, p]) => Math.hypot(p[0] - lat, wrap(p[1] - lon)) < 1);
  place = title ?? SPOTS.find(([, x, y]) => Math.hypot(x - lat, wrap(y - lon)) < 0.02)?.[0] ?? port?.[0] ?? `${near.inside ? '' : 'near '}${near.place[0]}`;
  high = height(world, lat, lon);
  const lines = skyline(world, lat, lon, WAYS);
  ridge = Float32Array.from(lines[0], (_, k) => Math.max(...lines.map((line) => line[k])));
  raise(lines);
  for (const b of $('places').children) b.setAttribute('aria-pressed', String(b.textContent === place));
  $('walk').href = `explore.html#${lat.toFixed(2)},${lon.toFixed(2)}`;
}
/** Set the moment. keep: stay within the same day on the slider. */
function set(ms, how = 'set', keep = false) {
  when = Math.min(Math.max(ms, FIRST), LAST);
  mode = how;
  note = '';
  if (!keep) noon = when - mod(clock(lat, lon, marsNow(when)).hour - 12, 24) * HOUR_MS;
  work();
  say();
}
function work() {
  g = ground(lat, lon, when, high);
  seen = wanderers(g, when, moons);
  sunHigh = seen.sun.up;
  const [e, u, n] = [g.east, g.up, g.north];
  stars.matrix.set(e[0], e[1], e[2], 0, u[0], u[1], u[2], 0, -n[0], -n[1], -n[2], 0, 0, 0, 0, 1);
  stars.matrixWorldNeedsUpdate = true;
  turn.set(e[0], u[0], -n[0], e[1], u[1], -n[1], e[2], u[2], -n[2]);
  shared.uSun.value.set(...local(seen.sun.way));
  shared.uSunUp.value = sunHigh;
  shared.uLimit.value = faintest(sunHigh);
  dirty = true;
}

// in words

const WINDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const wind = (az) => WINDS[Math.round(az / 45) % 8];
const whereabouts = (s) => (s.up > 75 ? 'almost overhead' : `${s.up < 15 ? 'low' : s.up > 50 ? 'high' : 'up'} in the ${wind(s.az)}`);
const time = (h) => { const m = Math.floor(h * 60) % 1440; return `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'am' : 'pm'}`; };
let spoken = 0;
function say() {
  spoken = performance.now();
  const now = marsNow(when), hour = clock(lat, lon, now).hour, up = Math.round(sunHigh), out = BODIES.filter((name) => name !== 'sun' && name !== 'moon' && seen[name].mag < 4 && visible(name)).sort((a, b) => seen[a].mag - seen[b].mag);
  const state = sunHigh > -0.2 && !visible('sun') ? 'The Sun is behind the hills.' : sunHigh > -0.2 ? `The Sun is ${Math.max(up, 0)}° up${sunHigh > 3 ? ', so the sky is too bright for stars' : ''}.` : sunHigh > DARK ? `The Sun is ${Math.max(-up, 1)}° below level ground, and the stars are ${sunUp(lat, lon, when + 6e4) > sunHigh ? 'fading' : 'coming out'}.` : 'It is dark.';
  $('stand').textContent = `You are ${place.startsWith('near') || place.startsWith('Near') || place.startsWith('Inside') ? place[0].toLowerCase() + place.slice(1) : place.startsWith('The top') ? 'at the' + place.slice(3) : `at ${place}`}. ${state}`;
  $('up').textContent = out.length ? `Up now: ${out.map((name) => `${NAMES[name]}, ${whereabouts(seen[name])}`).join('; ')}.` : sunHigh > 0 ? '' : 'No bright planets or moons are in sight.';
  if (document.activeElement !== $('date')) $('date').value = new Date(when).toLocaleDateString('sv');  // year-month-day, by the same clock as the line below
  $('hour-label').replaceChildren(`${time(hour)} on Mars`, el('small', '', `${new Date(when).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} on your clock`));
  const slid = Math.min(Math.max((when - noon) / HOUR_MS, 0), 24);
  $('hour').value = slid;
  $('hour').setAttribute('aria-valuetext', `${time(hour)} on Mars`);
  $('hour').setAttribute('aria-label', 'Time of day on Mars');
  $('live').setAttribute('aria-pressed', String(mode === 'live'));
  $('run').setAttribute('aria-pressed', String(mode === 'run'));
  $('run').textContent = mode === 'run' ? 'Stop the clock' : 'Let the night run';
  if (chosen) tell();
  if (mode !== 'run') try { history.replaceState(null, '', `#${lat.toFixed(2)},${lon.toFixed(2)}${mode === 'live' ? '' : `,${new Date(when).toISOString().slice(0, 16)}Z`}`); } catch { /* a link is a nicety */ }
}

// things to look for. way: a direction among the stars; without one it is a planet or a moon

const figure = Object.fromEntries(data.figures.map(([key, latin, plain, rank, ra, dec]) => [key, { latin, plain, rank, way: star(ra, dec) }]));
const known = data.named.map(([k, name, home, years]) => ({ k, name, home, years, mag: data.stars[k * 4 + 2] / 100, way: star(data.stars[k * 4] / 1000, data.stars[k * 4 + 1] / 1000) }));
const markeb = known.find((s) => s.name === 'Markeb');
const between = (a, b) => Math.acos(Math.min(Math.max(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1), 1)) / rad;
const spin = () => { const p = star(...pole(daysAt(when))); return lat >= 0 ? p : p.map((x) => -x); };
const light = (s) => { const m = s.au * 499.004784 / 60; return m < 1 ? 'less than a minute' : m > 90 ? `${(m / 60).toFixed(1)} hours` : `${Math.round(m)} minutes`; };
const far = (s) => `${number(s.au * 149.5978707)} million km away`;
const apart = (name) => between(seen[name].way, seen.sun.way);
const ABOUT = {
  earth: () => {
    const gap = between(seen.earth.way, seen.moon.way), lost = apart('earth') < 8;
    const moon = gap < 0.02 ? 'Our Moon is right in line with it.' : visible('moon') ? `Our Moon is the little light beside it, ${gap.toFixed(2)}° away.${look.wide >= 6 && goal.wide >= 6 ? ' Look closer to see them apart.' : ''}` : `Our Moon is ${gap.toFixed(2)}° from it, but you cannot see it right now.`;
    return `Home. ${lost ? 'Right now it is lost in the glare of the Sun. It' : `It is ${earthSeen(when).evening ? 'an evening' : 'a morning'} star from here. It`} is ${far(seen.earth)}, and its light takes ${light(seen.earth)} to reach you. ${moon}${place === SPOTS[0][0] && Math.abs(when - PHOTO) < HOUR_MS / 2 ? ' On this evening in 2014, about 80 minutes after sunset, Curiosity took a picture of the two of them.' : ''}`;
  },
  moon: () => `Our own Moon, seen from ${far(seen.moon)}. People have been there.`,
  venus: () => `Venus is wrapped in white cloud, so it shines brightly from here too. It is ${far(seen.venus)}.`,
  mercury: () => 'Mercury never strays far from the Sun, and from Mars it stays closer still. It is hard to catch.',
  jupiter: () => `The largest planet, ${far(seen.jupiter)}. Mars is nearer to it than Earth is, so it can look brighter here than it ever does from home.`,
  saturn: () => `Saturn is ${far(seen.saturn)}. Its rings are real, but it takes a telescope to see them, and this page does not draw them.`,
  uranus: () => 'Uranus is only just bright enough to see with your own eyes, and only on a very clear night.',
  neptune: () => 'Neptune is too faint to see without a telescope.',
  phobos: () => `The larger moon of Mars, ${number(seen.phobos.au * 149597870.7)} km away. It goes round in less than eight hours, faster than Mars turns. ${rises(moons.phobos, lat) ? 'So it rises in the west and sets in the east.' : 'It stays so low over the equator that it never rises here.'}${seen.phobos.dark ? ' Right now it is in the shadow of Mars, and you cannot see it.' : ''}`,
  deimos: () => `The smaller moon of Mars, ${number(seen.deimos.au * 149597870.7)} km away. ${rises(moons.deimos, lat) ? 'It nearly keeps pace with the turning ground, so near the equator it takes more than two days to cross the sky. It looks like a bright star.' : 'It stays so close to the equator that it never rises here.'}${seen.deimos.dark ? ' Right now it is in the shadow of Mars, and you cannot see it.' : ''}`,
  sun: () => `The Sun looks about two thirds as wide as it does from Earth. Sunsets here are blue: the fine dust sends blue light forward, toward you.`,
};
const TARGETS = {
  earth: { title: 'Earth and the Moon' }, jupiter: { title: 'Jupiter' }, venus: { title: 'Venus' }, saturn: { title: 'Saturn' }, phobos: { title: 'Phobos' }, deimos: { title: 'Deimos' },
  pole: { title: 'The still point', way: spin, says: () => (lat >= 0 ? 'The whole sky turns about this spot. On Earth, Polaris marks it. Mars leans another way, and its spot is an empty one between Deneb and Alderamin.' : `The whole sky turns about this spot. The star ${between(markeb.way, spin()).toFixed(0)}° from it is Markeb, so Mars has a south star. Earth has no bright one.`) },
  orion: { title: 'Orion', way: () => figure.Ori.way, says: () => 'The same Orion you know from home. The stars are so far away that the trip to Mars does not change their patterns at all.' },
  galaxy: { title: 'The heart of the Milky Way', way: () => star(266.42, -29.01), says: () => 'The middle of our galaxy lies this way, behind clouds of dust between the stars. The pale band is the light of stars too faint to see one by one.' },
};
const warmth = (k) => { const c = data.stars[k * 4 + 3] / 100; return c < 0.2 ? ' It shines blue-white, hotter than the Sun.' : c > 1.1 ? ' It has an orange glow, and is cooler than the Sun.' : ''; };
const target = (key) => {
  if (key in TARGETS) return TARGETS[key];
  if (key in ABOUT) return { title: big(NAMES[key]) };
  if (key in figure) { const f = figure[key]; return { title: f.latin, way: () => f.way, says: () => `${f.plain === f.latin ? 'A constellation' : `The constellation of ${key === 'Com' ? '' : 'the '}${f.plain}`}. It has the same shape from here as from Earth.` }; }
  if (key.startsWith('#')) { const k = Number(key.slice(1)); return { title: 'A star without a name', way: () => star(data.stars[k * 4] / 1000, data.stars[k * 4 + 1] / 1000), says: () => `Only a few hundred stars have an official name, and this is one of the many others.${warmth(k)}` }; }
  const s = known.find((x) => x.name === key), f = figure[s.home];
  return { title: s.name, way: () => s.way, says: () => `A star in ${f.latin}. ${s.years ? `Its light has been on the way for about ${number(s.years)} years.` : 'Its distance is hard to pin down.'}${warmth(s.k)}${key === 'Polaris' ? ' It marks north on Earth. Here it goes round the sky like any other star.' : ''}` };
};
const spotOf = (key) => { const t = target(key); return t.way ? { ...aim(g, t.way()), way: t.way() } : seen[key]; };
function tell() {
  const t = target(chosen), s = spotOf(chosen);
  const words = `${(t.says ?? ABOUT[chosen])()}${s.up < edge(s.az) ? ' It is below the horizon now.' : ''}${note}`;
  if ($('thing-name').textContent !== t.title) $('thing-name').textContent = t.title;
  if ($('thing-says').textContent !== words && (mode !== 'run' || spoken - told > 4000)) { $('thing-says').textContent = words; told = spoken; }
  const close = chosen in ABOUT && chosen !== 'sun' && visible(chosen);
  $('closer').hidden = !close;
  $('closer').textContent = goal.wide < 20 ? 'Step back' : 'Look closer';
}
let told = -1e9, note = '';
const announce = () => { $('status').textContent = [chosen && follow ? `${$('thing-name').textContent}. ${$('thing-says').textContent}` : '', $('stand').textContent, $('up').textContent].filter(Boolean).join(' '); };  // for screen readers, when something was asked for
function choose(key, { wide } = {}) {
  chosen = key;
  told = -1e9;
  $('thing').hidden = false;
  $('hello').hidden = true;
  follow = true;
  if (wide) goal.wide = wide;
  moving = true;
  for (const b of $('targets').children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
  tell();
  $('panel').scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  announce();
  dirty = true;
}
function seek(key) {
  const t = target(key);
  let ms = nextSight({ lat, lon, high, edge, moons }, when, LAST, key, t.way?.());
  if (key === 'earth' && ms !== null) for (let k = 0; k < 13; k++) {  // a little later if that brings out our Moon beside it
    const t = ms + k * HOUR_MS / 6, at = ground(lat, lon, t, high), all = wanderers(at, t, moons), sun = all.sun.up;
    if (t <= LAST && visible('earth', all.earth, sun) && visible('moon', all.moon, sun)) { ms = t; break; }
  }
  const wait = ms - when;
  note = '';
  if (ms !== null && ms > when) set(ms);
  if (ms === null) note = when + 800 * SOL_MS > LAST ? ' There is no good look at it from here before the end of 2049, where this page stops.' : ' You cannot get a good look at it from this spot. Try standing somewhere else.';
  else if (wait > 1.5 * SOL_MS) note = ` The next good look is on ${new Date(ms).toLocaleDateString('en-US', { dateStyle: 'long' })}, so the clock has moved on.`;
  choose(key, { wide: goal.wide < 20 ? 70 : undefined });
}
for (const key of Object.keys(TARGETS)) {
  const b = el('button', '', TARGETS[key].title);
  Object.assign(b, { type: 'button' });
  b.dataset.key = key;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => { seek(key); $('thing-name').focus({ preventScroll: true }); });
  $('targets').append(b);
}
$('closer').addEventListener('click', () => {
  goal.wide = goal.wide < 20 ? 70 : chosen === 'earth' || chosen === 'moon' ? Math.max(between(seen.earth.way, seen.moon.way) * 3.2, 0.3) : Math.max(seen[chosen].wide * 9, 0.12);
  follow = moving = true;
  tell();
});

// time and place

const refresh = () => { if (follow) moving = true; announce(); };
$('live').addEventListener('click', () => { set(Date.now(), 'live'); refresh(); });
function night(from) {
  const ms = nextDark(lat, lon, from);
  if (ms === null || ms > LAST) { $('stand').textContent = 'There is no dark hour here before the end of 2049, where this page stops.'; announce(); return; }
  set(ms);
  if (ms - from > 1.5 * SOL_MS) $('stand').textContent += ` It does not get dark here until ${new Date(ms).toLocaleDateString('en-US', { dateStyle: 'long' })}, so the clock has moved on.`;
  refresh();
}
$('tonight').addEventListener('click', () => {
  let from = when;
  for (let k = 0; k < 24 * 4 && sunUp(lat, lon, from) <= 0; k++) from += HOUR_MS / 4;  // past this night, to the next one
  night(from);
});
$('run').addEventListener('click', () => { set(when, mode === 'run' ? 'set' : 'run'); });
$('hour').addEventListener('input', () => { set(noon + Number($('hour').value) * HOUR_MS, 'set', true); if (follow) moving = true; });
$('date').addEventListener('change', () => { const ms = Date.parse(`${$('date').value}T00:00`); if (ms > FIRST - 864e5 && ms <= LAST) night(Math.max(ms, FIRST)); });
$('photo').addEventListener('click', () => {
  stand(-4.59, 137.44);
  set(PHOTO);
  choose('earth', { wide: 50 });
  $('thing-name').focus({ preventScroll: true });
});
for (const [name, a, b] of SPOTS) {
  const n = el('button', '', name);
  n.type = 'button';
  n.addEventListener('click', () => { const was = mode; stand(a, b); if (was === 'live' && sunUp(lat, lon, when) > DARK) night(when); else set(when, was); refresh(); });
  $('places').append(n);
}

// looking around

const canvas = $('view'), fingers = new Map();
const perPixel = () => look.wide / canvas.clientHeight;
let pinch = 0, moved = 0;
const zoom = (times) => { goal.wide = Math.min(Math.max(goal.wide * times, 0.12), 100); moving = true; if (chosen) tell(); };
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; pinch = 0; });
canvas.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) { zoom(pinch / gap); look.wide = goal.wide; }
    pinch = gap;
    moved = 99;
    return;
  }
  const dx = e.clientX - was[0], dy = e.clientY - was[1];
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved < 5) return;
  follow = false;
  swing(-dx * perPixel(), dy * perPixel());
});
for (const what of ['pointerup', 'pointercancel']) canvas.addEventListener(what, (e) => { if (what === 'pointerup' && fingers.size === 1 && moved < 5) tap(e.clientX, e.clientY); fingers.delete(e.pointerId); pinch = 0; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(Math.min(Math.max(e.deltaY, -120), 120) * 0.0016)); }, { passive: false });
canvas.addEventListener('keydown', (e) => {
  const step = look.wide / 12, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (move) { follow = false; swing(...move); } else if (e.key === '+' || e.key === '=') zoom(0.8); else if (e.key === '-') zoom(1.25); else return;
  e.preventDefault();
});
$('in').addEventListener('click', () => zoom(0.6));
$('out').addEventListener('click', () => zoom(1 / 0.6));
$('wide').addEventListener('click', () => { goal.wide = 70; if (!follow) { goal.az = look.az; goal.up = Math.max(look.up, edge(look.az) + 14); } moving = true; if (chosen) tell(); });
function swing(az, up) {
  look.az = goal.az = mod(look.az + az / Math.max(Math.cos(look.up * rad), 0.15), 360);
  look.up = goal.up = Math.min(Math.max(look.up + up, -35), 89.5);
  goal.wide = look.wide;
  dirty = true;
}
const v = new THREE.Vector3();
/** Where a direction is on the screen, or null when it is behind you or behind the land. */
function project(way, land = true) {
  const [x, y, z] = local(way);
  v.set(x, y, z);
  if (land && Math.asin(Math.min(Math.max(y, -1), 1)) / rad < edge(Math.atan2(x, -z) / rad)) return null;
  if (v.dot(camera.getWorldDirection(new THREE.Vector3())) < 0.05) return null;
  v.project(camera);
  const p = [(v.x + 1) / 2 * canvas.clientWidth, (1 - v.y) / 2 * canvas.clientHeight];
  return p[0] > -20 && p[1] > -20 && p[0] < canvas.clientWidth + 20 && p[1] < canvas.clientHeight + 20 ? p : null;
}
function tap(x, y) {
  let best = null, gap = 26;
  const offer = (key, way, edgeBy) => { const p = project(way); if (!p) return; const d = Math.hypot(p[0] - x, p[1] - y) - edgeBy; if (d < gap) { gap = d; best = key; } };
  for (const name of BODIES) if (visible(name)) offer(name, seen[name].way, 8);
  for (const s of known) if (s.mag + dimmed(aim(g, s.way).up) < shared.uLimit.value) offer(s.name, s.way, Math.max(3 - s.mag, 0) * 2);
  if (!best) { gap = 14; for (let k = 0; k < count; k++) { const m = data.stars[k * 4 + 2] / 100; if (m > shared.uLimit.value) break; const way = [spots[k * 3], spots[k * 3 + 1], spots[k * 3 + 2]], up = aim(g, way).up; if (up > 0 && m + dimmed(up) < shared.uLimit.value) offer(`#${k}`, way, 0); } }
  if (!best && figures.visible && sunHigh < DARK) { gap = 40; for (const key in figure) offer(key, figure[key].way, 0); }
  if (best) { choose(best); follow = mode === 'run'; moving = false; }
}

// names in the sky

const labels = [];
const label = (cls, text, way, when_, rank, below, wide) => { const node = el('div', cls, text); $('labels').append(node); labels.push({ node, way, when: when_, rank, below, wide, w: 0 }); };
for (const name of BODIES) label('planet', big(NAMES[name].replace('our ', '')), () => seen[name].way, () => visible(name) && (name !== 'moon' || look.wide < 6), name === 'earth' ? 0 : 1, false, () => across(seen[name].wide));
const across = (wide) => Math.tan(wide / 2 * rad) / Math.tan(look.wide / 2 * rad) * canvas.clientHeight / 2;  // half as wide as it is on the screen
WINDS.forEach((name, k) => label('compass', big(name), () => { const a = k * 45 * rad, n = Math.cos(a), e = Math.sin(a), low = Math.tan((edge(k * 45) - look.wide * 0.03) * rad); return g.north.map((x, j) => (x * n + g.east[j] * e + g.up[j] * low) / Math.hypot(1, low)); }, () => k % 2 === 0 || look.wide < 80, 2, true));
for (const key in figure) label('figure', figure[key].latin, () => figure[key].way, () => figures.visible && sunHigh < DARK + 3 && look.wide > 15 && figure[key].rank <= (look.wide > 60 ? 2 : 3), 3 + figure[key].rank / 10, true);
for (const s of known) label('named', s.name, () => s.way, () => { const show = 1.7 + 4 * Math.log10(70 / look.wide); return s.mag < show && s.mag + dimmed(aim(g, s.way).up) < shared.uLimit.value; }, 4 + s.mag / 10);
labels.sort((a, b) => a.rank - b.rank);
function write() {
  const W = canvas.clientWidth, H = canvas.clientHeight, taken = [$('panel'), ...$('controls').children].map((n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; });
  for (const l of labels) {
    const compass = l.node.className === 'compass', p = (named || compass) && l.when() ? project(l.way(), !compass) : null;
    let show = Boolean(p);
    if (show) {
      l.w ||= l.node.offsetWidth;
      const x = Math.round(l.below ? p[0] - l.w / 2 : p[0] + 9 + (l.wide?.() ?? 0)), y = Math.round(p[1] - 10), box = [x, y, x + l.w, y + 19];
      show = x > 2 && box[2] < W - 2 && y > 2 && box[3] < H - 2 && !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
      if (show) { taken.push(box); l.node.style.transform = `translate(${x}px, ${y}px)`; }
    }
    l.node.style.visibility = show ? 'visible' : 'hidden';
  }
  const m = chosen && chosen !== 'orion' && !(chosen in figure) ? project(spotOf(chosen).way) : null;
  $('mark').hidden = !m || look.wide < 6;
  $('wide').parentElement.hidden = look.wide > 45;
  if (m) $('mark').style.transform = `translate(${m[0]}px, ${m[1]}px)`;
}

function draw() {
  const W = canvas.clientWidth, H = canvas.clientHeight, small = W <= 760;
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.fov = look.wide;
  if (small) camera.setViewOffset(W, H, 0, H * 0.2, W, H); else camera.setViewOffset(W, H, -180, 0, W, H);
  const a = look.az * rad, u = look.up * rad;
  camera.up.set(0, 1, 0);
  camera.lookAt(Math.cos(u) * Math.sin(a), Math.sin(u), -Math.cos(u) * Math.cos(a));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  shared.uSize.value.set(W, H);
  shared.uPixel.value = renderer.getPixelRatio();
  shared.uNear.value = Math.min(Math.max(Math.log2(70 / look.wide), 0), 5) * 0.5;
  for (const name of BODIES) {
    const s = seen[name], uni = lamps[name].material.uniforms, glare = name === 'sun' ? 26 : Math.min(4.5 + 1.5 * Math.max(4 - s.mag - dimmed(s.up), 0), 15);
    uni.uWay.value.set(...local(s.way));
    uni.uDisk.value = across(s.wide);
    uni.uGlow.value = glare;
    uni.uShow.value = name === 'sun' ? 1 : s.dark ? 0 : ((room) => (room <= 0 ? 0 : Math.min(0.35 + room * 0.3, 1)))(faintest(sunHigh) - s.mag - dimmed(s.up));
    if (s.lit) uni.uLit.value.set(...local(s.lit)).transformDirection(camera.matrixWorldInverse); else uni.uLit.value.set(0, 0, 0);
  }
  renderer.render(scene, camera);
  write();
}

const toggle = (id, act) => $(id).addEventListener('click', () => { const on = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', String(on)); act(on); dirty = true; });
toggle('figures', (on) => { figures.visible = on; });
toggle('signs', (on) => { named = on; });
new ResizeObserver(() => { dirty = true; }).observe(canvas);

// the start: a link's spot and moment, or tonight at Gale

const PHOTO = Date.UTC(2014, 0, 31, 22, 21);  // 80 minutes after sunset
const [a, b, moment] = location.hash.slice(1).split(','), given = [a, b].map(Number), there = a !== undefined && b !== undefined && a !== '' && b !== '' && given.every(Number.isFinite) && Math.abs(given[0]) <= 90;
stand(...(there ? given : SPOTS[0].slice(1)));
const linked = moment ? Date.parse(moment) : NaN;
if (linked >= FIRST && linked <= LAST) set(linked);
else { set(Date.now(), 'live'); if (sunHigh > DARK) { night(when); $('hello').textContent += ' It is not dark there now, so the clock starts at the next nightfall.'; } }
$('ready').hidden = false;
$('controls').hidden = false;
const first = visible('earth') ? seen.earth : { az: lat >= 0 ? 180 : 0, up: 25 };
Object.assign(look, { az: first.az, up: Math.min(Math.max(first.up, 18), 60) });
Object.assign(goal, look);

let last = performance.now(), ticked = 0;
function frame(ms) {
  const dt = Math.min(Math.max(ms - last, 0) / 1000, 0.1), k = still ? 1 : 1 - Math.exp(-dt * 3.2);
  last = ms;
  if (mode === 'run' && !document.hidden) {
    when += dt * 1000 * RUN;
    if (when >= LAST) { when = LAST; mode = 'set'; }
    if (when - noon > SOL_MS) noon += SOL_MS;
    work();
    if (ms - spoken > 250 || mode === 'set') say();
  } else if (mode === 'live' && ms - ticked > 1000) {
    ticked = ms;
    when = Math.min(Math.max(Date.now(), FIRST), LAST);
    if (when - noon > SOL_MS) noon += SOL_MS;
    work();
    if (ms - spoken > 20000) say();
  }
  if (follow && chosen) {
    const s = spotOf(chosen), low = edge(s.az);
    goal.az = s.az;
    goal.up = Math.min(s.up, 89.5);
    if (s.up < low) { goal.up = low + 14; goal.wide = Math.max(goal.wide, 60); follow = false; moving = true; tell(); }  // it has set: stay with the horizon
    if (mode === 'run' || mode === 'live') moving = true;
  }
  if (moving) {
    const turnBy = wrap(goal.az - look.az), rise = goal.up - look.up, scale = Math.log(goal.wide / look.wide);
    look.az = mod(look.az + turnBy * k, 360);
    look.up += rise * k;
    look.wide *= Math.exp(scale * k);
    if (Math.abs(turnBy) + Math.abs(rise) < look.wide * 1e-4 && Math.abs(scale) < 1e-3) { Object.assign(look, goal); moving = false; }
    dirty = true;
  }
  if (dirty) { dirty = false; draw(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.sky = { stand, set, seek, choose, look, goal, get when() { return when; }, get seen() { return seen; }, get sunHigh() { return sunHigh; }, get mode() { return mode; } };
