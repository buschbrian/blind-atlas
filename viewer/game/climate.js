// Bring It Back: twelve centuries of work on the real Mars. The terrain is real, the steps come from published estimates and
// the climate is a sketch of a few lines. docs/design.md says which numbers come from where.

export const TURNS = 12, BOIL_MBAR = 63, POLE_K = 224, OPEN_K = 257;
// the sketch: yearly average at the equator, how much colder the poles are, the average that sets how fast air thins, and how
// far the shoreline lies below the zero of the elevation map. mars.js puts the same numbers in its shader
export const EQUATOR_K = 224, POLE_DROP = 45, MEAN_K = 209, ZERO_KM = 3.792, SCALE = 188.9;
const TODAY_MBAR = 6;

/** What a century of work can do. limit is how often there is anything left to do. */
export const WORK = {
  rods: { limit: 6, warm: 15 },
  cap: { limit: 1, gas: 6 },
  soil: { limit: 4, gas: 10 },
  rock: { limit: 5, gas: 10 },
  melt: { limit: 1, water: 0.38 },
  ship: { limit: 2, water: 0.31 },
};

const count = (done, kind) => done.reduce((n, k) => n + (k === kind), 0);
export const left = (done, kind) => WORK[kind].limit - count(done, kind);

/** The planet after some work: air pressure at zero elevation in mbar, warming in degrees, and how full the sea is. */
export function planet(done) {
  const sum = (what) => done.reduce((n, k) => n + (WORK[k][what] ?? 0), 0);
  const air = TODAY_MBAR + sum('gas');
  return { air, warm: sum('warm') + 0.3 * (air - TODAY_MBAR), water: Math.min(sum('water'), 1) };
}

/** Yearly average temperature in kelvin. */
export const warmth = (lat, { warm }) => EQUATOR_K - POLE_DROP * Math.sin(lat * Math.PI / 180) ** 2 + warm;
/** How many km of height it takes for the air to thin by a factor e. Warm air reaches higher. */
export const scaleKm = ({ warm }) => SCALE * (MEAN_K + warm) / 3710;
/** Pressure in mbar at a height in km above the shoreline. */
export const pressure = (km, now) => now.air * Math.exp((ZERO_KM - km) / scaleKm(now));

/** One harbour: whether the sea is back at its anchorage, whether it opens in summer, and the air at the quay. */
export function harbour([lat, lon], now, world, refill) {
  const sea = now.water > 0 && world.height(lat, lon) / 1000 < -refill.drop(now.water), open = warmth(lat, now) >= OPEN_K, mbar = pressure(0, now);
  return { sea, open, mbar, air: mbar >= BOIL_MBAR, alive: sea && open && mbar >= BOIL_MBAR };
}

/** km2 of dry land where the air is thick enough to go without a sealed suit and the year is no colder than at the South Pole. */
export function openGround(now, world, refill) {
  const { rows, cols, z, sea, stepM } = world, drop = refill.drop(now.water), top = (ZERO_KM - scaleKm(now) * Math.log(BOIL_MBAR / now.air)) * 1000 / stepM, wet = -drop * 1000 / stepM;
  let km2 = 0;
  for (let r = 0; r < rows; r++) {
    if (warmth(90 - (r + 0.5) * 180 / rows, now) < POLE_K) continue;
    let n = 0;
    for (let k = r * cols, end = k + cols; k < end; k++) if (z[k] <= top && !(now.water > 0 && z[k] < wet && sea[k >> 3] & (128 >> (k & 7)))) n++;
    km2 += n * refill.cellKm2(r);
  }
  return km2;
}
