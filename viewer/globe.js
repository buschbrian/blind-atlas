// The globe that both pages share: the ball, the ink that knows where it is and where it was thought to be, and the labels.

import * as THREE from './three/three.module.js';
import { OrbitControls } from './three/OrbitControls.js';

export const DAY = 24;
export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
export const rad = Math.PI / 180;
export const at = (lat, lon, r = 1, out = new THREE.Vector3()) => out.set(
  r * Math.cos(lat * rad) * Math.cos(lon * rad), r * Math.sin(lat * rad), -r * Math.cos(lat * rad) * Math.sin(lon * rad));

/** What a chart room's rulings add to a voyage's reckoned east at some hour. */
export function correction(voyage, hour) {
  const out = [0, 0, 0], shifted = (voyage.shifts ?? []).reduce((sum, [h, deg]) => sum + (h < hour ? deg : 0), 0);
  voyage.corrections.forEach((c, k) => {
    if (!c) return;
    const t = Math.min(hour / DAY, c.length - 1), i = Math.min(Math.floor(t), c.length - 2);
    out[k] = c[i] + (c[i + 1] - c[i]) * (t - i) - shifted;
  });
  return out;
}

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

/** primes: up to four {lon, ink}, the meridians that are drawn. place(small) gives {fov, x, y}, where the ball sits.
    surface(shared, truthMap): a material to use in place of the paper globe. */
