// The planet as the crew sees it: fog over everything, cleared where the ship has been. The land is drawn where the crew
// believes it is, by looking up the true map through the crew's error at that spot.

import * as THREE from '../three/three.module.js';
import { KM_PER_DEG, mod } from './world.js';

const PER = 4, W = 360 * PER, H = 180 * PER, CLEAR_KM = 70, EDGE_KM = 110, OUT_KM = CLEAR_KM + EDGE_KM + 45, AGAIN_H = 120;
const rad = Math.PI / 180, half = THREE.DataUtils.toHalfFloat;

/** For each quarter degree of the believed map: the error east, the error north, the hour first seen, and how clear it is. */
export class Seen {
  constructor() {
    this.data = new Uint16Array(W * H * 4);
    this.texture = new THREE.DataTexture(this.data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    Object.assign(this.texture, { wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
    this.near = new Float32Array(W * H);
    this.last = new Float32Array(W * H);
    this.clear = new Float32Array(W * H);
  }

  /** points: [believed lat, believed lon, error north, error east, hour], in order of time. */
  stamp(points) {
    const { data, near, last, clear } = this, rows = Math.ceil(OUT_KM / KM_PER_DEG * PER);
    data.fill(0);
    last.fill(-1e6);
    clear.fill(0);
    for (const [lat, lon, north, east, hour] of points) {
      const middle = Math.floor((lat + 90) * PER), x0 = lon * PER, errors = [half(east), half(north)], at = half(hour);
      for (let r = Math.max(middle - rows, 0); r <= Math.min(middle + rows, H - 1); r++) {
        const y = ((r + 0.5) / PER - 90 - lat) * KM_PER_DEG, wide = Math.max(Math.cos(((r + 0.5) / PER - 90) * rad), 0.02) * KM_PER_DEG / PER;
        const reach = Math.min(Math.sqrt(Math.max(OUT_KM ** 2 - y * y, 0)) / wide, W / 2 - 1);
        for (let c = Math.ceil(x0 - reach); c <= x0 + reach; c++) {
          const km = Math.hypot((c + 0.5 - x0) * wide, y), i = r * W + mod(c, W);
          if (last[i] < 0) data[i * 4 + 2] = at;
          if (hour - last[i] > AGAIN_H || km < near[i]) {
            near[i] = km;
            data[i * 4] = errors[0];
            data[i * 4 + 1] = errors[1];
          }
          last[i] = hour;
          const t = Math.min(Math.max((km - CLEAR_KM) / EDGE_KM, 0), 1), open = 1 - t * t * (3 - 2 * t);
          if (open > clear[i]) { clear[i] = open; data[i * 4 + 3] = half(open); }
        }
      }
    }
    this.texture.needsUpdate = true;
  }
}

/** How a planet looks from above. Colors are linear light. cover is how thick the cloud lies, band how far the wind draws it
    out, pace how fast it moves. The first is the look of the four harbours. A start somewhere unknown gets one of the others. */
export const SKIES = [
  { words: 'grey cloud', night: [.012, .055, .085], dusk: [.075, .15, .20], cloud: [.70, .79, .82], low: [.030, .014, .040], land: [.150, .062, .115], high: [.62, .43, .36],
    deep: [.002, .022, .045], sea: [.010, .17, .20], shoal: [.05, .20, .18], rim: [.16, .42, .58], glow: [.22, .55, .75], sun: [-.5, .55, .7], cover: 0, band: 1, pace: 1, flash: 0, aurora: 0 },
  { words: 'a honey-colored haze', night: [.10, .055, .012], dusk: [.27, .16, .045], cloud: [.78, .56, .26], low: [.020, .017, .024], land: [.120, .100, .110], high: [.52, .48, .46],
    deep: [.002, .026, .030], sea: [.012, .125, .115], shoal: [.10, .21, .12], rim: [.55, .36, .12], glow: [.80, .52, .18], sun: [-.4, .5, .75], cover: .06, band: 3.4, pace: .8, flash: 0, aurora: 0 },
  { words: 'a violet storm', night: [.012, .008, .040], dusk: [.060, .040, .125], cloud: [.38, .31, .58], low: [.018, .030, .020], land: [.125, .165, .100], high: [.55, .62, .42],
    deep: [.004, .008, .040], sea: [.016, .045, .160], shoal: [.08, .12, .27], rim: [.34, .22, .66], glow: [.42, .28, .85], sun: [-.55, .6, .6], cover: .05, band: 1, pace: 2.2, flash: 1, aurora: 0 },
  { words: 'green northern lights', night: [.003, .008, .022], dusk: [.012, .030, .060], cloud: [.10, .17, .25], low: [.012, .010, .024], land: [.105, .085, .170], high: [.40, .36, .52],
    deep: [.001, .008, .026], sea: [.006, .060, .115], shoal: [.03, .15, .17], rim: [.06, .34, .30], glow: [.10, .50, .40], sun: [-.7, .5, .5], cover: -.03, band: 1.6, pace: .7, flash: 0, aurora: 1 },
  { words: 'a frozen white sky', night: [.10, .16, .24], dusk: [.30, .40, .50], cloud: [.93, .96, 1.], low: [.035, .070, .105], land: [.150, .235, .310], high: [.72, .82, .90],
    deep: [.001, .006, .022], sea: [.008, .040, .095], shoal: [.06, .20, .27], rim: [.45, .62, .75], glow: [.55, .75, .95], sun: [-.3, .5, .8], cover: -.02, band: 2.2, pace: .5, flash: 0, aurora: 0 },
  { words: 'a long pink dusk', night: [.055, .012, .060], dusk: [.22, .070, .150], cloud: [.92, .48, .52], low: [.010, .022, .010], land: [.055, .115, .050], high: [.38, .48, .26],
    deep: [.020, .004, .034], sea: [.135, .030, .150], shoal: [.27, .10, .22], rim: [.65, .25, .38], glow: [.85, .34, .48], sun: [-.85, .35, .42], cover: 0, band: 1.8, pace: .9, flash: 0, aurora: 0 },
  { words: 'a pale jade fog', night: [.010, .050, .030], dusk: [.075, .20, .125], cloud: [.62, .84, .62], low: [.016, .009, .028], land: [.115, .065, .165], high: [.48, .40, .58],
    deep: [.001, .010, .012], sea: [.006, .060, .050], shoal: [.07, .21, .13], rim: [.30, .60, .35], glow: [.40, .80, .50], sun: [-.5, .55, .7], cover: .03, band: 1, pace: 1.2, flash: 0, aurora: 0 },
];
const TINTS = ['night', 'dusk', 'cloud', 'low', 'land', 'high', 'deep', 'sea', 'shoal', 'rim', 'glow', 'sun'], AIR = ['cover', 'band', 'flash', 'aurora'];

/** The depth of the sea in km, for draining it. See Refill in refill.js. */
export function depthMap({ depth, held, stepKm }, cols, rows) {
  const km = Uint16Array.from(held, (_, k) => half(k * stepKm)), data = new Uint16Array(depth.length);  // few depths, many cells
  for (let k = 0; k < data.length; k++) data[k] = km[depth[k]];
  const t = new THREE.DataTexture(data, cols, rows, THREE.RedFormat, THREE.HalfFloatType);
  return Object.assign(t, { wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
}

export function surface(seen) {
  return (shared, truthMap) => new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: truthMap }, uSeen: { value: seen.texture }, uClock: { value: 0 }, uGrid: { value: 0 },
      uHome: { value: 0 }, uDepth: { value: null }, uDrop: { value: 0 }, uDoubt: { value: new THREE.Vector4() }, uAir: { value: new THREE.Vector4(...AIR.map((k) => SKIES[0][k])) },
      ...Object.fromEntries(TINTS.map((k) => [k, { value: new THREE.Vector3(...SKIES[0][k]) }])) },
    vertexShader: `varying vec3 p; varying vec3 n; varying vec3 eye;
      void main() { p = position; n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform sampler2D map, uSeen, uDepth; uniform float uReveal, uGrid, uTime, uClock, uHome, uDrop;
      uniform vec3 night, dusk, cloud, low, land, high, deep, sea, shoal, rim, sun; uniform vec4 uAir, uDoubt;
      varying vec3 p; varying vec3 n; varying vec3 eye;
      float hash(vec3 x) { x = fract(x * .3183099 + .1) * 17.; return fract(x.x * x.y * x.z * (x.x + x.y + x.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float puff(vec3 x, int octaves) { float s = 0., a = .5; for (int i = 0; i < octaves; i++) { s += a * noise(x); x = x * 2.03 + vec3(1.7, 9.2, 5.1); a *= .5; } return s; }
      void main() {
        vec3 q = normalize(p), N = normalize(n), V = normalize(eye), L = normalize(sun);
        float lat = degrees(asin(clamp(q.y, -1., 1.))), lon = degrees(atan(-q.z, q.x)), c = sqrt(max(1. - q.y * q.y, 0.));
        float facing = max(dot(N, V), 0.), light = .22 + 1.05 * max(dot(N, L), 0.), t = uClock * .012;

        // fog, stirred
        vec3 w = q * vec3(1., uAir.y, 1.);  // wind draws the cloud out along the parallels
        vec3 stir = vec3(puff(w * 2.1 + t, 3), puff(w * 2.1 + vec3(5.2, 1.3, 2.8) - t, 3), noise(w * 2.4 + 8.1));
        float thick = puff(w * 3.4 + stir * 2.2 + vec3(t, 0., -t), 5) + uAir.x;
        vec3 fog = mix(dusk, cloud, smoothstep(.30, .72, thick));
        fog = mix(night, fog, smoothstep(.20, .46, thick)) * light;
        if (uAir.z > 0.) {  // lightning: every few seconds a slow glow inside other clouds
          float beat = uClock * .17, turn = floor(beat), glow = smoothstep(0., .05, beat - turn) * (1. - smoothstep(.05, .35, beat - turn));
          float where = noise(q * 5. + 40. * vec3(hash(vec3(turn, 1.7, 4.1)), hash(vec3(2.3, turn, 9.4)), hash(vec3(6.1, 3.9, turn))));
          fog += vec3(.62, .58, 1.) * glow * smoothstep(.80, 1., where) * smoothstep(.25, .6, thick) * 1.3 * uAir.z;
        }

        float wide = max(fwidth(lat), .001);
        // what the crew has seen, where the crew believes it lies
        vec4 s = texture2D(uSeen, vec2(lon / 360., lat / 180. + .5));
        float open = s.a * smoothstep(0., 7., uTime - s.b);
        float torn = (puff(q * 15. + t * 3., 5) - .46) * 3.4 * smoothstep(0., .06, open) * (1. - open);
        open = max(smoothstep(.14, .80, open + torn), uReveal);
        vec2 uv = vec2(lon / 360., lat / 180. + .5), dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
        vec2 spot = uv - vec2(s.r / 360., s.g / 180.) * (1. - uReveal);
        vec3 real = textureGrad(map, spot, dx, dy).rgb, soft = real * 2.;
        float dry = 0.;
        if (uDrop > 0.) {  // the sea has been drained, and stands uDrop km below its shore
          float stands = texture2D(uDepth, spot).r - uDrop, blue = smoothstep(-.02, .05, real.b - real.r);
          dry = blue * (1. - smoothstep(-.012, .012, stands)) * uReveal;
          real += vec3(.03, .16, .17) * blue * (1. - smoothstep(0., .5, stands)) * min(uDrop * 4., 1.);
          real = mix(real, mix(vec3(.10, .028, .014), vec3(.50, .20, .10), smoothstep(.10, .75, sqrt(dot(textureGrad(map, spot, dx, dy).rgb, vec3(.3, .5, .2))))), dry);
        }
        // the picture is coarser than the screen: average around the spot and roughen the edge, so the shore is not made of squares
        vec2 near = vec2(.10 / 360. / max(c, .05), .10 / 180.);
        for (int k = 0; k < 6; k++) { float a = float(k) * 1.0472 + .3; soft += textureGrad(map, spot + near * vec2(cos(a), sin(a)), dx, dy).rgb; }
        soft /= 8.;
        float rough = puff(q * 520., 3) - .44, wet = (soft.b - soft.r) / (soft.b + soft.r + .02);
        float wash = smoothstep(-.10, .10, wet + rough * .5) * (1. - dry), tone = sqrt(dot(soft, vec3(.3, .5, .2)));
        float relief = clamp(pow(dot(real, vec3(.3, .5, .2)) / max(dot(soft, vec3(.3, .5, .2)), .002), 1.6), .35, 2.4);
        float grain = .70 + .66 * puff(q * 300., 4);
        vec3 rock = mix(low, land, smoothstep(.08, .34, tone));
        rock = mix(rock, high, smoothstep(.30, .85, tone)) * grain * relief;
        vec3 water = mix(deep, sea, smoothstep(.16, .62, tone));
        water += shoal * (1. - smoothstep(.0, .75, abs(wet))) * .5;
        vec3 ground = mix(mix(rock, water, wash), real, uReveal) * light * 1.25;
        vec3 rq = vec3(q.x * .8 - q.z * .6, q.y, q.x * .6 + q.z * .8) + q.yzx * .35;  // turned, so the noise shows no grid
        vec3 ripple = vec3(puff(rq * 150. + uClock * .35, 4), puff(rq.zxy * 150. + 7. - uClock * .3, 4), puff(rq.yzx * 130. + 13., 4)) - .46;
        ripple *= 1. - smoothstep(.03, .10, wide);  // from far away the ripples are smaller than a pixel
        ground += wash * vec3(.75, .95, 1.) * pow(max(dot(reflect(-L, normalize(N + ripple * .10)), V), 0.), 46.) * mix(.34, .12, smoothstep(.03, .10, wide));
        vec3 col = mix(fog * mix(1., .62, smoothstep(0., .5, open)), ground, open);

        float east = lon - uGrid;
        float lines = max(1. - smoothstep(0., wide * 1.2, abs(fract(lat / 15. - .5) - .5) * 15.),
          abs(lat) < 75.1 ? 1. - smoothstep(0., wide * 1.2, abs(fract(east / 15. - .5) - .5) * 15. * c) : 0.);
        col = mix(col, vec3(.8, .95, 1.), lines * .12 * (1. - .6 * uReveal));
        float home = abs(mod(east + 180., 360.) - 180.) * c;
        col = mix(col, vec3(1., .72, .30), (1. - smoothstep(0., max(min(fwidth(home), .4), .001) * 1.8, home)) * .55 * uHome);
        if (uAir.w > 0.) {  // northern lights: slow curtains around the pole
          float ring = lat - 58. - 9. * (noise(q * 3. + t * 3.) - .5), fold = puff(vec3(q.xz * 7. + stir.xy * 3., t * 9.), 4);
          float curtain = smoothstep(-16., 2., ring) * (1. - smoothstep(6., 22., ring)) * pow(smoothstep(.30, .68, fold), 2.);
          col += mix(vec3(.05, .62, .34), vec3(.30, .16, .62), smoothstep(4., 18., ring)) * curtain * .75 * uAir.w * (1. - uReveal);
        }
        // how far east or west the ship could really be: a gold smudge around the place the crew believes in
        vec2 off = vec2((abs(mod(lon - uDoubt.y + 180., 360.) - 180.)) / max(uDoubt.z, .01), (lat - uDoubt.x) / .6);
        float doubt = length(off), thin = max(fwidth(doubt), .001);
        col = mix(col, vec3(1., .74, .30), (.26 * (1. - smoothstep(.2, 1., doubt)) + .75 * (1. - smoothstep(thin * .6, thin * 1.6, abs(doubt - 1.)))) * uDoubt.w);
        col += mix(rim, vec3(.16, .42, .58), uReveal) * pow(1. - facing, 3.) * .6 * light * (1. - .6 * uReveal);
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** A thin glow around the ball, and stars behind it. Returns a function that turns the planet toward another look, by a share k. */
export function sky(scene, look) {
  scene.background = new THREE.Color('#05080d');
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.075, 96, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { glow: look.glow, sun: look.sun },
    vertexShader: 'varying vec3 n; varying vec3 eye; void main() { n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }',
    fragmentShader: `varying vec3 n; varying vec3 eye; uniform vec3 glow, sun;
      void main() {
        float d = max(-dot(normalize(n), normalize(eye)), 0.), lit = .35 + .65 * smoothstep(-.6, .7, dot(normalize(n), normalize(sun)));
        gl_FragColor = vec4(glow * pow(d / .37, 2.6) * .55 * lit, 1.);
      }`,
  }));
  scene.add(glow);
  const spots = new Float32Array(3600), shade = new Float32Array(3600);
  for (let k = 0; k < spots.length; k += 3) {
    const y = Math.random() * 2 - 1, a = Math.random() * 2 * Math.PI, r = Math.sqrt(1 - y * y), b = 0.25 + 0.75 * Math.random() ** 4;
    spots.set([14 * r * Math.cos(a), 14 * y, 14 * r * Math.sin(a)], k);
    shade.set([b * 0.9, b * 0.95, b], k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  const to = new THREE.Vector3(), air = new THREE.Vector4();
  return (want, k) => {
    for (const name of TINTS) look[name].value.lerp(to.fromArray(want[name]), k);
    look.uAir.value.lerp(air.fromArray(AIR.map((name) => want[name])), k);
  };
}
