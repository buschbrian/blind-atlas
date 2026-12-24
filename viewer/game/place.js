// What it is like to stand at one spot on Mars today: the ground, the air and the sky. docs/design.md has the sources.

import { planet, pressure, warmth } from './climate.js';
import { bearing, KM_PER_DEG, kmBetween, mod, R_KM } from './world.js';

const rad = Math.PI / 180, TILT = 25.19, SOL_H = 24.66, SHORE_KM = -3.792, EARTH_KM = 6371;
export const PHOBOS = { km: 22.2, orbit: 9376, tilt: 1.08, limit: 70.4 };
/** How wide things look in the sky, in degrees. */
export const WIDTHS = { moon: 0.52, sun: 0.53, marsSun: 0.35 };
const today = planet([]);
export const POLAR = 80;  // closer to a pole than this, east and west mean little

/** Height in km above the zero of the elevation map. */
export const height = (world, lat, lon) => world.height(lat, lon) / 1000 + SHORE_KM;

/** Where pure water boils, in °C, or null where the air is too thin for liquid water at any warmth. */
export function boils(mbar) {
  if (mbar <= 6.12) return null;
  const x = Math.log(mbar / 6.1094);
  return 243.04 * x / (17.625 - x);
}

/** The Sun at noon and the hours of daylight on the longest and shortest days. */
export function sun(lat) {
  const day = (tilt) => {
    const x = -Math.tan(lat * rad) * Math.tan(tilt * rad);
    return { noon: 90 - Math.abs(lat - tilt), hours: SOL_H * (x <= -1 ? 1 : x >= 1 ? 0 : Math.acos(x) / Math.PI) };
  };
  const long = day(lat < 0 ? -TILT : TILT), short = day(lat < 0 ? TILT : -TILT);
  return { long, short };
}

/** Phobos when it stands highest: degrees above the horizon and how wide it looks, or null where it never rises. */
export function phobos(lat) {
  if (Math.abs(lat) > PHOBOS.limit) return null;
  const a = Math.max(Math.abs(lat) - PHOBOS.tilt, 0) * rad, away = Math.hypot(PHOBOS.orbit - R_KM * Math.cos(a), R_KM * Math.sin(a));
  const up = Math.asin((PHOBOS.orbit * Math.cos(a) - R_KM) / away) / rad;
  return { up: Math.max(up, 0), wide: PHOBOS.km / away / rad };
}

export function stand(world, lat, lon) {
  const km = height(world, lat, lon), mbar = pressure(km - SHORE_KM, today);
  return { km, mbar, boils: boils(mbar), celsius: warmth(lat, today) - 273.15, sun: sun(lat), phobos: phobos(lat) };
}

const ROUND = ['Crater', 'Mons', 'Tholus', 'Patera'], WIDE = ['Planitia', 'Planum', 'Terra', 'Vastitas'];
/** The named place for a spot: the smallest round one that holds it, or else the smallest box around it, or else the closest place.
    The list gives round places a width, and long ones like canyons only a length, so a spot in the box around one of those
    counts as near it and not in it.
    places: [name, lat, lon, km, type, origin, south, north, west, degrees wide]. */
export function nearest(places, lat, lon) {
  let holds = null, close = null;
  const size = (p, round) => (round ? p[3] : 1e6 + (p[7] - p[6]) * p[9] * Math.cos((p[6] + p[7]) / 2 * rad) * KM_PER_DEG ** 2);  // round ones first, then by the area of the box
  for (const p of places) {
    const km = kmBetween(lat, lon, p[1], p[2]), round = ROUND.includes(p[4]);
    const boxed = lat >= p[6] && lat <= p[7] && mod(lon - p[8], 360) <= p[9];
    const out = round ? Math.max(km - p[3] / 2, 0) : boxed ? 0 : kmBetween(lat, lon, Math.min(Math.max(lat, p[6]), p[7]), clampEast(lon, p[8], p[9]));
    if (!out && (!holds || size(p, round) < holds.size)) holds = { place: p, km: 0, inside: round || WIDE.includes(p[4]), size: size(p, round) };
    if (!close || out < close.km) close = { place: p, km: out, inside: false };
  }
  return holds ?? close;
}
function clampEast(lon, west, wide) {
  const past = mod(lon - west, 360);
  return past <= wide ? lon : past - wide < 360 - past ? west + wide : west;
}

/** The spot some way off along a great circle. */
export function travel(lat, lon, heading, km, radius = R_KM) {
  const d = km / radius, a = lat * rad, h = heading * rad;
  const s = Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(h);
  return [Math.asin(Math.min(Math.max(s, -1), 1)) / rad, mod(lon + Math.atan2(Math.sin(h) * Math.sin(d), Math.cos(a) * Math.cos(d) - Math.sin(a) * Math.sin(d) * Math.cos(h)) / rad, 360)];
}

/** Heights along a cut through a spot, from west to east along its parallel. Near a pole, where parallels are small rings, it runs straight. */
export function slice(world, lat, lon, wide = 600) {
  if (Math.abs(lat) > POLAR) return Array.from({ length: 121 }, (_, k) => ({ x: k / 120 * wide, km: height(world, ...travel(lat, lon, k < 60 ? 270 : 90, Math.abs(k / 120 - 0.5) * wide)) }));
  const round = 2 * Math.PI * R_KM * Math.cos(lat * rad), span = wide, n = Math.min(2 * Math.round(span / round * world.cols / 2), 240);  // one point to a cell
  return Array.from({ length: n + 1 }, (_, k) => ({ x: k / n * span, km: height(world, lat, mod(lon + (k / n - 0.5) * span / round * 360, 360)) }));
}

/** Lay an outline from Earth on Mars at its true size. outline: [longitude, latitude] pairs. */
export function lay(outline, lat, lon) {
  const ring = outline.slice(0, -1), sum = ring.reduce(([x, y], p) => [x + p[0], y + p[1]], [0, 0]), middle = [sum[1] / ring.length, sum[0] / ring.length], out = [];
  for (let k = 1; k < outline.length; k++) {
    const [a, b] = [outline[k - 1], outline[k]], steps = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])), 1);
    for (let s = 0; s < steps; s++) {
      const x = a[0] + (b[0] - a[0]) * s / steps, y = a[1] + (b[1] - a[1]) * s / steps;
      out.push(travel(lat, lon, bearing(...middle, y, x), kmBetween(...middle, y, x) * EARTH_KM / R_KM));
    }
  }
  return [...out, out[0]];
}
