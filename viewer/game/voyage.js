// One ship, as in sim/voyage.py, and the clerk's correction from a moon table, as in sim/chartroom.py.

import { ahead, findEdge } from './pilot.js';
import { bearing, KM_PER_DEG, kmBetween, mod, R_KM, round, step, wrap } from './world.js';

export const DAY = 24;
export const ORDERS = 12;
const SURVEY_KM = 45, OFFING_KM = 30, SAFE_KM = 20, RESIGHT_H = 5 * DAY;
const HOME = 'our own harbour, no doubt of it';
const ROSE = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const rad = Math.PI / 180;
export const rose = (deg) => ROSE[Math.trunc(mod(deg, 360) / 22.5 + 0.5) % 16];

/** Repeatable luck: the same seed gives the same clouds, bad log and bent compass. */
export function luck(seed) {
  let a = seed >>> 0;
  const random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { random, normal: (mean, sd) => mean + sd * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()) };
}

/** A place to set out from, off some stretch of the long coast: open water near, and no harbour in reach. */
export function landfall(world, seed) {
  const dice = luck(seed ^ 0x2545f491), count = new Map();
  for (const line of world.coastLine) count.set(line, (count.get(line) ?? 0) + 1);
  const long = [...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const clear = (lat, lon, heading) => {
    for (let km = 0; km < 240; km += 12) { [lat, lon] = step(lat, lon, heading, 12); if (!world.isSea(lat, lon)) return false; }
    return true;
  };
  for (;;) {
    const i = Math.floor(dice.random() * world.coastLat.length), side = dice.random() < 0.5 ? 90 : -90;
    if (world.coastLine[i] !== long || world.coastLat[i] > 62) continue;  // farther north the swift moon barely rises
    const [lat, lon] = step(world.coastLat[i], world.coastLon[i], world.coastTrend[i] + side, OFFING_KM), [km] = world.nearestCoast(lat, lon);
    if (!world.isSea(lat, lon) || km < 24 || km > 36) continue;
    if (Object.values(world.ports).some(([a, b]) => kmBetween(lat, lon, a, b) < 400)) continue;
    if ([0, 45, 90, 135, 180, 225, 270, 315].filter((h) => clear(lat, lon, h)).length >= 2) return [lat, lon];
  }
}

export class Voyage {
  constructor(world, port, letter, rng) {
    Object.assign(this, { world, port, letter, rng, east: 0, trueEast: 0, shift: 0, hour: 0, latError: 0, moon: null, lastMoon: null, edge: null });
    [this.lat, this.lon] = world.ports[port];
    [this.portLat, this.portLon] = world.ports[port];
    Object.assign(this, { sightings: [], shifts: [], track: [], seen: [], seenAt: new Map(), harbourAt: {} });
    this.logBias = 1 + rng.normal(0, 0.04);
    this.compassBias = rng.normal(0, 1.5);
    this.record();
  }

  get starLat() { return this.lat + this.latError; }
  get lonError() { return wrap(this.portLon + this.east - this.lon); }
  nearest() { return this.world.nearestCoast(this.lat, this.lon); }

  /** Sail one hour. Returns false, without moving, if land is too close ahead. */
  advance(heading) {
    const w = this.world, speed = w.boatSpeed(this.lat, heading), [ce, cn] = w.current(this.lat, this.lon);
    const h = (heading + this.compassBias) * rad, ve = speed * Math.sin(h) + ce, vn = speed * Math.cos(h) + cn;
    const [lat, lon] = step(this.lat, this.lon, Math.atan2(ve, vn) / rad, Math.hypot(ve, vn));
    const there = w.nearestCoast(lat, lon)[0];
    if (!w.isSea(lat, lon) || (there < SAFE_KM && there < this.nearest()[0]) || lat > 88) return false;
    this.east += speed * this.logBias * Math.sin(heading * rad) / (KM_PER_DEG * Math.cos(this.starLat * rad));
    this.trueEast += wrap(lon - this.lon);
    this.lat = lat;
    this.lon = lon;
    this.hour += 1;
    this.watchMoon();
    this.latError = 0.97 * this.latError + this.rng.normal(0, 0.05);
    this.record();
    return true;
  }

  record() {
    this.track.push([this.hour, this.lat, this.lon, this.latError, this.lonError]);
    for (const i of this.world.coastWithin(this.lat, this.lon, SURVEY_KM)) {
      if (this.hour - (this.seenAt.get(i) ?? -1e6) >= RESIGHT_H) this.seen.push([i, this.hour, this.latError, this.lonError]);
      this.seenAt.set(i, this.hour);
    }
  }

  /** Note the ship's clock when the swift moon crosses overhead, unless cloud or the horizon hides it. */
  watchMoon() {
    const at = this.world.moonCrossing(this.hour - 1, this.hour, this.trueEast);
    if (at === null) return;
    this.moon = null;
    if (Math.abs(this.lat) < this.world.moon.max_lat && this.rng.random() < 0.8) {
      const minutes = Math.round(at * 60 + this.trueEast * 4 + this.rng.normal(0, 2)), m = mod(minutes, 1440);
      const two = (n) => String(n).padStart(2, '0');
      this.moon = { clock: `day ${Math.floor(minutes / 1440)} ${two(Math.floor(m / 60))}h${two(m % 60)}`, minutes, hour: this.hour,
        ship_east: round(this.east, 2), shift: this.shift };
      this.lastMoon = this.moon;  // the last clear look at it, whatever the clouds do later
    }
  }

  harbour() {
    for (const [name, [lat, lon]] of Object.entries(this.world.ports)) {
      if (this.hour - (this.harbourAt[name] ?? 0) >= RESIGHT_H && kmBetween(this.lat, this.lon, lat, lon) < SURVEY_KM) {
        this.harbourAt[name] = this.hour;
        return name === this.port ? HOME : 'a harbour town under strange flags';
      }
    }
    return null;
  }

  /** Write the nearest land into the log, if any is in view. */
  sight(note) {
    const [km, i] = this.nearest(), w = this.world, noise = this.rng;
    if (km > SURVEY_KM + 15) return;
    const toward = bearing(this.lat, this.lon, w.coastLat[i], w.coastLon[i]), [tall, tallAt] = this.highGround();
    const moon = this.moon && this.hour - this.moon.hour < 12 ? this.moon : null;
    this.sightings.push({
      id: `${this.letter}1-${String(this.sightings.length + 1).padStart(2, '0')}`,
      day: round(this.hour / DAY, 1), hour: this.hour, shift: this.shift, ship_east: round(this.east, 1),
      coast_lat: round(w.coastLat[i] + this.latError, 1),
      coast_east: round(wrap(w.coastLon[i] - this.portLon) + this.lonError, 1),
      from_ship: `${Math.round(km * w.told * noise.normal(1, 0.1))} km ${rose(toward)}`,
      coast_runs: `${rose(w.coastTrend[i])}-${rose(w.coastTrend[i] + 180)}`,
      high_ground: tall ? `about ${tall} m to the ${rose(tallAt)}` : 'none, low shore',
      depth_m: Math.max(Math.round(-w.height(this.lat, this.lon) * w.told * noise.normal(1, 0.04) / 10) * 10, 10),
      moon_highest: moon?.clock ?? null, moon, note: note ?? null, vertex: i, lat_err: this.latError, lon_err: this.lonError,
    });
  }

  /** Highest land above the horizon, as [rounded meters, bearing], or [0, 0]. */
  highGround() {
    let best = 0, at = 0;
    for (let b = 0; b < 360; b += 10) {
      let top = -Infinity, height = 0;
      for (let km = 20; km <= 400; km += 12) {
        const lat = this.lat + km * Math.cos(b * rad) / KM_PER_DEG;
        const lon = this.lon + km * Math.sin(b * rad) / (KM_PER_DEG * Math.cos(Math.min(Math.max(lat, -89), 89) * rad));
        const h = Math.abs(lat) < 89 ? this.world.height(lat, lon) : -1, visible = h - Math.max(km - 12, 0) ** 2 / (2 * R_KM) * 1000;
        if (visible > top) { top = visible; height = h; }
      }
      if (top > 60 && height > best) { best = height; at = b; }
    }
    return best < 250 ? [0, 0] : [Math.round(best * this.world.told * this.rng.normal(1, 0.06) / 100) * 100, at];
  }

  /** Land in each of eight directions, by eye: km, or null for open sea. */
  view() {
    return [0, 45, 90, 135, 180, 225, 270, 315].map((b) => {
      let lat = this.lat, lon = this.lon;
      for (let k = 1; k < 13; k++) {
        [lat, lon] = step(lat, lon, b, 6);
        if (!this.world.isSea(lat, lon)) return Math.round(k * 6 * this.world.told);
      }
      return null;
    });
  }

  get canFollow() { return this.nearest()[0] <= SURVEY_KM + 30; }

  /** The captain moves the reckoning, in degrees east. */
  move(degrees) {
    this.shifts.push([this.hour, degrees]);
    this.east += degrees;
    this.shift += degrees;
  }

  execute(order) {
    if (order.shift) this.move(order.shift);
    const first = this.sightings.length, until = this.hour + Math.trunc(order.days * DAY);
    const ended = order.action === 'follow' ? this.follow(order.side, until) : order.action === 'hug' ? this.hug(order.side, until)
      : this.steer(order.heading, until, order.stop);
    if (this.sightings.length === first || this.sightings.at(-1).day !== round(this.hour / DAY, 1)) this.sight();
    return { ended, sightings: this.sightings.slice(first) };
  }

  daily(last) {
    const note = this.harbour();
    if (!note && this.hour - last < DAY) return last;
    this.sight(note);
    return this.hour;
  }

  steer(heading, until, stopAtLand) {
    let last = this.hour, hadLand = this.nearest()[0] < SURVEY_KM;
    while (this.hour < until) {
      if (!this.advance(heading)) return 'blocked';
      const land = this.nearest()[0] < SURVEY_KM;
      if (land && !hadLand) {
        this.sight();
        last = this.hour;
        if (stopAtLand) return 'land';
      }
      hadLand = land;
      last = this.daily(last);
    }
    return 'time';
  }

  /** The edge of the open water by the ship. A ship that has not sailed since it followed a shore is still on that one. */
  get shore() { return this.edge?.hour === this.hour ? this.edge : this.canFollow ? findEdge(this.world, this.lat, this.lon) : null; }

  /** The way the ship would set out along the shore, or null. */
  setsOut(side) {
    const edge = this.shore, to = edge && ahead(this.world, this.lat, this.lon, edge, side === 'port' ? 1 : -1, 60);
    return to && bearing(this.lat, this.lon, ...to.spot);
  }

  /** Follow the shore as a pilot would, along the edge of the water that is wide enough to sail. */
  follow(side, until) {
    if (!this.canFollow) return 'no coast';
    const hand = side === 'port' ? 1 : -1;
    let edge = this.shore, last = this.hour;
    while (this.hour < until) {
      const to = edge && ahead(this.world, this.lat, this.lon, edge, hand, 22);
      if (!to) return this.hug(side, until);
      edge = to.edge;
      const heading = bearing(this.lat, this.lon, ...to.spot);
      let turn = 0;
      while (turn <= 180 && !this.advance(heading + turn) && !this.advance(heading - turn)) turn += 20;
      if (turn > 180) this.hour += 1;
      last = this.daily(last);
    }
    this.edge = { ...edge, hour: this.hour };
    return 'time';
  }

  /** Keep the nearest land on one side, as the AI captains' ships do in sim/voyage.py. It can be caught between two shores. */
  hug(side, until) {
    if (!this.canFollow) return 'no coast';
    const hand = side === 'port' ? 1 : -1;
    let last = this.hour, stuck = 0;
    while (this.hour < until) {
      const [km, i] = this.nearest();
      const toward = bearing(this.lat, this.lon, this.world.coastLat[i], this.world.coastLon[i]);
      const heading = toward + hand * (90 + Math.min(Math.max((OFFING_KM - km) * 5, -80), 60));
      let turn = 0;
      while (turn <= 180 && !this.advance(heading + hand * turn)) turn += 20;
      if (turn <= 180) stuck = 0;
      else {
        this.hour += 1;
        if (++stuck > 6) return 'hemmed in';
      }
      last = this.daily(last);
    }
    return 'time';
  }
}

/** Correction to the reckoned east, one value a day, from a chart room's moon table {per_deg, start, period}. */
export function correct(voyage, moon) {
  const days = Math.ceil(voyage.hour / DAY), n = days + 2;
  const lats = voyage.track.filter((_, k) => k % DAY === 0).map((t) => t[1] + t[3]);
  const base = [[0, 1, 0, 0, 0.01]];  // day, its weight, the next day's weight, target, sigma
  for (let d = 0; d <= days; d++) base.push([d, -1, 1, 0, 14 / (KM_PER_DEG * Math.cos(lats[Math.min(d, lats.length - 1)] * rad))]);
  const at = (hour) => { const t = Math.min(hour / DAY, days + 0.999), k = Math.trunc(t); return [k, 1 - (t - k), t - k]; };
  for (const s of voyage.sightings) if (s.note === HOME) base.push([...at(s.hour), s.shift - s.ship_east, 0.4]);
  let x = new Float64Array(n);
  for (let round = 0; round < 4; round++) {
    const rows = [...base], turn = Math.abs(moon.period / moon.per_deg);
    for (const { moon: seen } of voyage.sightings) {
      if (!seen) continue;
      const [k, a, b] = at(seen.hour), reckoned = seen.ship_east - seen.shift;
      const fix = mod(seen.minutes - moon.start, moon.period) / moon.per_deg;
      rows.push([k, a, b, fix + turn * Math.round((reckoned + a * x[k] + b * x[k + 1] - fix) / turn) - reckoned, 0.6]);
    }
    // each row ties one day to the next, so the normal equations have three diagonals
    const main = new Float64Array(n), side = new Float64Array(n), right = new Float64Array(n);
    for (const [k, a, b, target, sigma] of rows) {
      const w = 1 / sigma ** 2;
      main[k] += w * a * a; right[k] += w * a * target;
      if (k + 1 < n) { main[k + 1] += w * b * b; side[k] += w * a * b; right[k + 1] += w * b * target; }
    }
    for (let k = 1; k < n; k++) { const f = side[k - 1] / main[k - 1]; main[k] -= f * side[k - 1]; right[k] -= f * right[k - 1]; }
    x = new Float64Array(n);
    for (let k = n - 1; k >= 0; k--) x[k] = (right[k] - (k + 1 < n ? side[k] * x[k + 1] : 0)) / main[k];
  }
  return Array.from(x);
}

/** The voyage in the form that the globe draws. */
export function forGlobe(voyage, corrections = [null, null, null]) {
  const w = voyage.world, { seen, track } = voyage, byVertex = new Map(), segments = [];
  seen.forEach(([i, hour], k) => byVertex.set(i, [...(byVertex.get(i) ?? []), [hour, k]]));
  for (const [i, records] of byVertex) {
    const next = byVertex.get(i + 1);
    if (!next || w.coastLine[i] !== w.coastLine[i + 1]) continue;
    for (const [hour, k] of records) {
      const [near, m] = next.reduce((p, q) => (Math.abs(q[0] - hour) < Math.abs(p[0] - hour) ? q : p));
      if (Math.abs(near - hour) <= DAY) segments.push(k, m);
    }
  }
  const col = (rows, k) => rows.map((row) => row[k]);
  return {
    start: 0, corrections, shifts: voyage.shifts,
    coast: { lat: seen.map((s) => w.coastLat[s[0]]), lon: seen.map((s) => w.coastLon[s[0]]), hour: col(seen, 1), lat_err: col(seen, 2),
      lon_err: col(seen, 3), segments },
    track: { hour: col(track, 0), lat: col(track, 1), lon: col(track, 2), lat_err: col(track, 3), lon_err: col(track, 4) },
  };
}

/** How far off the crew's east may be at an hour, in degrees, when something showed it to within sure.deg at sure.hour. It is
 * right about four times in five: fitted to simulated voyages, 27 km a day at first and then slower. Each hour's drift counts
 * at the latitude where it happened, so the doubt never shrinks by itself. */
export function doubtAt(track, sure, hour) {
  let drift = 0;
  for (const [h, lat, , off] of track) {
    if (h > sure.hour && h <= hour) drift += 560 / 21 / DAY * Math.exp((sure.hour - h) / DAY / 21) / (KM_PER_DEG * Math.cos((lat + off) * rad));
  }
  return Math.min(Math.hypot(sure.deg, drift), 180);
}

/** How much coast a voyage drew, and how much of it within 50 km, east or west, of the truth. eastError(k) is in degrees. */
export function grade({ coast: c }, eastError) {
  const latest = new Map();  // a stretch seen twice counts once, as it was last drawn
  for (let s = 0; s < c.segments.length; s += 2) latest.set(`${c.lat[c.segments[s]]},${c.lon[c.segments[s]]}`, [c.segments[s], c.segments[s + 1]]);
  let seen = 0, right = 0;
  for (const [a, b] of latest.values()) {
    const km = kmBetween(c.lat[a], c.lon[a], c.lat[b], c.lon[b]);
    seen += km;
    if (Math.abs(eastError(a)) * KM_PER_DEG * Math.cos(c.lat[a] * rad) < 50) right += km;
  }
  return { seen: Math.round(seen), right: Math.round(right) };
}