export function createGlobe({ primes = [], place, surface }) {
  let renderer, dirty = true;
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
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enablePan: false, enableDamping: true, minDistance: 1.5, maxDistance: 7, rotateSpeed: 0.5 });
  controls.addEventListener('change', () => { dirty = true; });

  // eased values the shaders read
  const eased = { round: 0, charted: 1, truth: 0, reveal: 0 };
  const shared = {
    uRound: { value: 0 }, uCharted: { value: 1 }, uTruth: { value: 0 }, uReveal: { value: 0 }, uTime: { value: 0 },
    uSize: { value: new THREE.Vector2(1, 1) },
  };
  const truthMap = new THREE.TextureLoader().load('data/truth.webp', () => { dirty = true; });
  truthMap.colorSpace = THREE.SRGBColorSpace;
  truthMap.wrapS = THREE.RepeatWrapping;
  truthMap.anisotropy = 8;
  const paper = () => new THREE.ShaderMaterial({
    uniforms: {
      ...shared, map: { value: truthMap },
      uPrime: { value: new THREE.Vector4(...[0, 1, 2, 3].map((k) => primes[k]?.lon ?? 0)) },
      uRooms: { value: new THREE.Vector4() }, uGrid: { value: 0 },
      uPrimeInk: { value: [0, 1, 2, 3].map((k) => new THREE.Color(primes[k]?.ink ?? '#000')) },
    },
    vertexShader: `varying vec3 p; varying vec3 n; varying vec3 eye;
      void main() { p = position; n = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(position, 1.); eye = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform sampler2D map; uniform float uReveal; uniform float uGrid; uniform vec4 uPrime, uRooms; uniform vec3 uPrimeInk[4];
      varying vec3 p; varying vec3 n; varying vec3 eye;
      float rule(float deg, float gap, float scale) { float d = abs(fract(deg / gap - .5) - .5) * gap * scale; return 1. - smoothstep(.0, fwidth(d) * 1.3, d); }
      float meridian(float lon, float at, float c, float wide) { float d = abs(mod(lon - at + 180., 360.) - 180.) * c; return 1. - smoothstep(.0, min(.22, wide * 1.6), d); }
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
          abs(lat) < 75.1 ? 1. - smoothstep(0., wide * 1.3, abs(fract((lon - uGrid) / 15. - .5) - .5) * 15. * c) : 0.);
        blank = mix(blank, vec3(.55, .62, .65), g * .55);
        for (int k = 0; k < 4; k++) blank = mix(blank, uPrimeInk[k], meridian(lon, uPrime[k], c, wide) * .7 * uRooms[k]);
        float facing = max(dot(normalize(n), normalize(eye)), 0.);
        vec3 col = mix(blank * (.42 + .58 * pow(facing, .55)), real * (.45 + .75 * pow(facing, .5)), uReveal);
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 100), surface ? surface(shared, truthMap) : paper());
  scene.add(globe);

  const inks = [];
  function ink(voyage, points, pairs, { color, group, width, lift, alpha, trail = 0 }) {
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
      uniforms: { ...shared, uColor: { value: new THREE.Color(color) }, uWidth: { value: width }, uLift: { value: lift },
        uAlpha: { value: alpha }, uTrail: { value: trail }, uShown: { value: 1 } },
      vertexShader: inkVertex, fragmentShader: inkFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.userData.group = group;
    inks.push(m);
    scene.add(m);
    return m;
  }
  function erase(m) {
    inks.splice(inks.indexOf(m), 1);
    scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
    dirty = true;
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

  const v3 = new THREE.Vector3(), view = new THREE.Vector3();
  /** clear: [x, y, radius], a circle that labels are pushed out of. covers: boxes on the screen that labels keep out from under. */
  function placeLabels(width, height, clear, covers = []) {
    const taken = covers.map((b) => [b.left, b.top, b.right, b.bottom]);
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
          let x = Math.round((v3.x + 1) / 2 * width), y = Math.round((1 - v3.y) / 2 * height), west = false;
          const [u, v] = clear ? [x - clear[0], y - clear[1]] : [0, 0], away = Math.hypot(u, v);
          if (clear && away < clear[2]) {
            const push = clear[2] / Math.max(away, 1);
            x = Math.round(clear[0] + u * push); y = Math.round(clear[1] + v * push); west = u < 0;
          }
          l.node.style.visibility = 'visible';
          l.w ||= l.node.offsetWidth;
          const edge = Math.min(cx + Math.sqrt(Math.max(disc ** 2 - (y - cy) ** 2, 0)) - 6, width - 8);
          const left = west || x + 9 + l.w > edge ? x - 9 - l.w : x + 9;
          const box = [left, y - 10, left + l.w, y + 9];
          show = x > 0 && x < width && y > 0 && y < height && !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
          if (show) { taken.push(box); l.node.style.transform = `translate(${box[0]}px, ${box[1]}px)`; }
        }
      }
      l.node.style.visibility = show ? 'visible' : 'hidden';
    }
  }

  /** Where on the ball a screen point lies, or null. */
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  function hit(x, y) {
    mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2);
    ray.setFromCamera(mouse, camera);
    return ray.intersectObject(globe)[0]?.point ?? null;
  }
  /** Where a place on the ball lies on the screen, as [x, y, whether it faces us]. */
  function project(lat, lon) {
    at(lat, lon, 1.002, v3);
    const front = v3.dot(camera.position) > 1;
    v3.project(camera);
    return [(v3.x + 1) / 2 * innerWidth, (1 - v3.y) / 2 * innerHeight, front];
  }

  let down = null;
  function onClick(act) {
    renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) act(e.clientX, e.clientY);
    });
  }

  function size() {
    const { fov, x, y } = place(innerWidth <= 760);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = fov;
    camera.setViewOffset(innerWidth, innerHeight, x, y, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
    shared.uSize.value.set(innerWidth, innerHeight);
    dirty = true;
  }
  addEventListener('resize', size);
  size();

  /** Move the eased values toward want, then draw if anything changed. shown maps an ink group to its opacity. */
  function draw(dt, { want, time, shown, rooms, still, live, clear, covers }) {
    for (const k of Object.keys(want)) {
      const gap = want[k] - eased[k];
      if (Math.abs(gap) > 0.0005) {
        eased[k] = still ? want[k] : eased[k] + gap * (1 - Math.exp(-dt * 3.2));
        dirty = true;
      } else eased[k] = want[k];
    }
    controls.update();
    if (!dirty && !live) return;
    dirty = false;
    shared.uRound.value = eased.round;
    shared.uCharted.value = eased.charted;
    shared.uTruth.value = eased.truth;
    shared.uReveal.value = eased.reveal;
    shared.uTime.value = time;
    if (rooms) globe.material.uniforms.uRooms.value.fromArray(rooms());
    for (const m of inks) m.material.uniforms.uShown.value = shown(m.userData.group);
    renderer.render(scene, camera);
    placeLabels(innerWidth, innerHeight, clear, covers);
  }

  return { scene, camera, controls, eased, globe, project, ink, erase, believed, label, hit, onClick, draw, touch: () => { dirty = true; } };
}
