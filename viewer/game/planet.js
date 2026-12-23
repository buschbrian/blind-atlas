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

export function surface(seen) {
  return (shared, truthMap) => new THREE.ShaderMaterial({
    uniforms: { ...shared, map: { value: truthMap }, uSeen: { value: seen.texture }, uClock: { value: 0 }, uGrid: { value: 0 },
      uHome: { value: 0 } },
    vertexShader: `varying vec3 p; varying vec3 n; varying vec3 eye;
      void main() { p = position; n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform sampler2D map, uSeen; uniform float uReveal, uGrid, uTime, uClock, uHome;
      varying vec3 p; varying vec3 n; varying vec3 eye;
      float hash(vec3 x) { x = fract(x * .3183099 + .1) * 17.; return fract(x.x * x.y * x.z * (x.x + x.y + x.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float cloud(vec3 x, int octaves) { float s = 0., a = .5; for (int i = 0; i < octaves; i++) { s += a * noise(x); x = x * 2.03 + vec3(1.7, 9.2, 5.1); a *= .5; } return s; }
      void main() {
        vec3 q = normalize(p), N = normalize(n), V = normalize(eye), L = normalize(vec3(-.5, .55, .7));
        float lat = degrees(asin(clamp(q.y, -1., 1.))), lon = degrees(atan(-q.z, q.x)), c = sqrt(max(1. - q.y * q.y, 0.));
        float facing = max(dot(N, V), 0.), light = .22 + 1.05 * max(dot(N, L), 0.), t = uClock * .012;

        // fog, stirred
        vec3 stir = vec3(cloud(q * 2.1 + t, 3), cloud(q * 2.1 + vec3(5.2, 1.3, 2.8) - t, 3), noise(q * 2.4 + 8.1));
        float thick = cloud(q * 3.4 + stir * 2.2 + vec3(t, 0., -t), 5);
        vec3 fog = mix(vec3(.075, .15, .20), vec3(.70, .79, .82), smoothstep(.30, .72, thick));
        fog = mix(vec3(.012, .055, .085), fog, smoothstep(.20, .46, thick)) * light;

        float wide = max(fwidth(lat), .001);
        // what the crew has seen, where the crew believes it lies
        vec4 s = texture2D(uSeen, vec2(lon / 360., lat / 180. + .5));
        float open = s.a * smoothstep(0., 7., uTime - s.b);
        float torn = (cloud(q * 15. + t * 3., 5) - .46) * 3.4 * smoothstep(0., .06, open) * (1. - open);
        open = max(smoothstep(.14, .80, open + torn), uReveal);
        vec2 uv = vec2(lon / 360., lat / 180. + .5), dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
        vec2 spot = uv - vec2(s.r / 360., s.g / 180.) * (1. - uReveal);
        vec3 real = textureGrad(map, spot, dx, dy).rgb, soft = real * 2.;
        // the picture is coarser than the screen: average around the spot and roughen the edge, so the shore is not made of squares
        vec2 near = vec2(.10 / 360. / max(c, .05), .10 / 180.);
        for (int k = 0; k < 6; k++) { float a = float(k) * 1.0472 + .3; soft += textureGrad(map, spot + near * vec2(cos(a), sin(a)), dx, dy).rgb; }
        soft /= 8.;
        float rough = cloud(q * 520., 3) - .44, wet = (soft.b - soft.r) / (soft.b + soft.r + .02);
        float sea = smoothstep(-.10, .10, wet + rough * .5), tone = sqrt(dot(soft, vec3(.3, .5, .2)));
        float relief = clamp(pow(dot(real, vec3(.3, .5, .2)) / max(dot(soft, vec3(.3, .5, .2)), .002), 1.6), .35, 2.4);
        float grain = .70 + .66 * cloud(q * 300., 4);
        vec3 land = mix(vec3(.030, .014, .040), vec3(.150, .062, .115), smoothstep(.08, .34, tone));
        land = mix(land, vec3(.62, .43, .36), smoothstep(.30, .85, tone)) * grain * relief;
        vec3 water = mix(vec3(.002, .022, .045), vec3(.010, .17, .20), smoothstep(.16, .62, tone));
        water += vec3(.05, .20, .18) * (1. - smoothstep(.0, .75, abs(wet))) * .5;
        vec3 ground = mix(mix(land, water, sea), real, uReveal) * light * 1.25;
        vec3 rq = vec3(q.x * .8 - q.z * .6, q.y, q.x * .6 + q.z * .8) + q.yzx * .35;  // turned, so the noise shows no grid
        vec3 ripple = vec3(cloud(rq * 150. + uClock * .35, 4), cloud(rq.zxy * 150. + 7. - uClock * .3, 4), cloud(rq.yzx * 130. + 13., 4)) - .46;
        ripple *= 1. - smoothstep(.03, .10, wide);  // from far away the ripples are smaller than a pixel
        ground += sea * vec3(.75, .95, 1.) * pow(max(dot(reflect(-L, normalize(N + ripple * .10)), V), 0.), 46.) * mix(.34, .12, smoothstep(.03, .10, wide));
        vec3 col = mix(fog * mix(1., .62, smoothstep(0., .5, open)), ground, open);

        float east = lon - uGrid;
        float lines = max(1. - smoothstep(0., wide * 1.2, abs(fract(lat / 15. - .5) - .5) * 15.),
          abs(lat) < 75.1 ? 1. - smoothstep(0., wide * 1.2, abs(fract(east / 15. - .5) - .5) * 15. * c) : 0.);
        col = mix(col, vec3(.8, .95, 1.), lines * .12 * (1. - .6 * uReveal));
        float home = abs(mod(east + 180., 360.) - 180.) * c;
        col = mix(col, vec3(1., .72, .30), (1. - smoothstep(0., max(min(fwidth(home), .4), .001) * 1.8, home)) * .55 * uHome);
        col += vec3(.16, .42, .58) * pow(1. - facing, 3.) * .6 * light * (1. - .6 * uReveal);
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** A thin glow around the ball, and stars behind it. */
export function sky(scene) {
  scene.background = new THREE.Color('#05080d');
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.075, 96, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 n; varying vec3 eye; void main() { n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }',
    fragmentShader: `varying vec3 n; varying vec3 eye;
      void main() {
        float d = max(-dot(normalize(n), normalize(eye)), 0.), lit = .35 + .65 * smoothstep(-.6, .7, dot(normalize(n), normalize(vec3(-.5, .55, .7))));
        gl_FragColor = vec4(vec3(.22, .55, .75) * pow(d / .37, 2.6) * .55 * lit, 1.);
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
}
