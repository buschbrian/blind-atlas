// The planet in Bring It Back: the real Mars, with as much air, warmth and water as the player has given it. The climate is the
// one in climate.js, worked out again at every pixel.

import * as THREE from '../three/three.module.js';
import { BOIL_MBAR, EQUATOR_K, MEAN_K, OPEN_K, planet, POLE_DROP, POLE_K, SCALE, ZERO_KM } from './climate.js';

/** Heights in km above the shoreline, south row first. */
function heights({ z, rows, cols, stepM }) {
  const low = z.reduce((a, b) => Math.min(a, b)), high = z.reduce((a, b) => Math.max(a, b)), data = new Uint16Array(rows * cols);
  const km = Uint16Array.from({ length: high - low + 1 }, (_, k) => THREE.DataUtils.toHalfFloat((k + low) * stepM / 1000));
  for (let r = 0; r < rows; r++) for (let c = 0, from = r * cols, to = (rows - 1 - r) * cols; c < cols; c++) data[to + c] = km[z[from + c] - low];
  const t = new THREE.DataTexture(data, cols, rows, THREE.RedFormat, THREE.HalfFloatType);
  return Object.assign(t, { wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
}

export function living(world) {
  const start = planet([]);
  return (shared, truthMap) => new THREE.ShaderMaterial({
    uniforms: { map: { value: truthMap }, uGround: { value: heights(world) }, uClock: { value: 0 }, uDrop: { value: 9 }, uAir: { value: start.air },
      uWarm: { value: start.warm }, uWater: { value: 0 }, uDark: { value: .22 }, uView: { value: new THREE.Vector2() }, glow: { value: new THREE.Vector3(.40, .24, .14) }, sun: { value: new THREE.Vector3(-.5, .55, .7) } },
    vertexShader: `varying vec3 p; varying vec3 n; varying vec3 eye;
      void main() { p = position; n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform sampler2D map, uGround; uniform float uClock, uDrop, uAir, uWarm, uWater, uDark; uniform vec2 uView; uniform vec3 glow, sun;
      varying vec3 p; varying vec3 n; varying vec3 eye;
      float hash(vec3 x) { x = fract(x * .3183099 + .1) * 17.; return fract(x.x * x.y * x.z * (x.x + x.y + x.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float puff(vec3 x, int octaves) { float s = 0., a = .5; for (int i = 0; i < octaves; i++) { s += a * noise(x); x = x * 2.03 + vec3(1.7, 9.2, 5.1); a *= .5; } return s; }
      vec3 ramp(vec3 a, vec3 b, vec3 c, vec3 d, float t) { return t < .33 ? mix(a, b, t / .33) : t < .66 ? mix(b, c, (t - .33) / .33) : mix(c, d, min((t - .66) / .34, 1.)); }
      void main() {
        vec3 q = normalize(p), N = normalize(n), V = normalize(eye), L = normalize(sun);
        float lat = degrees(asin(clamp(q.y, -1., 1.))), lon = degrees(atan(-q.z, q.x)), c = sqrt(max(1. - q.y * q.y, 0.));
        float facing = max(dot(N, V), 0.), light = uDark + 1.05 * max(dot(N, L), 0.), wide = max(fwidth(lat), .001);
        vec2 uv = vec2(lon / 360., lat / 180. + .5), dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
        vec3 real = textureGrad(map, uv, dx, dy).rgb;
        float km = textureGrad(uGround, uv, vec2(0.), vec2(0.)).r, tone = sqrt(dot(real, vec3(.3, .5, .2))), rough = puff(q * 40., 4) - .47;

        // the climate, as in climate.js
        float kelvin = ${EQUATOR_K}. - ${POLE_DROP}. * q.y * q.y + uWarm, mbar = uAir * exp((${ZERO_KM} - km) / (${SCALE} * (${MEAN_K}. + uWarm) / 3710.));

        // the sea floor, and what stands on it
        float blue = smoothstep(-.02, .05, real.b - real.r), stands = -km - uDrop, wet = blue * smoothstep(-.012, .012, stands);
        vec3 land = mix(real, mix(vec3(.10, .028, .014), vec3(.50, .20, .10), smoothstep(.10, .75, tone)), blue);
        float frost = 1. - smoothstep(179., 184., kelvin - uWarm * .7 + rough * 9.);  // the caps, much as they are today, gone after 30 degrees
        land = mix(land, vec3(.78, .80, .82) * (.55 + .6 * tone), frost * .9);
        vec3 water = real + vec3(.03, .16, .17) * (1. - smoothstep(0., .5, stands)) * min(uDrop * 4., 1.);
        float ice = 1. - smoothstep(${OPEN_K}. - .8, ${OPEN_K}. + .8, kelvin + rough * 3.), crack = 1. - smoothstep(.0, .035, abs(puff(q * 26., 4) - .47));
        water = mix(water, vec3(.44, .54, .60) * (.80 + .35 * tone) - crack * vec3(.22, .16, .12), ice);

        // open ground: no sealed suit, and no colder than the South Pole
        float open = smoothstep(-.6, .6, mbar - ${BOIL_MBAR}.) * smoothstep(-.4, .4, kelvin - ${POLE_K}.) * (1. - wet);
        land = mix(land, vec3(.10, .34, .13) * (.45 + 1.5 * tone), open * .72);
        float edge = 1. - smoothstep(0., max(fwidth(mbar), .001) * 1.4, abs(mbar - ${BOIL_MBAR}.));
        land = mix(land, vec3(.75, 1., .62), edge * smoothstep(-.4, .4, kelvin - ${POLE_K}.) * .55 * (1. - smoothstep(.02, .12, wide)));
        vec3 ground = mix(land, water, wet) * light * 1.25;
        ground += wet * (1. - ice) * vec3(.75, .95, 1.) * pow(max(dot(reflect(-L, N), V), 0.), 46.) * .14;

        // the two charts
        float relief = .62 + .75 * tone;
        vec3 airs = ramp(vec3(.045, .02, .06), vec3(.26, .07, .16), vec3(.75, .33, .16), vec3(1., .88, .60), clamp(log(max(mbar, 1.) / 2.) / log(95.), 0., 1.));
        airs = mix(airs, vec3(.75, 1., .62), edge * .9);
        vec3 warms = ramp(vec3(.03, .05, .20), vec3(.13, .30, .52), vec3(.70, .62, .48), vec3(.85, .25, .08), clamp((kelvin - 175.) / 125., 0., 1.));
        float line = max(fwidth(kelvin), .001) * 1.4;  // flat at the equator, where a width of nothing is undefined
        warms = mix(warms, vec3(1.), max(1. - smoothstep(0., line, abs(kelvin - ${OPEN_K}.)), 1. - smoothstep(0., line, abs(kelvin - ${POLE_K}.))) * .8);
        ground = mix(ground, airs * relief * (.55 + .5 * light), uView.x);
        ground = mix(ground, warms * relief * (.55 + .5 * light), uView.y);

        // more water and warmth make more cloud
        float sky = uWater * smoothstep(20., 70., uWarm) * (1. - max(uView.x, uView.y)), t = uClock * .010;
        float cloud = smoothstep(.50, .74, puff(q * vec3(3., 6., 3.) + puff(q * 2.4 + t, 3) * 1.8 + vec3(t, 0., -t), 5)) * sky * .62;
        ground = mix(ground, vec3(.86, .88, .90) * light, cloud);

        float lines = max(1. - smoothstep(0., wide * 1.2, abs(fract(lat / 15. - .5) - .5) * 15.),
          abs(lat) < 75.1 ? 1. - smoothstep(0., wide * 1.2, abs(fract(lon / 15. - .5) - .5) * 15. * c) : 0.);
        vec3 col = mix(ground, vec3(.8, .95, 1.), lines * .05);
        col += glow * 1.1 * pow(1. - facing, 3.) * light;
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
}
