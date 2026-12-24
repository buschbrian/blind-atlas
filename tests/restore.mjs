// Try every mix of twelve centuries of work in the browser engine. Print the best ones and a few plain cases.
import { readFileSync } from "node:fs";
import { harbour, openGround, planet, pressure, TURNS, warmth, WORK } from "../viewer/game/climate.js";
import { Refill } from "../viewer/game/refill.js";
import { loadWorld } from "../viewer/game/world.js";

const world = await loadWorld(readFileSync(new URL("../viewer/data/world.bin", import.meta.url)));
const refill = new Refill(world), kinds = Object.keys(WORK), plans = [];
(function mix(done, k) {
  if (k === kinds.length) { plans.push(done); return; }
  for (let n = 0; n <= WORK[kinds[k]].limit && done.length + n <= TURNS; n++) mix([...done, ...Array(n).fill(kinds[k])], k + 1);
})([], 0);
const known = new Map();  // many mixes end at the same planet
const judge = (done) => {
  const now = planet(done), key = JSON.stringify(now);
  if (!known.has(key)) known.set(key, look(now));
  return { done, ...known.get(key) };
};
const look = (now) => {
  const alive = Object.entries(world.ports).filter(([, at]) => harbour(at, now, world, refill).alive).map(([name]) => name);
  return { now, alive, km2: openGround(now, world, refill), shore: pressure(0, now), equator: warmth(0, now) };
};
let floor = 0;
for (let k = 0; k < world.z.length; k++) if (world.z[k] < world.z[floor]) floor = k;
const all = plans.map(judge), full = all.filter((p) => p.done.length === TURNS);
const cases = { today: [], cap: ["cap"], study: ["rods", "rods"], five: ["cap", "soil", "soil"], dry: ["rods", "rods", "rods", "rods", "cap", "soil", "soil", "soil", "soil"], wet: ["rods", "rods", "rods", "rods", "cap", "soil", "soil", "soil", "soil", "melt", "ship", "ship"] };
console.log(JSON.stringify({
  plans: full.length, saved: [0, 1, 2, 3, 4].map((n) => all.filter((p) => p.alive.length === n).length), fullSaved: [0, 1, 2, 3, 4].map((n) => full.filter((p) => p.alive.length === n).length),
  four: all.filter((p) => p.alive.length === 4), most: full.reduce((a, b) => (b.km2 > a.km2 ? b : a)),
  order: ["Corrow", "Tamsin", "Hask", "Ostrel"].map((name) => Math.min(...all.filter((p) => p.alive.includes(name)).map((p) => p.done.length))),
  cases: Object.fromEntries(Object.entries(cases).map(([name, done]) => [name, { ...judge(done), floor: pressure(world.z[floor] * world.stepM / 1000, planet(done)) }])),
}));
